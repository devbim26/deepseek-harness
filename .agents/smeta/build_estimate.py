"""Build the estimate workbook and PDF from a JSON specification.

Usage::

    python build_estimate.py spec.json --out-dir out/

Every total in the workbook is a formula: the local estimate multiplies volume by
unit price and sums the columns, and the summary calculation references those
cells together with the norm cells. The PDF mirrors the same amounts. Amounts are
rounded to kopecks; the summary chain rounds once per line, so the PDF can differ
from the workbook by a kopeck only when a norm cell is edited by hand.
"""

from __future__ import annotations

import argparse
import json
import pathlib
from dataclasses import dataclass
from decimal import Decimal, ROUND_HALF_UP

from openpyxl import Workbook
from openpyxl.styles import Alignment, Font, PatternFill
from reportlab.lib import colors
from reportlab.lib.pagesizes import A4, landscape
from reportlab.lib.styles import ParagraphStyle, getSampleStyleSheet
from reportlab.lib.units import mm
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.platypus import (PageBreak, Paragraph, SimpleDocTemplate, Spacer, Table, TableStyle)

import norms as nrm

MONEY = "#,##0.00"
PERCENT = "0.00"
FONT_REGULAR = r"C:\Windows\Fonts\arial.ttf"
FONT_BOLD = r"C:\Windows\Fonts\arialbd.ttf"


def money(value: float) -> Decimal:
    """Round to kopecks with commercial rounding.

    :param value: unrounded amount.
    :returns: amount quantised to two decimal places.
    """
    return Decimal(str(value)).quantize(Decimal("0.01"), rounding=ROUND_HALF_UP)


@dataclass
class Position:
    """One priced position of the local estimate."""

    code: str
    title: str
    unit: str
    volume: float
    price: float
    zp: float
    em: float
    zp_m: float
    materials: float
    labor: float

    @property
    def total(self) -> float:
        """Direct costs for the position."""
        return self.volume * self.price

    @property
    def wage(self) -> float:
        """Wage bill included in the position: builders plus machinists."""
        return self.volume * (self.zp + self.zp_m)


def load_spec(path: pathlib.Path) -> dict:
    """Read and minimally validate the estimate specification.

    :param path: path to the JSON specification.
    :returns: parsed specification.
    """
    spec = json.loads(path.read_text(encoding="utf-8"))
    for key in ("object", "positions"):
        if key not in spec:
            raise ValueError(f"specification lacks '{key}'")
    if not spec["positions"]:
        raise ValueError("specification has no positions: nothing to estimate")
    return spec


def select_norms(spec: dict) -> nrm.NormSet:
    """Resolve the norm set named in the specification.

    :param spec: parsed specification.
    :returns: concrete norms with their sources.
    """
    keys = spec.get("norms", {})
    selected = nrm.default_set()
    if "ohr_opr" in keys:
        selected.ohr_opr = nrm.OHR_OPR[keys["ohr_opr"]]
    if "plan_profit" in keys:
        selected.plan_profit = nrm.PLAN_PROFIT[keys["plan_profit"]]
    if "vzis" in keys:
        selected.vzis = nrm.VZIS[keys["vzis"]]
    if "winter" in keys:
        selected.winter = nrm.WINTER[keys["winter"]]
    if "contingency" in keys:
        selected.contingency = nrm.CONTINGENCY[keys["contingency"]]
    return selected


