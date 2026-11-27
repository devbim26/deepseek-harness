#!/usr/bin/env python
# -*- coding: utf-8 -*-
"""Вырезки картинок и структура листа ТЗ для ревизии.

Страницы основного текста берутся из манифеста tz-revisions.json, текст ТЗ и границы тела —
из config.json ревизии. Результат в папке ревизии: figures/p<страница>-<номер>.webp (вырезки
растровых картинок в исходном разрешении) и sheet.json — структура листа: блоки между пустыми
строками текста с пунктами, подписями и абзацами, и перечень картинок с положением на листе.
Повторный запуск на том же PDF не меняет файлы.

Использование: python tz-demo/tools/extract-sheet.py "<PDF ТЗ>" [номер ревизии]
Без номера берётся последняя ревизия манифеста.
"""
import json
import re
import sys
from pathlib import Path

import fitz  # PyMuPDF
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
PART_GAP = 8.0        # промежуток между словами больше этого — граница частей строки, pt
ROW_TOL = 0.35        # верх слова в этой доле высоты кегля от верха строки — та же строка листа
COLUMN_MIN, COLUMN_MAX = 80.0, 220.0   # где искать границу колонок таблицы, pt
BESIDE_TOL = 2.0      # допуск пересечения рамки картинки при поиске строк рядом, pt
WRAP_PAD_X, WRAP_PAD_Y = 15.0, 14.0    # запас картинки при определении границы текста строки, pt
SHORT_SIGN, SHORT_PLAIN, SHORT_CAPITAL = 30.0, 160.0, 40.0   # пороги короткой строки, pt
MIN_SCALE, MAX_SIDE, WEBP_QUALITY = 1.5, 1600, 82

HEADING = re.compile(r'^(\d+(?:\.\d+){0,3})\.?(?!\d)\s')
CHAPTER = re.compile(r'^(РАЗДЕЛ|ГЛАВА|ПРИЛОЖЕНИЕ)\b', re.IGNORECASE)
BULLET = re.compile(r'^[-•·](?!\d)')
NUMBERED = re.compile(r'^\d{1,2}[.)](?!\d)')
HYPHEN_END = re.compile(r'[-\u2010-\u2015]$')
LOWER_START = re.compile(r'^[a-zа-яё]')


def normalize(text):
    """Та же нормализация, что в tools/lib.mjs: регистр, ё, тире, кавычки, пробелы."""
    text = text.lower().replace('ё', 'е')
    text = re.sub(r'[\u2010-\u2015\u2212]', '-', text)
    text = re.sub(r'["\u201c\u201d\u201e\u00ab\u00bb]', '"', text)
    text = re.sub(r'[\u00ad\ufeff]', '', text)
    return re.sub(r'\s+', '', text)


def fail(message):
    print(f'Ошибка: {message}', file=sys.stderr)
    sys.exit(1)


def load_revision(number=None):
    manifest = json.loads((ROOT / 'tz-demo/data/tz-revisions.json').read_text(encoding='utf-8'))
    entry = manifest[-1] if number is None else next((r for r in manifest if r['n'] == number), None)
    if entry is None:
        fail(f'в манифесте tz-revisions.json нет ревизии {number}')
    directory = ROOT / 'tz-demo/data/revisions' / str(entry['n'])
    config = json.loads((directory / 'config.json').read_text(encoding='utf-8'))
    return entry, directory, config


def column_border(page):
    """Абсцисса самой длинной вертикальной линии рамки между 80 и 220 pt."""
    best, best_height = None, 0.0
    for drawing in page.get_drawings():
        for kind, p1, p2 in ((d[0], d[1], d[2]) for d in drawing['items']):
            if kind == 'l':
                x0, y0, x1, y1 = p1.x, p1.y, p2.x, p2.y
                if abs(x1 - x0) > 2.0:
                    continue
            elif kind == 're':
                rect = p1
                if rect.width > 2.0:
                    continue
                x0 = x1 = (rect.x0 + rect.x1) / 2
                y0, y1 = rect.y0, rect.y1
            else:
                continue
            if not COLUMN_MIN <= (x0 + x1) / 2 <= COLUMN_MAX:
                continue
            if abs(y1 - y0) > best_height:
                best, best_height = (x0 + x1) / 2, abs(y1 - y0)
    return best


