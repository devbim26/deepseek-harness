#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Собирает размеченный PDF: копирует оригинальные документы, добавляет к ним
выделения, рамки, номерные метки и комментарии проверки, а также сводную страницу
с перечнем проверок и закладки для перехода к ним. Комментарии остаются в аннотациях
PDF и показываются в боковой панели комментариев просмотрщика.

Использование: python tz-demo/tools/annotated-pdf.py <план.json> <выход.pdf>
План: {"title": "...", "subject": "...", "checks": [...], "notes": [...],
"documents": [{"source": "путь.pdf", "annotations": [{"page": 17,
"rect": [x0, y0, x1, y1], "label": "П-01.1", "tone": "fail", "comment": "...", ...}]}]}.
rect заданы в долях листа 0..1000 от левого верхнего угла (как в crops/_index.json).
"""
import json
import os
import sys
from pathlib import Path

import fitz

# Цвета по тону вердикта: (заливка выделения, рамка и метка).
TONES = {
    "pass": ((0.18, 0.72, 0.34), (0.09, 0.52, 0.24)),
    "partial": ((1.0, 0.84, 0.10), (0.90, 0.38, 0.08)),
    "fail": ((1.0, 0.30, 0.28), (0.78, 0.12, 0.12)),
    "unknown": ((0.58, 0.68, 0.80), (0.32, 0.42, 0.56)),
}
DEFAULT_TONE = "partial"
SUMMARY_PAGE = (595, 842)
MARGIN = 42
FONT_CANDIDATES = [
    "C:/Windows/Fonts/arial.ttf",
    "C:/Windows/Fonts/segoeui.ttf",
    "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/dejavu/DejaVuSans.ttf",
    "/usr/share/fonts/truetype/liberation/LiberationSans-Regular.ttf",
    "/usr/share/fonts/truetype/noto/NotoSans-Regular.ttf",
    "/System/Library/Fonts/Supplemental/Arial.ttf",
    "/Library/Fonts/Arial.ttf",
]


def font_path():
    """Находит шрифт с кириллицей для сводной страницы и номерных меток."""
    env = os.environ.get("TZ_ANNOTATED_FONT", "").strip()
    for candidate in ([env] if env else []) + FONT_CANDIDATES:
        if candidate and Path(candidate).is_file():
            return candidate
    raise SystemExit("не найден шрифт с кириллицей; задайте путь в TZ_ANNOTATED_FONT")


def tone_colors(tone):
    return TONES.get(tone) or TONES[DEFAULT_TONE]


class SummaryWriter:
    """Раскладывает текст сводной страницы по A4 с переносом строк и запоминает страницы проверок."""

    def __init__(self, fontfile, font):
        self.doc = fitz.open()
        self.fontfile = fontfile
        self.font = font
        self.page = None
        self.y = 0
        self.anchors = {}

    def new_page(self):
        self.page = self.doc.new_page(width=SUMMARY_PAGE[0], height=SUMMARY_PAGE[1])
        self.page.insert_font(fontname="tzf", fontfile=self.fontfile)
        self.y = MARGIN
        return self.page

    def ensure(self, height):
        if self.page is None or self.y + height > SUMMARY_PAGE[1] - MARGIN:
            self.new_page()

    def mark(self, key, override=False):
        if self.page is None:
            self.new_page()
        if override or key not in self.anchors:
            self.anchors[key] = self.page.number + 1

    def wrap(self, text, size):
        width_max = SUMMARY_PAGE[0] - 2 * MARGIN
        lines = []
        for paragraph in str(text).split("\n"):
            words = paragraph.split()
            if not words:
                lines.append("")
                continue
            current = ""
            for word in words:
                trial = word if not current else f"{current} {word}"
                if self.font.text_length(trial, fontsize=size) <= width_max:
                    current = trial
                    continue
                if current:
                    lines.append(current)
                while self.font.text_length(word, fontsize=size) > width_max:
                    cut = len(word)
                    while cut > 1 and self.font.text_length(word[:cut], fontsize=size) > width_max:
                        cut -= 1
                    lines.append(word[:cut])
                    word = word[cut:]
                current = word
            if current:
                lines.append(current)
        return lines

    def text(self, text, size=10, color=(0, 0, 0), after=2):
        for line in self.wrap(text, size):
            step = size * 1.35
            self.ensure(step)
            if line:
                self.page.insert_text(
                    (MARGIN, self.y + size), line, fontsize=size, fontname="tzf", color=color
                )
            self.y += step
        self.y += after


def render_summary(plan, fontfile, font):
    """Строит сводные страницы: заголовок, таблица проверок и заметки без вырезок."""
    checks = plan.get("checks") or []
    notes = plan.get("notes") or []
    if not checks and not notes:
        return None, {}
    writer = SummaryWriter(fontfile, font)
    writer.new_page()
    writer.text(plan.get("title") or "Размеченный PDF", size=16, color=(0.1, 0.1, 0.1), after=4)
    if plan.get("subject"):
        writer.text(plan["subject"], size=10, color=(0.35, 0.35, 0.35), after=10)
    if checks:
        writer.text("Сводка проверок", size=12, color=(0.1, 0.1, 0.1), after=4)
        for check in checks:
            writer.ensure(34)
            writer.mark(("check", check.get("id", "")))
            details = []
            if check.get("domain"):
                details.append(f"Раздел {check['domain']}")
            details.append(f"Вердикт: {check.get('verdict') or 'Не проверено'}")
            if check.get("annotations"):
                details.append(f"вырезок: {check['annotations']}")
            if check.get("notes"):
                details.append("без вырезок")
            writer.text(f"{check.get('id', '?')} · {check.get('title') or 'без названия'}", size=10.5, after=0)
            writer.text(" · ".join(details), size=9, color=tone_colors(check.get("tone"))[1], after=6)
    if notes:
        writer.text("Замечания без размеченных вырезок", size=12, color=(0.1, 0.1, 0.1), after=4)
        for note in notes:
            writer.ensure(22)
            writer.mark(("check", note.get("id", "")), override=True)
            writer.text(
                f"{note.get('id', '?')} · {note.get('title') or 'без названия'} — {note.get('verdict') or ''}",
                size=10,
                color=tone_colors(note.get("tone"))[1],
                after=2,
            )
            writer.text(note.get("comment") or "", size=9, color=(0.2, 0.2, 0.2), after=8)
    return writer.doc, writer.anchors


def draw_badge(page, display_rect, label, color, font, fontfile):
    """Рисует номерную метку рядом с рамкой в видимых координатах листа."""
    size = 7.0
    width = font.text_length(label, fontsize=size) + 8
    height = size + 6
    view = page.rect
    x0 = min(display_rect.x0, view.x1 - width)
    x0 = max(view.x0, x0)
    y0 = display_rect.y0 - height - 2
    if y0 < view.y0:
        y0 = display_rect.y0 + 2
    if y0 + height > view.y1:
        y0 = max(view.y0, display_rect.y1 - height - 2)
    badge = fitz.Rect(x0, y0, x0 + width, y0 + height)
    box = badge * page.derotation_matrix if page.rotation else badge
    shape = page.new_shape()
    shape.draw_rect(box)
    shape.finish(color=color, fill=(1, 1, 1), width=0.8)
    shape.commit()
    point = fitz.Point(x0 + 4, y0 + height - 3.5)
    if page.rotation:
        point = point * page.derotation_matrix
    page.insert_font(fontname="tzf", fontfile=fontfile)
    page.insert_text(point, label, fontsize=size, fontname="tzf", color=color, rotate=page.rotation)


def add_annotation(page, item, font, fontfile):
    """Добавляет на страницу комментарий проверки: рамку с выделением, метку или заметку."""
    comment = item.get("comment", "")
    title = item.get("title", "")
    subject = item.get("subject", "")
    highlight_color, frame_color = tone_colors(item.get("tone"))
    if item.get("sticky"):
        point = item.get("point") or [36, 36]
        note = page.add_text_annot(fitz.Point(point[0], point[1]), comment, icon="Comment")
        note.set_info(title=title, subject=subject)
        note.set_colors(stroke=highlight_color)
        return
    x0, y0, x1, y1 = item["rect"]
    r = page.rect
    display = fitz.Rect(x0 / 1000 * r.width, y0 / 1000 * r.height, x1 / 1000 * r.width, y1 / 1000 * r.height)
    if display.is_empty or display.width <= 0 or display.height <= 0:
        return
    box = display * page.derotation_matrix if page.rotation else display
    highlight = page.add_highlight_annot(box)
    highlight.set_colors(stroke=highlight_color)
    highlight.set_opacity(0.45)
    highlight.set_info(title=title, subject=subject, content=comment)
    frame = page.add_rect_annot(box)
    frame.set_colors(stroke=frame_color, fill=None)
    frame.set_border(width=2.4)
    frame.set_opacity(1.0)
    label = item.get("label") or ""
    if label:
        draw_badge(page, display, label, frame_color, font, fontfile)


def build(plan_path, out_path):
    plan = json.loads(Path(plan_path).read_text(encoding="utf-8"))
    documents = plan.get("documents") or []
    checks = plan.get("checks") or []
    notes = plan.get("notes") or []
    if not documents and not checks and not notes:
        raise SystemExit("в плане нет документов и проверок")
    fp = font_path()
    font = fitz.Font(fontfile=fp)
    sources = []
    for item in documents:
        source = Path(item["source"])
        if not source.is_file():
            raise SystemExit(f"исходный PDF не найден: {source}")
        sources.append(fitz.open(source))
    summary_doc, anchors = render_summary(plan, fp, font)
    summary_pages = summary_doc.page_count if summary_doc is not None else 0

    if len(sources) == 1:
        combined = sources[0]
        offsets = [0]
        if summary_doc is not None:
            summary_doc.insert_pdf(combined)
            combined.close()
            result = summary_doc
        else:
            result = combined
    elif sources:
        merged = fitz.open()
        offsets = []
        for source in sources:
            offsets.append(len(merged))
            merged.insert_pdf(source)
            source.close()
        if summary_doc is not None:
            summary_doc.insert_pdf(merged)
            merged.close()
            result = summary_doc
        else:
            result = merged
    else:
        result = summary_doc

    for item, offset in zip(documents, offsets):
        for annotation in item.get("annotations") or []:
            page_number = int(annotation.get("page", 1))
            index = summary_pages + offset + page_number - 1
            if 0 <= index < len(result):
                add_annotation(result[index], annotation, font, fp)

    toc = []
    if summary_doc is not None:
        toc.append((1, 10, "Сводка проверок"))
    for item, offset in zip(documents, offsets):
        start = summary_pages + offset + 1
        name = item.get("name") or Path(item["source"]).name
        toc.append((start, 20, f"Документ · {name}"))
    first_page = {}
    for item, offset in zip(documents, offsets):
        for annotation in item.get("annotations") or []:
            page = summary_pages + offset + max(1, int(annotation.get("page", 1)))
            for check_id in annotation.get("checkIds") or []:
                if check_id not in first_page or page < first_page[check_id]:
                    first_page[check_id] = page
    for check in checks:
        check_id = check.get("id", "")
        page = first_page.get(check_id)
        if page is None and summary_doc is not None:
            page = anchors.get(("check", check_id))
        if page is None:
            continue
        page = max(1, min(int(page), result.page_count))
        toc.append((page, 30, f"{check_id} · {check.get('title') or 'без названия'} — {check.get('verdict') or ''}"))
    if toc:
        toc.sort(key=lambda entry: (entry[0], entry[1]))
        result.set_toc([[1, title, page] for page, _, title in toc])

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