def compute(positions: list[Position], selected: nrm.NormSet) -> dict[str, Decimal]:
    """Compute the chain exactly as the workbook formulas do.

    Every line rounds to kopecks, and a component is summed only after its own
    rounding, so the PDF and the recalculated workbook agree to the kopeck.

    :param positions: priced positions.
    :param selected: norms applied to the wage bill.
    :returns: named amounts of the summary calculation.
    """
    def rounded(values: list[float]) -> Decimal:
        """Sum values already rounded to kopecks."""
        return sum((money(v) for v in values), Decimal("0.00"))

    direct = rounded([p.total for p in positions])
    zp_total = rounded([p.volume * p.zp for p in positions])
    zp_m_total = rounded([p.volume * p.zp_m for p in positions])
    em_total = rounded([p.volume * p.em for p in positions])
    materials = rounded([p.volume * p.materials for p in positions])
    labor = money(sum(p.volume * p.labor for p in positions))
    wage = zp_total + zp_m_total

    ohr = money(float(wage) * selected.ohr_opr.percent / 100)
    profit = money(float(wage) * selected.plan_profit.percent / 100)
    chapter2 = direct + ohr + profit

    vzis = money(float(wage) * selected.vzis.percent / 100)
    vzis_return = money(-float(vzis) * nrm.VZIS_RETURN.percent / 100)
    chapter8 = vzis + vzis_return

    winter = money(float(wage) * selected.winter.percent / 100)
    insurance = money((float(wage) + float(vzis) * 0.25) * nrm.INSURANCE.percent / 100)
    base18 = chapter2 + chapter8 + winter
    acceptance = money(float(base18) * nrm.ACCEPTANCE.percent / 100)
    mtb = money(float(base18) * nrm.MTB.percent / 100)
    chapter9 = winter + insurance + acceptance + mtb

    chapters19 = chapter2 + chapter8 + chapter9
    customer = money(float(chapters19) * nrm.customer_fee(float(chapters19)).percent / 100)
    supervision = money(float(chapters19) * nrm.AUTHOR_SUPERVISION.percent / 100)
    chapter10 = customer + supervision

    chapters110 = chapters19 + chapter10
    contingency = money(float(chapters110) * selected.contingency.percent / 100)
    with_contingency = chapters110 + contingency
    vat = money(float(with_contingency) * selected.vat.percent / 100)
    total = with_contingency + vat

    return {
        "direct": direct, "zp": zp_total, "em": em_total, "zp_m": zp_m_total,
        "materials": materials, "labor": labor, "wage": wage,
        "ohr": ohr, "profit": profit, "chapter2": chapter2,
        "vzis": vzis, "vzis_return": vzis_return, "chapter8": chapter8,
        "winter": winter, "insurance": insurance, "acceptance": acceptance,
        "mtb": mtb, "chapter9": chapter9,
        "chapters19": chapters19, "customer": customer,
        "supervision": supervision, "chapter10": chapter10,
        "chapters110": chapters110, "contingency": contingency,
        "with_contingency": with_contingency, "vat": vat, "total": total,
    }


HEADERS_LOCAL = (
    "№", "Обоснование", "Наименование работ", "Ед. изм.", "Объём",
    "Цена за ед., руб.", "Всего ПЗ, руб.", "ОЗП за ед.", "ЭМ за ед.", "ЗПМ за ед.",
    "Матер. за ед.", "Труд-ты за ед.", "ОЗП всего, руб.", "ЭМ всего, руб.",
    "ЗПМ всего, руб.", "Материалы всего, руб.", "Трудозатраты, чел.-ч",
)


def build_workbook(spec: dict, positions: list[Position], totals: dict, path: pathlib.Path) -> None:
    """Write the six-sheet estimate workbook with formula-driven totals.

    :param spec: parsed specification.
    :param positions: priced positions.
    :param totals: computed summary amounts.
    :param path: target workbook path.
    """
    wb = Workbook()
    bold = Font(bold=True)
    head_fill = PatternFill("solid", fgColor="DDEBF7")

    _sheet_title(wb, spec, totals, bold)
    _sheet_volumes(wb, positions, bold, head_fill)
    local_refs = _sheet_local(wb, positions, spec, bold, head_fill)
    _sheet_resources(wb, spec, positions, bold, head_fill)
    _sheet_summary(wb, local_refs, spec, bold, head_fill)
    _sheet_assumptions(wb, spec, bold)

    wb.save(path)


def _sheet_title(wb: Workbook, spec: dict, totals: dict, bold: Font) -> None:
    """Write the title sheet."""
    ws = wb.active
    ws.title = "Титул"
    obj = spec["object"]
    ws.column_dimensions["A"].width = 36
    ws.column_dimensions["B"].width = 78
    ws["A1"] = "Сметная документация"
    ws["A1"].font = Font(bold=True, size=14)
    rows = [
        ("Объект", obj.get("name", "")),
        ("Заказчик", obj.get("customer", "")),
        ("Подрядчик", obj.get("contractor", "")),
        ("Основание", obj.get("basis", "")),
        ("Район, город", obj.get("location", "")),
        ("Зона строительства", obj.get("zone", "")),
        ("Дата цен", obj.get("price_date", "")),
        ("База", obj.get("base", "")),
        ("Полная сметная стоимость, руб.", float(totals["total"])),
    ]
    for index, (key, value) in enumerate(rows, start=3):
        ws.cell(row=index, column=1, value=key).font = bold
        cell = ws.cell(row=index, column=2, value=value)
        if isinstance(value, float):
            cell.number_format = MONEY


