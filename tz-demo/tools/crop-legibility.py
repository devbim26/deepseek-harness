#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Читаемость вырезок в PDF-отчёте: высота строк текстового слоя на бумаге.

Для каждой вырезки crops/_index.json берёт строки текстового слоя внутри её области и считает
медианную высоту строки на листе A4 после вписывания конвертером report-pdf (полоса 180 x 195 мм).
Код возврата 1, если в какой-либо вырезке текст ниже порога или текстового слоя нет.

Использование: python tz-demo/tools/crop-legibility.py <папка прогона> [--min-mm 2.6]
"""
import argparse
import json
import statistics
import sys
from pathlib import Path

import fitz  # PyMuPDF

STRIP_W_PT, STRIP_H_PT = 510, 553  # полоса конвертера report-pdf: 180 x 195 мм
CROP_DPI = 300  # разрешение вырезок fact-crop.py
PT_TO_MM = 0.3528


def line_height(line):
    """Высота строки по направлению текста: на повёрнутом листе строки идут вдоль оси y."""
    x0, y0, x1, y1 = line["bbox"]
    return (x1 - x0) if abs(line["dir"][0]) < 0.5 else (y1 - y0)


def paper_scale(clip):
    """Во сколько раз область листа увеличивается на бумаге (правила image_flowable конвертера)."""
    pixels = (clip.width * CROP_DPI / 72, clip.height * CROP_DPI / 72)
    return min(1.0, STRIP_W_PT / pixels[0], STRIP_H_PT / pixels[1]) * CROP_DPI / 72


def text_height_mm(page, rect):
    """Медианная высота строки текстового слоя внутри области листа (в долях 0..1000)."""
    x0, y0, x1, y1 = (v / 1000 for v in rect)
    clip = fitz.Rect(x0 * page.rect.width, y0 * page.rect.height, x1 * page.rect.width, y1 * page.rect.height)
    heights = []
    for block in page.get_text("dict", clip=clip * page.derotation_matrix)["blocks"]:
        for line in block.get("lines", []):
            if len("".join(span["text"] for span in line["spans"]).strip()) >= 4:
                heights.append(line_height(line))
    return (statistics.median(heights) if heights else 0.0) * paper_scale(clip) * PT_TO_MM


def main() -> None:
    parser = argparse.ArgumentParser(description="Читаемость вырезок в PDF-отчёте")
    parser.add_argument("run")
    parser.add_argument("--min-mm", type=float, default=2.6)
    args = parser.parse_args()
    index = json.loads((Path(args.run) / "crops" / "_index.json").read_text(encoding="utf-8"))
    print(f"{'crop':8} {'text mm':>8}  sheet")
    failed = 0
    for crop_id, meta in index.items():
        with fitz.open(meta["file"]) as doc:
            height = text_height_mm(doc[meta["page"] - 1], meta["rect"])
        below = height < args.min_mm
        failed += below
        print(f"{crop_id:8} {height:8.2f}  {meta['sheet']}{'  <- below threshold' if below else ''}")
    print(f"crops: {len(index)}; below {args.min_mm} mm: {failed}")
    sys.exit(1 if failed else 0)


if __name__ == "__main__":
    main()
