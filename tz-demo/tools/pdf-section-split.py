#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""PDF-отчёты отдельных проверок из приложения прогона.

Приложение собирается с ключом --break-sections: каждый раздел «## » начинается с новой
страницы. Скрипт находит первую страницу каждого раздела и сохраняет страницы проверки —
от заголовка проверки до заголовка следующего раздела — отдельным PDF. Ключ раздела —
часть заголовка до « · », то есть идентификатор проверки; в оглавлении приложения полный
заголовок с разделителем не встречается, поэтому первая страница находится верно.

Использование:
  python tz-demo/tools/pdf-section-split.py <приложение.pdf> <приложение.md> \
    -o <каталог> --ids П-01,П-02

Каталог получает <id>.pdf для каждой проверки и _index.json с именами файлов и страницами;
сборка страниц читает индекс, чтобы связать проверку с её отчётом.
"""
import argparse
import json
import re
from pathlib import Path

import fitz  # PyMuPDF

LEVEL = "## "
SEPARATOR = " · "
UNSAFE = re.compile(r'[\\/:*?"<>|\s]+')


def section_titles(md_path: Path) -> list:
    """Заголовки разделов в порядке следования: [(ключ, заголовок)]."""
    titles = []
    for line in md_path.read_text(encoding="utf-8").splitlines():
        if line.startswith(LEVEL):
            title = line[len(LEVEL):].strip()
            titles.append((title.split(SEPARATOR)[0], title))
    if not titles:
        raise SystemExit(f"в {md_path} нет разделов «{LEVEL.strip()} »")
    return titles


def page_texts(pdf_path: Path) -> list:
    with fitz.open(pdf_path) as doc:
        return [" ".join(page.get_text().split()) for page in doc]


def section_starts(titles: list, texts: list) -> list:
    """Номера страниц (с нуля) начала разделов; порядок страниц строго возрастает."""
    starts = []
    for key, title in titles:
        number = next((n for n, text in enumerate(texts) if title in text), None)
        if number is None:
            raise SystemExit(f"заголовок не найден в PDF: «{title}»")
        starts.append((key, title, number))
    for previous, current in zip(starts, starts[1:]):
        if current[2] <= previous[2]:
            raise SystemExit(
                f"разделы «{previous[1]}» и «{current[1]}» начинаются на одной странице — "
                "приложение собрано без --break-sections"
            )
    return starts


def safe_name(key: str) -> str:
    """Имя файла из идентификатора проверки: без путей и запрещённых в Windows знаков."""
    name = UNSAFE.sub("_", key).strip(" .")
    if not name or name in {".", ".."}:
        raise SystemExit(f"идентификатор проверки «{key}» не годится для имени файла")
    return f"{name}.pdf"


def main() -> None:
    parser = argparse.ArgumentParser(description="PDF-отчёты отдельных проверок")
    parser.add_argument("pdf", help="приложение прогона")
    parser.add_argument("md", help="Markdown приложения, из которого собран PDF")
    parser.add_argument("-o", "--out", required=True, help="каталог отчётов проверок")
    parser.add_argument("--ids", required=True, help="идентификаторы проверок через запятую")
    args = parser.parse_args()

    titles = section_titles(Path(args.md))
    texts = page_texts(Path(args.pdf))
    starts = section_starts(titles, texts)
    by_key = {key: (title, number) for key, title, number in starts}
    boundary = {key: starts[index + 1][2] if index + 1 < len(starts) else len(texts) for index, (key, _, _) in enumerate(starts)}

    out_dir = Path(args.out)
    out_dir.mkdir(parents=True, exist_ok=True)
    index = {}
    with fitz.open(args.pdf) as source:
        for raw_id in args.ids.split(","):
            check_id = raw_id.strip()
            if not check_id:
                continue
            if check_id not in by_key:
                raise SystemExit(f"в приложении нет раздела проверки «{check_id}»")
            first = by_key[check_id][1]
            last = boundary[check_id]
            if last <= first:
                raise SystemExit(f"у проверки «{check_id}» пустой диапазон страниц")
            name = safe_name(check_id)
            target = out_dir / name
            with fitz.open() as part:
                part.insert_pdf(source, from_page=first, to_page=last - 1)
                part.save(target)
            index[check_id] = {"file": name, "pages": [first + 1, last]}
            print(f"{check_id}: стр. {first + 1}–{last} -> {target}")
    (out_dir / "_index.json").write_text(
        json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8",
    )
    print(f"отчётов проверок: {len(index)} -> {out_dir / '_index.json'}")


if __name__ == "__main__":
    main()