def _sheet_volumes(wb: Workbook, positions: list[Position], bold: Font, head_fill: PatternFill) -> int:
    """Write the bill of quantities and return its last data row."""
    ws = wb.create_sheet("Ведомость объёмов")
    headers = ("№", "Обоснование", "Наименование работ", "Ед. изм.", "Объём")
    ws.append(headers)
    for column in range(1, len(headers) + 1):
        ws.cell(row=1, column=column).font = bold
        ws.cell(row=1, column=column).fill = head_fill
    for index, position in enumerate(positions, start=1):
        ws.append([index, position.code, position.title, position.unit, position.volume])
    ws.freeze_panes = "A2"
    for column, width in zip("ABCDE", (5, 16, 64, 11, 12)):
        ws.column_dimensions[column].width = width
    return ws.max_row


def _sheet_local(wb: Workbook, positions: list[Position], spec: dict,
                 bold: Font, head_fill: PatternFill) -> dict[str, str]:
    """Write the local estimate and return cell references for the summary.

    :returns: mapping of summary keys to ``'Локальная смета'!G<row>`` references.
    """
    ws = wb.create_sheet("Локальная смета")
    ws.append(HEADERS_LOCAL)
    for column in range(1, len(HEADERS_LOCAL) + 1):
        ws.cell(row=1, column=column).font = bold
        ws.cell(row=1, column=column).fill = head_fill
        ws.cell(row=1, column=column).alignment = Alignment(wrap_text=True, vertical="center")

    first = 2
    for offset, position in enumerate(positions):
        row = first + offset
        ws.cell(row=row, column=1, value=offset + 1)
        ws.cell(row=row, column=2, value=position.code)
        ws.cell(row=row, column=3, value=position.title)
        ws.cell(row=row, column=4, value=position.unit)
        ws.cell(row=row, column=5, value=position.volume)
        ws.cell(row=row, column=6, value=position.price).number_format = MONEY
        ws.cell(row=row, column=7, value=_r(f"E{row}*F{row}")).number_format = MONEY
        ws.cell(row=row, column=8, value=position.zp).number_format = MONEY
        ws.cell(row=row, column=9, value=position.em).number_format = MONEY
        ws.cell(row=row, column=10, value=position.zp_m).number_format = MONEY
        ws.cell(row=row, column=11, value=position.materials).number_format = MONEY
        ws.cell(row=row, column=12, value=position.labor).number_format = MONEY
        ws.cell(row=row, column=13, value=_r(f"E{row}*H{row}")).number_format = MONEY
        ws.cell(row=row, column=14, value=_r(f"E{row}*I{row}")).number_format = MONEY
        ws.cell(row=row, column=15, value=_r(f"E{row}*J{row}")).number_format = MONEY
        ws.cell(row=row, column=16, value=_r(f"E{row}*K{row}")).number_format = MONEY
        ws.cell(row=row, column=17, value=_r(f"E{row}*L{row}")).number_format = MONEY

    last = first + len(positions) - 1
    direct_row = last + 1
    wage_row = direct_row + 1
    ohr_row = wage_row + 1
    profit_row = ohr_row + 1
    chapter_row = profit_row + 1

    ws.cell(row=direct_row, column=3, value="Итого прямые затраты").font = bold
    ws.cell(row=direct_row, column=7, value=_r(f"SUM(G{first}:G{last})")).number_format = MONEY
    for column in (13, 14, 15, 16, 17):
        letter = chr(64 + column)
        ws.cell(row=direct_row, column=column,
                value=_r(f"SUM({letter}{first}:{letter}{last})")).number_format = MONEY

    ws.cell(row=wage_row, column=3, value="Фонд оплаты труда (ОЗП + ЗПМ)").font = bold
    ws.cell(row=wage_row, column=7, value=_r(f"M{direct_row}+O{direct_row}")).number_format = MONEY

    ws.cell(row=ohr_row, column=3, value="ОХР и ОПР")
    ws.cell(row=ohr_row, column=6, value=spec["_selected"].ohr_opr.percent).number_format = PERCENT
    ws.cell(row=ohr_row, column=7, value=_r(f"G{wage_row}*F{ohr_row}/100")).number_format = MONEY

    ws.cell(row=profit_row, column=3, value="Плановая прибыль")
    ws.cell(row=profit_row, column=6, value=spec["_selected"].plan_profit.percent).number_format = PERCENT
    ws.cell(row=profit_row, column=7, value=_r(f"G{wage_row}*F{profit_row}/100")).number_format = MONEY

    ws.cell(row=chapter_row, column=3, value="Итого по главе 2 (ПЗ + ОХР/ОПР + ПП)").font = bold
    ws.cell(row=chapter_row, column=7,
            value=_r(f"G{direct_row}+G{ohr_row}+G{profit_row}")).number_format = MONEY

    ws.freeze_panes = "C2"
    widths = (5, 14, 52, 9, 9, 12, 13, 11, 10, 11, 12, 12, 12, 11, 12, 13, 13)
    for index, width in enumerate(widths, start=1):
        ws.column_dimensions[chr(64 + index) if index <= 26 else "A"].width = width

    return {
        "direct": f"G{direct_row}",
        "wage": f"G{wage_row}",
        "chapter2": f"G{chapter_row}",
    }