def sheet_rows(page, border):
    """Строки листа: слова, сгруппированные по перекрытию интервалов по вертикали — колонки
    таблицы набраны разными кеглями и их базовые линии не совпадают; в строке — части
    с промежутками ≥ 8 pt, объединяемые по сторонам границы колонок."""
    words = [w for w in page.get_text('words') if w[4].strip()]
    words.sort(key=lambda w: (w[1], w[0]))
    rows = []
    for word in words:
        y0, y1 = word[1], word[3]
        if rows and y0 - rows[-1]['ref'] <= ROW_TOL * max(y1 - y0, rows[-1]['height']):
            rows[-1]['words'].append(word)
            rows[-1]['y1'] = max(rows[-1]['y1'], y1)
        else:
            rows.append({'ref': y0, 'height': y1 - y0, 'y0': y0, 'y1': y1, 'words': [word]})
    for row in rows:
        row['mid'] = (row['y0'] + row['y1']) / 2
        row['words'].sort(key=lambda w: w[0])
        parts, current = [], [row['words'][0]]
        for word in row['words'][1:]:
            if word[0] - current[-1][2] >= PART_GAP:
                parts.append(current)
                current = [word]
            else:
                current.append(word)
        parts.append(current)
        row['parts'] = [
            {
                'side': 'left' if (part[0][0] + part[0][2]) / 2 < border else 'right',
                'x0': part[0][0], 'x1': part[-1][2], 'mid': row['mid'],
                'text': ' '.join(w[4] for w in part),
            }
            for part in parts
        ]
        # Выключенный текст даёт промежутки больше 8 pt внутри стороны: сторона строки —
        # объединение её частей, а не одна часть.
        left_parts = [p for p in row['parts'] if p['side'] == 'left']
        right_parts = [p for p in row['parts'] if p['side'] == 'right']
        row['left_text'] = ' '.join(p['text'] for p in left_parts)
        row['right_text'] = ' '.join(p['text'] for p in right_parts)
        row['left'] = left_parts[0] if left_parts else None
        row['right'] = right_parts[-1] if right_parts else None
    return rows


def match_page(rows, lines, cursor, page_no, first_line):
    """Сопоставляет строки листа строкам текста ТЗ. Строка листа — одна строка текста (обе
    стороны вместе) или две соседние (по одной на сторону); иначе остановка с номером страницы.
    Возвращает привязки (по строкам текста) и новый курсор."""
    def skip_empty(at):
        while at < len(lines) and (not normalize(lines[at]).strip() or at in consumed):
            at += 1
        return at

    consumed = set()
    matched = []
    cursor = skip_empty(cursor)
    for row in rows:
        cursor = skip_empty(cursor)
        if cursor >= len(lines):
            fail(f'стр. {page_no}: текст ТЗ кончался раньше строк листа\n  лист: '
                 f'{row["left_text"][:40]} {row["right_text"][:50]}')
        has_left, has_right = bool(row['left_text']), bool(row['right_text'])
        one = normalize(row['left_text'] + row['right_text'])
        page_number = one == str(page_no)
        if has_left and has_right and cursor + 1 < len(lines) and normalize(lines[cursor + 1]).strip() \
                and normalize(lines[cursor]) == normalize(row['left_text']) \
                and normalize(lines[cursor + 1]) == normalize(row['right_text']):
            matched.append({'line': first_line + cursor, 'row': row, 'left': row['left'], 'right': None, 'page_no': page_number})
            matched.append({'line': first_line + cursor + 1, 'row': row, 'left': None, 'right': row['right'], 'page_no': page_number})
            cursor += 2
        elif normalize(lines[cursor]) == one:
            matched.append({'line': first_line + cursor, 'row': row,
                            'left': row['left'] if has_left else None,
                            'right': row['right'] if has_right else None, 'page_no': page_number})
            cursor += 1
        elif has_left and has_right and normalize(lines[cursor]) == normalize(row['right_text']):
            # Левый обрывок строки ушёл в более позднюю строку текста: правая часть занимает
            # текущую строку, обрывок помечается занятым и встретится ниже.
            deferred = next((j for j in range(cursor + 1, min(cursor + 4, len(lines)))
                             if normalize(lines[j]) == normalize(row['left_text'])), None)
            if deferred is None:
                fail(f'стр. {page_no}: строка листа не совпадает со строкой {first_line + cursor} текста ТЗ\n'
                     f'  лист:   {one[:90]}\n  текст:  {normalize(lines[cursor])[:90]}\n'
                     f'  левый обрывок не найден ниже: {normalize(row["left_text"])[:60]}')
            consumed.add(deferred)
            matched.append({'line': first_line + cursor, 'row': row,
                            'left': row['left'], 'right': row['right'], 'page_no': page_number})
            cursor += 1
        else:
            fail(f'стр. {page_no}: строка листа не совпадает со строкой {first_line + cursor} текста ТЗ\n'
                 f'  лист:   {one[:90]}\n  текст:  {normalize(lines[cursor])[:90]}')
    return matched, cursor, consumed


