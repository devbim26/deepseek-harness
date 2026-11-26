#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Вырезки-доказательства из чертежей по текстовому слою.

Для каждой вырезки находит на листе строки с фактами (по фразам из текстового слоя), очерчивает их
с полем и сохраняет crops/<ID>.png через принятый скрипт concept-audit (pdf_prepare.py crop).
Координаты записываются в долях листа 0..1000 от левого верхнего угла — как в ar-stage-a-analysis.

Использование: python tz-demo/tools/fact-crop.py <spec.json>
Формат spec: [{"id": "...", "pdf": "...", "page": N, "phrases": ["...", "..."], "dpi": 300,
               "min_w": 0.25, "min_h": 0.06, "pad_x": 0.012, "pad_y": 0.012, "note": "..."}]
"""
import importlib.util
import json
import sys
from pathlib import Path

import fitz  # PyMuPDF

PDF_PREPARE = Path("C:/Users/Lenovo/.agents/skills/concept-audit/scripts/pdf_prepare.py")
spec_loader = importlib.util.spec_from_file_location("pdf_prepare", PDF_PREPARE)
pdf_prepare = importlib.util.module_from_spec(spec_loader)
spec_loader.loader.exec_module(pdf_prepare)


def display(page, rect):
    """Координаты текстового слоя даются в неповёрнутой системе листа; вырезка строится по отображаемой."""
    return rect * page.rotation_matrix if page.rotation else rect


def line_rects(page, needle_rects):
    """Все строки текста, пересекающиеся по вертикали с найденными фразами в той же колонке."""
    x0 = min(r.x0 for r in needle_rects) - 2
    x1 = max(r.x1 for r in needle_rects) + 2
    y0 = min(r.y0 for r in needle_rects) - 2
    y1 = max(r.y1 for r in needle_rects) + 2
    rects = []
    for block in page.get_text("dict")["blocks"]:
        for line in block.get("lines", []):
            box = display(page, fitz.Rect(line["bbox"]))
            overlaps_column = box.x1 > x0 and box.x0 < x1
            inside_rows = box.y0 >= y0 - 1 and box.y1 <= y1 + 1
            if overlaps_column and inside_rows and box.width > 0:
                rects.append(box)
    return rects


def find(page, phrase):
    hits = page.search_for(phrase)
    if not hits:
        raise SystemExit(f"не найдено на листе: «{phrase}»")
    return [display(page, rect) for rect in hits]


def main(spec_path: str) -> None:
    spec = json.loads(Path(spec_path).read_text(encoding="utf-8"))
    out_dir = Path(spec_path).parent / "crops"
    out_dir.mkdir(parents=True, exist_ok=True)
    index_path = out_dir / "_index.json"
    index = json.loads(index_path.read_text(encoding="utf-8")) if index_path.exists() else {}
    for item in spec["spec"]:
        doc = fitz.open(item["pdf"])
        page = doc[item["page"] - 1]
        width, height = page.rect.width, page.rect.height
        if "rect" in item:
            # Область задана вручную (доли листа) — для чертёжных листов без подходящего текста.
            rect_frac = tuple(item["rect"])
        else:
            needles = []
            for phrase in item["phrases"]:
                # nth выбирает нужное из повторяющихся на листе вхождений фразы.
                first = item.get("nth", 0)
                needles.extend(find(page, phrase)[first : first + item.get("max_hits", 1)])
            box = needles[0]
            for rect in needles[1:]:
                box |= rect
            # Строки между первой и последней фразой в той же колонке — чтобы цитата была непрерывной.
            for rect in line_rects(page, needles):
                box |= rect
            pad_x = item.get("pad_x", 0.012) * width
            pad_y = item.get("pad_y", 0.012) * height
            cx, cy = (box.x0 + box.x1) / 2, (box.y0 + box.y1) / 2
            w = max(box.width + 2 * pad_x, item.get("min_w", 0.25) * width)
            h = max(box.height + 2 * pad_y, item.get("min_h", 0.06) * height)
            clip = fitz.Rect(cx - w / 2, cy - h / 2, cx + w / 2, cy + h / 2) & page.rect
            rect_frac = (clip.x0 / width, clip.y0 / height, clip.x1 / width, clip.y1 / height)
        rect_text = ",".join(f"{v:.4f}" for v in rect_frac)
        out = out_dir / f"{item['id']}.png"
        pdf_prepare.cmd_crop(item["pdf"], item["page"], rect_text, item.get("dpi", 300), str(out))
        index[item["id"]] = {
            "file": item["pdf"],
            "sheet": item.get("sheet", ""),
            "page": item["page"],
            "rect": [round(v * 1000) for v in rect_frac],
            "note": item.get("note", ""),
        }
        doc.close()
    index_path.write_text(json.dumps(index, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")
    print(f"вырезок в индексе: {len(index)} -> {index_path}")


if __name__ == "__main__":
    if len(sys.argv) != 2:
        raise SystemExit("Использование: python tz-demo/tools/fact-crop.py <spec.json>")
    main(sys.argv[1])