def _sheet_resources(wb: Workbook, spec: dict, positions: list[Position],
                     bold: Font, head_fill: PatternFill) -> None:
    """Write the resource list."""
    ws = wb.create_sheet("Ресурсы")
    headers = ("Вид", "Код", "Наименование", "Ед. изм.", "Норма", "Цена, руб.", "Сумма, руб.")
    ws.append(headers)
    for column in range(1, len(headers) + 1):
        ws.cell(row=1, column=column).font = bold
        ws.cell(row=1, column=column).fill = head_fill
    for position in positions:
        for resource in spec.get("resources", {}).get(position.code, []):
            ws.append((resource.get("kind", ""), resource.get("code", ""), resource.get("name", ""),
                       resource.get("unit", ""), resource.get("norma", 0), resource.get("price", 0), None))
            row = ws.max_row
            ws.cell(row=row, column=6).number_format = MONEY
            ws.cell(row=row, column=7, value=_r(f"E{row}*F{row}")).number_format = MONEY
    ws.freeze_panes = "A2"
    for column, width in zip("ABCDEFG", (10, 12, 60, 9, 11, 13, 14)):
        ws.column_dimensions[column].width = width


def _sheet_summary(wb: Workbook, refs: dict[str, str], spec: dict,
                   bold: Font, head_fill: PatternFill) -> None:
    """Write the summary calculation, every line a formula over the local estimate."""
    ws = wb.create_sheet("Сводная")
    local = "'Локальная смета'!"
    ws.append(("№", "Наименование глав и строк", "Сумма, руб.", "Норма, %"))
    for column in range(1, 5):
        ws.cell(row=1, column=column).font = bold
        ws.cell(row=1, column=column).fill = head_fill

    selected: nrm.NormSet = spec["_selected"]

    def row(number: str, title: str, formula: str, percent: float | None = None,
            *, bold_row: bool = False) -> int:
        """Append one summary row and return its index."""
        index = ws.max_row + 1
        ws.cell(row=index, column=1, value=number)
        title_cell = ws.cell(row=index, column=2, value=title)
        amount = ws.cell(row=index, column=3, value=_round_formula(formula))
        amount.number_format = MONEY
        if percent is not None:
            ws.cell(row=index, column=4, value=percent).number_format = PERCENT
        if bold_row:
            title_cell.font = bold
            amount.font = bold
        return index

    row("1", "Глава 1. Подготовка территории строительства", "=0")
    chapter2 = row("2", "Глава 2. Основные здания, сооружения", f"={local}{refs['chapter2']}")
    row("3", "Глава 3. Здания, сооружения подсобного и обслуживающего назначения", "=0")
    row("4", "Глава 4. Здания, сооружения энергетического хозяйства", "=0")
    row("5", "Глава 5. Здания, сооружения транспортного хозяйства и связи", "=0")
    row("6", "Глава 6. Наружные сети и сооружения водоснабжения, канализации, теплоснабжения и газоснабжения", "=0")
    row("7", "Глава 7. Благоустройство территории", "=0")

    vzis_row = ws.max_row + 1
    vzis = row("8", "Глава 8. Временные здания и сооружения",
               f"={local}{refs['wage']}*D{vzis_row}/100", selected.vzis.percent)
    returned = row("", "  в том числе возврат материалов от разборки (15 %)",
                   f"=-C{vzis}*D{vzis + 1}/100", nrm.VZIS_RETURN.percent)
    chapter8 = row("", "  Итого по главе 8 за вычетом возврата", f"=C{vzis}+C{returned}", bold_row=True)

    winter = row("9", "Глава 9. Прочие работы и расходы (зимнее удорожание)",
                 f"={local}{refs['wage']}*D{ws.max_row + 1}/100", selected.winter.percent)
    insurance = row("", "  обязательные страховые взносы",
                    f"=({local}{refs['wage']}+C{vzis}*0.25)*D{ws.max_row + 1}/100",
                    nrm.INSURANCE.percent)
    acceptance = row("", "  подготовка объекта к приёмке",
                     f"=(C{chapter2}+C{chapter8}+C{winter})*D{ws.max_row + 1}/100",
                     nrm.ACCEPTANCE.percent)
    mtb = row("", "  развитие материально-технической базы",
              f"=(C{chapter2}+C{chapter8}+C{winter})*D{ws.max_row + 1}/100", nrm.MTB.percent)
    chapter9 = row("", "  Итого по главе 9",
                   f"=C{winter}+C{insurance}+C{acceptance}+C{mtb}", bold_row=True)

    chapters19 = row("", "Итого по главам 1-9",
                     f"=C{chapter2}+C{chapter8}+C{chapter9}", bold_row=True)

    customer_name = row("10", "Глава 10. Средства заказчика, застройщика", "=0", bold_row=True)
    fee_row = ws.max_row + 1
    scale = "IF(C{r}<=50000,2.69,IF(C{r}<=150000,2.50,IF(C{r}<=300000,2.18,IF(C{r}<=500000,1.96," \
            "IF(C{r}<=1000000,1.90,IF(C{r}<=5000000,1.87,IF(C{r}<=10000000,1.82," \
            "IF(C{r}<=20000000,1.79,1.75))))))))"
    row("", "  содержание заказчика, застройщика",
        f"=C{chapters19}*{scale.format(r=chapters19)}/100")
    supervision = row("", "  авторский надзор", f"=C{chapters19}*D{ws.max_row + 1}/100",
                      nrm.AUTHOR_SUPERVISION.percent)
    ws.cell(row=customer_name, column=3, value=f"=C{fee_row}+C{supervision}")

    chapters110 = row("", "Итого по главам 1-10",
                      f"=C{chapters19}+C{customer_name}", bold_row=True)
    contingency = row("", "Непредвиденные работы и затраты",
                      f"=C{chapters110}*D{ws.max_row + 1}/100", selected.contingency.percent)
    with_row = row("", "Итого с непредвиденными",
                   f"=C{chapters110}+C{contingency}", bold_row=True)
    vat = row("", "Налоги и отчисления (НДС)",
              f"=C{with_row}*D{ws.max_row + 1}/100", selected.vat.percent)
    row("", "ВСЕГО по сводному сметному расчёту", f"=C{with_row}+C{vat}", bold_row=True)

    ws.freeze_panes = "A2"
    ws.column_dimensions["A"].width = 5
    ws.column_dimensions["B"].width = 84
    ws.column_dimensions["C"].width = 18
    ws.column_dimensions["D"].width = 10


