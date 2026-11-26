#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Номера страниц разделов в готовом PDF.

Читает из Markdown заголовки разделов «## » и для каждого ищет первую страницу PDF, где он
напечатан. Ключ результата — часть заголовка до « · » (идентификатор отчёта) либо весь заголовок.
Результат питает графы «Стр.» протокола и приложения (build-run-report.mjs --pages).

Использование: python tz-demo/tools/pdf-section-pages.py <отчёт.pdf> <отчёт.md> -o <страницы.json>
"""
import argparse
import json
from pathlib import Path

import fitz  # PyMuPDF

LEVEL = "## "
SEPARATOR = " · "


def section_titles(md_path: Path) -> dict:
    """Заголовки первого уровня в порядке следования: ключ -> текст заголовка."""
    titles = {}
    for line in md_path.read_text(encoding="utf-8").splitlines():
        if line.startswith(LEVEL):
            title = line[len(LEVEL):].strip()
            titles[title.split(SEPARATOR)[0]] = title
    return titles


def main() -> None:
    parser = argparse.ArgumentParser(description="Страницы разделов в PDF")
    parser.add_argument("pdf")
    parser.add_argument("md")
    parser.add_argument("-o", "--out", required=True)
    args = parser.parse_args()
    titles = section_titles(Path(args.md))
    with fitz.open(args.pdf) as doc:
        texts = [" ".join(page.get_text().split()) for page in doc]
    pages = {}
    for key, title in titles.items():
        number = next((n + 1 for n, text in enumerate(texts) if title in text), None)
        if number is None:
            raise SystemExit(f"заголовок не найден в PDF: «{title}»")
        pages[key] = number
    Path(args.out).write_text(json.dumps(pages, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"страниц в PDF: {len(texts)}; разделов найдено: {len(pages)} -> {args.out}")


if __name__ == "__main__":
    main()