def render_figure(page, box, native, path):
    """Вырезка страницы по рамке картинки: масштаб не меньше 1,5× исходных пикселей,
    длинная сторона не больше 1600 px; WebP, качество 82."""
    scale = max(MIN_SCALE,
                (native['width'] / box.width) if box.width else MIN_SCALE,
                (native['height'] / box.height) if box.height else MIN_SCALE)
    scale = min(scale, MAX_SIDE / max(box.width, box.height))
    pix = page.get_pixmap(matrix=fitz.Matrix(scale, scale), clip=box, alpha=False)
    image = Image.frombytes('RGB', (pix.width, pix.height), pix.samples)
    image.save(path, 'WEBP', quality=WEBP_QUALITY, method=6)
    return pix.width, pix.height


def build_items(block_rows):
    """Элементы блока: заголовки пунктов, подписи строк таблицы и абзацы — по правилам
    раздела 3 проекта. Текст абзацев — строки текста ТЗ, разрезанные по границе колонок."""
    items = []
    state = {'section': None, 'since_left': 0, 'paragraph': None}

    def close_paragraph():
        paragraph = state['paragraph']
        if paragraph is None:
            return
        text, portions = '', paragraph['portions']
        for portion in portions:
            if not text:
                text = portion
            elif HYPHEN_END.search(text) and LOWER_START.match(portion):
                text += portion       # перенос слова через дефис — без пробела
            else:
                text += ' ' + portion
        items.append({'type': 'p', 'lines': paragraph['lines'], 'text': text,
                      'bullet': paragraph['bullet']})
        state['paragraph'] = None

    def heading_item(line):
        item = {'type': 'heading', 'section': state['section']['section'], 'raw': '', 'line': line}
        items.append(item)
        state['section']['heading'] = item

    def boundary(row, part):
        """Граница текста строки: правое поле листа или левый край обтекаемой картинки."""
        edge = row['right_edge']
        for figure in row['figures']:
            box = figure['box']
            if box.y0 - WRAP_PAD_Y <= part['mid'] <= box.y1 + WRAP_PAD_Y \
                    and box.x0 > part['x1'] and box.x0 - WRAP_PAD_X < edge:
                edge = box.x0 - WRAP_PAD_X
        return edge

    for m in block_rows:
        row, left, right = m['row'], m['left'], m['right']
        if row is None or m.get('page_no'):
            continue   # номер страницы — служебная строка листа, не текст требования
        if left and CHAPTER.match(left['text']) and not right:
            close_paragraph()
            state['section'] = None
            state['since_left'] = 0
            continue
        if left and HEADING.match(left['text']):
            close_paragraph()
            state['section'] = {'section': HEADING.match(left['text']).group(1), 'raw': [], 'heading': None}
            heading_item(m['line'])
            state['since_left'] = 0
        elif left:
            scrap = left['text'].strip()
            section = state['section']
            if section is None:
                pass                   # обрывок вне пункта (шапка таблицы) — не показывается
            elif state['since_left'] >= 5:
                close_paragraph()
                items.append({'type': 'label', 'text': scrap, 'line': m['line']})
            else:
                section['raw'].append(scrap)
                if section['heading'] is not None:
                    section['heading']['raw'] = ' '.join(section['raw'])
            state['since_left'] = 0
        if right:
            section = state['section']
            if section is not None and section['heading'] is None:
                heading_item(None)    # блок начат текстом пункта, начатого раньше
            # Порция абзаца — текст правой стороны строки листа; левая сторона (название
            # пункта, обрывок, подпись) в абзац не входит.
            portion = row['right_text']
            paragraph = state['paragraph']
            if paragraph is None:
                state['paragraph'] = {'lines': [m['line'], m['line']], 'portions': [portion],
                                      'bullet': bool(BULLET.match(portion)),
                                      'last_part': right, 'last_row': row}
            else:
                prev_part, prev_row = paragraph['last_part'], paragraph['last_row']
                edge = boundary(prev_row, prev_part)
                gap = edge - prev_part['x1']
                prev_text = paragraph['portions'][-1].rstrip()
                ends_sentence = prev_text[-1:] in '.;:!?'
                starts_capital = bool(re.match(r'^[A-ZА-ЯЁ]', portion)) \
                    or bool(NUMBERED.match(portion)) or bool(BULLET.match(portion))
                if BULLET.match(portion) or NUMBERED.match(portion) \
                        or (ends_sentence and gap >= SHORT_SIGN) \
                        or (not ends_sentence and gap >= SHORT_PLAIN) \
                        or (gap >= SHORT_CAPITAL and starts_capital):
                    close_paragraph()
                    state['paragraph'] = {'lines': [m['line'], m['line']], 'portions': [portion],
                                          'bullet': bool(BULLET.match(portion)),
                                          'last_part': right, 'last_row': row}
                else:
                    paragraph['portions'].append(portion)
                    paragraph['lines'][1] = m['line']
                    paragraph['last_part'], paragraph['last_row'] = right, row
            state['since_left'] += 1
    close_paragraph()
    section = state['section']
    if section is not None and section['heading'] is not None:
        section['heading']['raw'] = ' '.join(section['raw'])
    return items