def _sheet_assumptions(wb: Workbook, spec: dict, bold: Font) -> None:
    """Write the assumptions sheet with every norm source."""
    ws = wb.create_sheet("Допущения")
    ws.column_dimensions["A"].width = 140
    ws["A1"] = "Допущения и источники"
    ws["A1"].font = Font(bold=True, size=12)
    lines = list(spec.get("assumptions", []))
    selected: nrm.NormSet = spec["_selected"]
    lines += [
        f"ОХР и ОПР: {selected.ohr_opr.percent:.2f} % — {selected.ohr_opr.source}",
        f"Плановая прибыль: {selected.plan_profit.percent:.2f} % — {selected.plan_profit.source}",
        f"ВЗиС: {selected.vzis.percent:.2f} % — {selected.vzis.source}",
        f"Возврат материалов от разборки ВЗиС: {nrm.VZIS_RETURN.percent:.0f} % — {nrm.VZIS_RETURN.source}",
        f"Зимнее удорожание: {selected.winter.percent:.2f} % — {selected.winter.source}",
        f"Непредвиденные: {selected.contingency.percent:.2f} % — {selected.contingency.source}",
        f"Обязательные страховые взносы: {nrm.INSURANCE.percent:.0f} % — {nrm.INSURANCE.source}",
        f"Подготовка к приёмке: {nrm.ACCEPTANCE.percent:.3f} % — {nrm.ACCEPTANCE.source}",
        f"Развитие МТБ: {nrm.MTB.percent:.2f} % — {nrm.MTB.source}",
        f"Авторский надзор: {nrm.AUTHOR_SUPERVISION.percent:.2f} % — {nrm.AUTHOR_SUPERVISION.source}",
        f"НДС: {nrm.VAT.percent:.0f} % — {nrm.VAT.source}",
    ]
    for index, line in enumerate(lines, start=3):
        cell = ws.cell(row=index, column=1, value=f"{index - 2}. {line}")
        cell.alignment = Alignment(wrap_text=True, vertical="top")


