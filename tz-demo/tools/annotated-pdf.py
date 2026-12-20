#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Собирает размеченный PDF: копирует оригинальные документы и добавляет к ним
выделения, рамки и комментарии проверки. Комментарии остаются в аннотациях PDF
и показываются в боковой панели комментариев просмотрщика.

Использование: python tz-demo/tools/annotated-pdf.py <план.json> <выход.pdf>
План: {"title": "...", "subject": "...", "documents": [{"source": "путь.pdf",
"annotations": [{"page": 17, "rect": [x0, y0, x1, y1], "comment": "...", ...}]}]}.
rect заданы в долях листа 0..1000 от левого верхнего угла (как в crops/_index.json).
"""
import json
import sys
from pathlib import Path

import fitz

HIGHLIGHT = (1.0, 0.84, 0.10)
FRAME = (0.90, 0.38, 0.08)


def add_annotation(page, item):
    """Добавляет на страницу комментарий проверки: рамку с выделением или заметку."""
    comment = item.get("comment", "")
    title = item.get("title", "")
    subject = item.get("subject", "")
    if item.get("sticky"):
        point = item.get("point") or [36, 36]
        note = page.add_text_annot(fitz.Point(point[0], point[1]), comment, icon="Comment")
        note.set_info(title=title, subject=subject)
        note.set_colors(stroke=HIGHLIGHT)
        return
    x0, y0, x1, y1 = item["rect"]
    r = page.rect
    clip = fitz.Rect(x0 / 1000 * r.width, y0 / 1000 * r.height, x1 / 1000 * r.width, y1 / 1000 * r.height)
    if clip.is_empty or clip.width <= 0 or clip.height <= 0:
        return
    box = clip * page.derotation_matrix
    highlight = page.add_highlight_annot(box)
    highlight.set_colors(stroke=HIGHLIGHT)
    highlight.set_opacity(0.45)
    highlight.set_info(title=title, subject=subject, content=comment)
    frame = page.add_rect_annot(box)
    frame.set_colors(stroke=FRAME, fill=None)
    frame.set_border(width=2.4)
    frame.set_opacity(1.0)


def build(plan_path, out_path):
    plan = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    documents = plan.get("documents") or []
    if not documents:
        raise SystemExit("в плане нет документов")
    sources = []
    for item in documents:
        source = Path(item["source"])
        if not source.is_file():
            raise SystemExit(f"исходный PDF не найден: {source}")
        sources.append(fitz.open(source))
    if len(sources) == 1:
        result = sources[0]
        offsets = [0]
    else:
        result = fitz.open()
        offsets = []
        for source in sources:
            offsets.append(len(result))
            result.insert_pdf(source)
    for source, document, offset in zip(sources, documents, offsets):
        for annotation in document.get("annotations") or []:
            page_number = int(annotation.get("page", 1))
            index = offset + page_number - 1
            if 0 <= index < len(result):
                add_annotation(result[index], annotation)
        if source is not result:
            source.close()
    meta = result.metadata or {}
    meta["title"] = plan.get("title") or meta.get("title") or ""
    if plan.get("subject"):
        meta["subject"] = plan["subject"]
    result.set_metadata(meta)
    result.save(out_path, garbage=3, deflate=True)
    result.close()


if __name__ == "__main__":
    if len(sys.argv) != 3:
        raise SystemExit("Использование: python tz-demo/tools/annotated-pdf.py <план.json> <выход.pdf>")
    build(sys.argv[1], sys.argv[2])
