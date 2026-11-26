#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""PDF отчёта прогона из Markdown — правила вёрстки поверх конвертера report-pdf.

Оформление полностью берёт принятый конвертер report-pdf (md_to_pdf.py) и меняет в собранном
story три правила вёрстки:
- с ключом --break-sections каждый раздел первого уровня, кроме первого, начинается с новой
  страницы — отчёт приложения не продолжается на хвосте предыдущей страницы;
- абзац, начинающийся с «Факт N.», держится вместе со следующими за ним вырезками — факт
  не остаётся в конце страницы без доказательства;
- хвост раздела после последней вырезки (сверка, вывод, замечания) не разрывается.
Титул из строки «# » пишется в свойства PDF вместо имени md-файла.

Использование: python tz-demo/tools/report-to-pdf.py "<отчёт.md>" -o "<отчёт.pdf>" --footer "..." [--break-sections]
"""
import argparse
import importlib.util
from pathlib import Path

from reportlab.platypus import Image, KeepTogether, PageBreak, Paragraph, SimpleDocTemplate

MD_TO_PDF = Path("C:/Users/Lenovo/.agents/skills/report-pdf/scripts/md_to_pdf.py")
FACT_PREFIX = "<b>Факт "
_spec = importlib.util.spec_from_file_location("md_to_pdf", MD_TO_PDF)
md_to_pdf = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(md_to_pdf)


def first_flowable(item):
    """Первый элемент блока: конвертер держит заголовок вместе с первым блоком раздела."""
    content = getattr(item, "_content", item)
    return content[0] if isinstance(content, list) and content else content


def inner_items(item):
    """Элементы неразрывного блока конвертера. Вкладывать их в другой KeepTogether нельзя:
    вложенный блок сообщает бесконечную высоту, и группа уезжает на новую страницу."""
    content = getattr(item, "_content", None)
    return content if isinstance(content, list) else [item]


def is_section(item):
    """Раздел первого уровня: конвертер набирает «## » стилем h1."""
    style = getattr(first_flowable(item), "style", None)
    return style is not None and style.name == "h1"


def contains_image(item):
    return any(isinstance(inner, Image) for inner in inner_items(item))


def keep_facts_with_crops(flowables):
    """Группирует абзац «Факт N.» со следующими за ним вырезками в один неразрывный блок."""
    groups = []
    for item in flowables:
        first = first_flowable(item)
        is_fact = isinstance(first, Paragraph) and first.text.startswith(FACT_PREFIX)
        joins_fact = bool(groups) and groups[-1][0] and isinstance(first, Image)
        if is_fact or not joins_fact:
            groups.append([is_fact, [item]])
        else:
            groups[-1][1].extend(inner_items(item))
    return [KeepTogether(items) if len(items) > 1 else items[0] for _, items in groups]


def keep_tails(flowables):
    """Хвост раздела после последней вырезки (сверка, вывод, замечания, запросы) не разрывается:
    блок либо целиком остаётся на странице, либо целиком переходит на следующую."""
    result, tail = [], []
    seen_image = False

    def flush(wrap):
        if wrap and len(tail) > 1:
            result.append(KeepTogether(list(tail)))
        else:
            result.extend(tail)
        tail.clear()

    for item in flowables:
        if is_section(item):
            flush(seen_image)
        tail.append(item)
        if contains_image(item):
            seen_image = True
            flush(False)
    flush(seen_image)
    return result


def break_sections(flowables):
    """Разрыв страницы перед каждым разделом первого уровня, кроме первого."""
    spaced = []
    seen = False
    for item in flowables:
        if is_section(item):
            if seen:
                spaced.append(PageBreak())
            seen = True
        spaced.append(item)
    return spaced


class ReportDocument(SimpleDocTemplate):
    """Документ md_to_pdf с вёрсткой отчёта прогона по правилам модуля."""

    heading = None  # титул отчёта — первая строка «# »; пишется в свойства PDF
    break_sections = False  # разделы первого уровня начинать с новой страницы

    def __init__(self, *args, **kwargs):
        super().__init__(*args, **{**kwargs, "title": self.heading or kwargs.get("title")})

    def build(self, flowables, **kwargs):
        story = keep_tails(keep_facts_with_crops(flowables))
        super().build(break_sections(story) if self.break_sections else story, **kwargs)


def main() -> None:
    parser = argparse.ArgumentParser(description="Markdown -> PDF отчёта прогона")
    parser.add_argument("md")
    parser.add_argument("-o", "--out", required=True)
    parser.add_argument("--footer")
    parser.add_argument("--break-sections", action="store_true", help="разделы «## » с новой страницы")
    args = parser.parse_args()
    lines = Path(args.md).read_text(encoding="utf-8").splitlines()
    ReportDocument.heading = next((line[2:].strip() for line in lines if line.startswith("# ")), None)
    ReportDocument.break_sections = args.break_sections
    md_to_pdf.SimpleDocTemplate = ReportDocument
    md_to_pdf.build(args.md, args.out, footer=args.footer)


if __name__ == "__main__":
    main()