def build_pdf(spec: dict, positions: list[Position], totals: dict, path: pathlib.Path) -> None:
    """Write the estimate PDF with title, note, tables and page numbers.

    :param spec: parsed specification.
    :param positions: priced positions.
    :param totals: computed summary amounts.
    :param path: target PDF path.
    """
    pdfmetrics.registerFont(TTFont("Arial", FONT_REGULAR))
    pdfmetrics.registerFont(TTFont("Arial-Bold", FONT_BOLD))

    base = getSampleStyleSheet()["BodyText"]
    body = ParagraphStyle("Body", parent=base, fontName="Arial", fontSize=9, leading=12)
    small = ParagraphStyle("Small", parent=body, fontSize=7.5, leading=9)
    title = ParagraphStyle("Title", parent=body, fontName="Arial-Bold", fontSize=15, leading=19)
    heading = ParagraphStyle("Heading", parent=body, fontName="Arial-Bold", fontSize=11, leading=14,
                             spaceBefore=10, spaceAfter=6)

    obj = spec["object"]
    story: list = [Paragraph("Сметная документация", title), Spacer(1, 6 * mm)]
    story.append(Paragraph(obj.get("name", ""), body))
    story.append(Spacer(1, 4 * mm))
    meta = [
        ["Заказчик", obj.get("customer", "")],
        ["Подрядчик", obj.get("contractor", "")],
        ["Основание", obj.get("basis", "")],
        ["Район, город", obj.get("location", "")],
        ["Зона строительства", obj.get("zone", "")],
        ["Дата цен", obj.get("price_date", "")],
        ["База", obj.get("base", "")],
    ]
    story.append(_table(meta, [38 * mm, 110 * mm]))
    story.append(Paragraph("Пояснительная записка", heading))
    story.append(Paragraph(
        "Смета составлена по нормативам расхода ресурсов на основании актов Минстройархитектуры. "
        "Цены расценок пересчитаны индексами цен Белстата на указанную дату; повторное индексирование "
        "не выполняется. Прямые затраты не являются полной сметной стоимостью: ОХР и ОПР, плановая "
        "прибыль, средства на временные здания и сооружения, зимнее удорожание, обязательные страховые "
        "взносы, средства заказчика и непредвиденные работы начисляются отдельными строками.", body))

    story.append(Paragraph("Ведомость объёмов работ", heading))
    rows = [["№", "Обоснование", "Наименование работ", "Ед.", "Объём"]]
    for index, position in enumerate(positions, start=1):
        rows.append([str(index), position.code, Paragraph(position.title, small),
                     position.unit, f"{position.volume:g}"])
    story.append(_table(rows, [10 * mm, 24 * mm, 92 * mm, 14 * mm, 16 * mm], header=True, repeat=1))

    story.append(PageBreak())
    story.append(Paragraph("Локальная смета", heading))
    rows = [["№", "Обоснование", "Наименование работ", "Ед.", "Объём",
             "Цена, руб.", "Всего, руб.", "ОЗП, руб."]]
    for index, position in enumerate(positions, start=1):
        rows.append([str(index), position.code, Paragraph(position.title, small), position.unit,
                     f"{position.volume:g}", _money(position.price), _money(position.total),
                     _money(position.volume * position.zp)])
    rows.append(["", "", "Итого прямые затраты", "", "", "", _money(float(totals["direct"])), ""])
    story.append(_table(rows, [9 * mm, 20 * mm, 72 * mm, 12 * mm, 12 * mm, 18 * mm, 22 * mm, 20 * mm],
                        header=True, repeat=1))

    story.append(Paragraph("Сводный сметный расчёт", heading))
    rows = [["№", "Наименование глав и строк", "Сумма, руб."]]
    for number, name, amount in _summary_lines(totals, spec):
        rows.append([number, Paragraph(name, small), _money(amount)])
    story.append(_table(rows, [10 * mm, 120 * mm, 30 * mm], header=True, repeat=1))

    story.append(Paragraph("Допущения и источники норм", heading))
    for index, line in enumerate(spec.get("assumptions", []), start=1):
        story.append(Paragraph(f"{index}. {line}", small))
    selected: nrm.NormSet = spec["_selected"]
    for rate in (selected.ohr_opr, selected.plan_profit, selected.vzis, nrm.VZIS_RETURN,
                 selected.winter, nrm.INSURANCE, nrm.ACCEPTANCE, nrm.MTB,
                 nrm.AUTHOR_SUPERVISION, selected.contingency, selected.vat):
        story.append(Paragraph(f"{rate.percent:g} % — {rate.source}", small))

    document = SimpleDocTemplate(
        str(path), pagesize=landscape(A4), leftMargin=12 * mm, rightMargin=12 * mm,
        topMargin=12 * mm, bottomMargin=14 * mm, title="Сметная документация", author="dsh-smeta")
    document.build(story, onFirstPage=_page_number, onLaterPages=_page_number)