def main():
    if len(sys.argv) < 2:
        fail('Использование: extract-sheet.py "<PDF ТЗ>" [номер ревизии]')
    pdf_path = Path(sys.argv[1])
    if not pdf_path.is_file():
        fail(f'нет PDF {pdf_path}')
    entry, directory, config = load_revision(int(sys.argv[2]) if len(sys.argv) > 2 else None)
    # Строки считаются только по \n — как в tools/lib.mjs; \f остаётся внутри строки.
    lines = (ROOT / config['text']).read_text(encoding='utf-8').split('\n')
    body = config['body']
    body_lines = lines[body['first'] - 1:body['last']]

    document = fitz.open(pdf_path)
    first_page = entry['firstTextPage']
    last_page = entry['firstTextPage'] + entry['textPages'] - 1

    cursor = 0
    matched_rows = []
    consumed_lines = set()
    figures = []
    for page_no in range(first_page, last_page + 1):
        page = document.load_page(page_no - 1)
        border = column_border(page)
        if border is None:
            fail(f'стр. {page_no}: не найдена граница колонок таблицы')
        rows = sheet_rows(page, border)
        right_edge = max((p['x1'] for row in rows for p in row['parts'] if p['side'] == 'right'),
                         default=0.0)
        page_figures = []
        for info in page.get_image_info():
            box = fitz.Rect(info['bbox'])
            if box.width < 20 or box.height < 20:
                continue                # точечные служебные изображения — не картинки ТЗ
            page_figures.append({'box': box, 'native': {'width': info['width'], 'height': info['height']}})
        page_figures.sort(key=lambda f: (round(f['box'].y0), f['box'].x0))
        for number, figure in enumerate(page_figures, start=1):
            figure['id'] = f'p{page_no}-{number}'
        for row in rows:
            row['right_edge'] = right_edge
            row['figures'] = [f for f in page_figures
                              if f['box'].y0 - WRAP_PAD_Y <= row['mid'] <= f['box'].y1 + WRAP_PAD_Y]
            rights = [p for p in row['parts'] if p['side'] == 'right']
            row['right_x0'] = min((p['x0'] for p in rights), default=None)
            row['right_x1'] = max((p['x1'] for p in rights), default=None)
        matched, cursor, consumed = match_page(rows, body_lines, cursor, page_no, body['first'])
        matched_rows.extend(matched)
        consumed_lines.update(consumed)

        for figure in page_figures:
            box = figure['box']
            beside, above, below = [], None, None
            for row in rows:
                if row['right_x1'] is None:
                    continue
                if box.y0 - BESIDE_TOL <= row['mid'] <= box.y1 + BESIDE_TOL \
                        and (row['right_x0'] >= box.x1 - BESIDE_TOL or row['right_x1'] <= box.x0 + BESIDE_TOL):
                    beside.append(row)
                elif row['mid'] < box.y0:
                    above = row       # ближе к картинке перезапишется более поздней строкой
                elif row['mid'] > box.y1 and below is None:
                    below = row
            figures.append({
                'id': figure['id'], 'page': page_no, 'file': f"figures/{figure['id']}.webp",
                'width': figure['native']['width'], 'height': figure['native']['height'],
                'share': round(box.width / (right_edge - border), 4) if right_edge > border else 0,
                'beside': beside, 'above': above, 'below': below,
                'box': [round(v, 1) for v in box],
            })
    trailing = [line for line in body_lines[cursor:] if normalize(line).strip()]
    if trailing:
        # За последней страницей основного текста в границах тела идут приложения — они вне строк
        # листа этих страниц; сообщаем и продолжаем.
        print(f'После стр. {last_page} в теле текста {len(trailing)} строк без строк листа '
              f'(начала приложений): {trailing[0][:50]}')

    figures_dir = directory / 'figures'
    figures_dir.mkdir(exist_ok=True)
    for page_no in range(first_page, last_page + 1):
        page = document.load_page(page_no - 1)
        for figure in [f for f in figures if f['page'] == page_no]:
            width, height = render_figure(page, fitz.Rect(figure.pop('box')), figure,
                                           figures_dir / f"{figure['id']}.webp")
            figure['width'], figure['height'] = width, height

    # beside/above/below фигур — номера строк текста требований (строка листа может
    # сопоставляться двум строкам текста; берётся строка правой части).
    def line_of(row):
        if row is None:
            return None
        rights = [m for m in matched_rows if m['row'] is row and m['right'] is not None]
        return rights[0]['line'] if rights else None

    for figure in figures:
        figure['beside'] = sorted({line_of(r) for r in figure['beside']} - {None})
        figure['above'] = line_of(figure['above'])
        figure['below'] = line_of(figure['below'])

    by_line = {m['line'] - body['first']: m for m in matched_rows}
    # Строки без своей строки листа: отложенный обрывок левой колонки и хвост приложений —
    # их содержимое учитывается строкой листа, к которой они относятся, либо вне основного текста.
    stub = lambda i: {'line': body['first'] + i, 'row': None, 'left': None, 'right': None}
    for i in consumed_lines:
        by_line.setdefault(i, stub(i))

    # Блоки между пустыми строками текста ТЗ — как blockOf у сборки реестра.
    blocks, current, start = [], [], None
    for i, line in enumerate(body_lines):
        if normalize(line).strip():
            if start is None:
                start = i
            current.append(by_line.get(i) or stub(i))
        elif current:
            blocks.append({'first': body['first'] + start, 'last': body['first'] + i - 1, 'rows': current})
            current, start = [], None
    if current:
        blocks.append({'first': body['first'] + start, 'last': body['last'], 'rows': current})

    sheet_blocks = [{'first': b['first'], 'last': b['last'], 'items': build_items(b['rows'])}
                    for b in blocks]
    sheet = {'body': {'first': body['first'], 'last': body['last']},
             'blocks': sheet_blocks, 'figures': figures}
    (directory / 'sheet.json').write_text(json.dumps(sheet, ensure_ascii=False, indent=1) + '\n',
                                           encoding='utf-8')
    with_records = sum(1 for b in sheet_blocks if b['items'])
    total = sum(len(b['items']) for b in sheet_blocks)
    print(f'Структура листа ревизии {entry["n"]}: страниц {last_page - first_page + 1}, '
          f'строк {len(matched_rows)}, блоков {len(sheet_blocks)} (с элементами {with_records}), '
          f'элементов {total}, картинок {len(figures)}')


if __name__ == '__main__':
    main()