def _summary_lines(totals: dict, spec: dict) -> list[tuple[str, str, float]]:
    """Return the summary rows of the PDF, mirroring the workbook sheet.

    :param totals: computed amounts.
    :param spec: parsed specification.
    :returns: rows of ``(number, title, amount)``.
    """
    selected: nrm.NormSet = spec["_selected"]
    return [
        ("1", "Подготовка территории строительства", 0.0),
        ("2", "Основные здания, сооружения", float(totals["chapter2"])),
        ("3", "Здания, сооружения подсобного и обслуживающего назначения", 0.0),
        ("4", "Здания, сооружения энергетического хозяйства", 0.0),
        ("5", "Здания, сооружения транспортного хозяйства и связи", 0.0),
        ("6", "Наружные сети и сооружения водоснабжения, канализации, теплоснабжения и газоснабжения", 0.0),
        ("7", "Благоустройство территории", 0.0),
        ("8", f"Временные здания и сооружения ({selected.vzis.percent:g} %)", float(totals["vzis"])),
        ("", "в том числе возврат материалов от разборки (15 %)",
         float(totals["vzis_return"]).__round__(2)),
        ("", "Итого по главе 8 за вычетом возврата", float(totals["chapter8"])),
        ("9", f"Глава 9. Прочие работы и расходы: зимнее удорожание ({selected.winter.percent:g} %)",
         float(totals["winter"])),
        ("", f"обязательные страховые взносы ({nrm.INSURANCE.percent:g} %)", float(totals["insurance"])),
        ("", f"подготовка объекта к приёмке ({nrm.ACCEPTANCE.percent:g} %)", float(totals["acceptance"])),
        ("", f"развитие материально-технической базы ({nrm.MTB.percent:g} %)", float(totals["mtb"])),
        ("", "Итого по главе 9", float(totals["chapter9"])),
        ("", "Итого по главам 1-9", float(totals["chapters19"])),
        ("10", "Глава 10. Средства заказчика, застройщика", float(totals["chapter10"])),
        ("", "содержание заказчика, застройщика", float(totals["customer"])),
        ("", f"авторский надзор ({nrm.AUTHOR_SUPERVISION.percent:g} %)", float(totals["supervision"])),
        ("", "Итого по главам 1-10", float(totals["chapters110"])),
        ("", f"Непредвиденные работы и затраты ({selected.contingency.percent:g} %)",
         float(totals["contingency"])),
        ("", "Итого с непредвиденными", float(totals["with_contingency"])),
        ("", f"Налоги и отчисления (НДС {selected.vat.percent:g} %)", float(totals["vat"])),
        ("", "ВСЕГО по сводному сметному расчёту", float(totals["total"])),
    ]


def _r(expr: str) -> str:
    """Wrap an arithmetic expression in a kopeck rounding formula.

    :param expr: expression without the leading equals sign.
    :returns: Excel formula rounded to two decimals.
    """
    return f"=ROUND({expr},2)"


def _round_formula(formula: str) -> str:
    """Round every summary amount to kopecks so the chain matches the PDF.

    :param formula: formula starting with ``=``.
    :returns: formula wrapped in ``ROUND``, or the input when already constant.
    """
    if not formula.startswith("="):
        return formula
    body = formula[1:]
    if body.startswith("ROUND("):
        return formula
    return f"=ROUND({body},2)"


def _money(value: float) -> str:
    """Format an amount with a space thousands separator and two decimals.

    :param value: amount to format.
    :returns: formatted amount.
    """
    return f"{value:,.2f}".replace(",", " ")


def _table(rows: list, widths: list[float], *, header: bool = False, repeat: int = 0) -> Table:
    """Build a bordered table with the shared estimate styling.

    :param rows: table rows.
    :param widths: column widths.
    :param header: whether the first row is a header.
    :param repeat: number of leading rows repeated on every page.
    :returns: ready-to-flow table.
    """
    table = Table(rows, colWidths=widths, repeatRows=repeat)
    commands = [
        ("GRID", (0, 0), (-1, -1), 0.4, colors.grey),
        ("FONTNAME", (0, 0), (-1, -1), "Arial"),
        ("FONTSIZE", (0, 0), (-1, -1), 7.5),
        ("VALIGN", (0, 0), (-1, -1), "TOP"),
        ("ALIGN", (-2, 1), (-1, -1), "RIGHT"),
    ]
    if header:
        commands += [("BACKGROUND", (0, 0), (-1, 0), colors.HexColor("#DDEBF7")),
                     ("FONTNAME", (0, 0), (-1, 0), "Arial-Bold")]
    table.setStyle(TableStyle(commands))
    return table


def _page_number(canvas, document) -> None:
    """Draw the page number at the bottom of every page.

    :param canvas: reportlab canvas.
    :param document: document being built.
    """
    canvas.saveState()
    canvas.setFont("Arial", 8)
    canvas.drawRightString(landscape(A4)[0] - 12 * mm, 8 * mm, f"{document.page}")
    canvas.restoreState()


def main() -> None:
    """Entry point: read the specification, compute, write both artefacts."""
    parser = argparse.ArgumentParser(description="Build the estimate XLSX and PDF")
    parser.add_argument("spec", type=pathlib.Path, help="JSON specification")
    parser.add_argument("--out-dir", type=pathlib.Path, default=pathlib.Path("."))
    args = parser.parse_args()

    spec = load_spec(args.spec)
    spec["_selected"] = select_norms(spec)
    positions = [Position(**item) for item in spec["positions"]]
    totals = compute(positions, spec["_selected"])

    args.out_dir.mkdir(parents=True, exist_ok=True)
    stem = spec["object"].get("file_stem", "смета")
    workbook = args.out_dir / f"{stem}.xlsx"
    document = args.out_dir / f"{stem}.pdf"
    build_workbook(spec, positions, totals, workbook)
    build_pdf(spec, positions, totals, document)
    print(json.dumps({"xlsx": str(workbook), "pdf": str(document),
                      "total": float(totals["total"])}, ensure_ascii=False))


if __name__ == "__main__":
    main()
