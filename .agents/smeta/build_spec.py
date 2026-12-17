"""Build an estimate specification from rascenka codes and volumes.

Usage::

    python build_spec.py --name "Жилой дом" --out spec.json Е8-63-1=50.92

The script asks the smeta server for the rascenka card and the direct costs, then
writes the JSON that ``build_estimate.py`` consumes. Volumes are given in the
rascenka unit, for example ``50.92`` for a norm measured in 100 m2 means 5092 m2.
"""

from __future__ import annotations

import argparse
import json
import pathlib
import sys

import smeta_client


def parse_position(token: str) -> tuple[str, float]:
    """Split a ``code=volume`` token.

    :param token: command-line token.
    :returns: rascenka code and volume.
    """
    if "=" not in token:
        raise SystemExit(f"ожидается КОД=ОБЪЁМ, получено: {token}")
    code, raw = token.split("=", 1)
    try:
        volume = float(raw.replace(",", "."))
    except ValueError as error:
        raise SystemExit(f"объём не число: {raw}") from error
    return code.strip(), volume


def build(name: str, tokens: list[str], norms: dict[str, str]) -> dict:
    """Collect positions and resources from the smeta server.

    :param name: object name for the title sheet.
    :param tokens: ``code=volume`` pairs.
    :param norms: keys of the norm tables.
    :returns: specification document.
    """
    positions: list[dict] = []
    resources: dict[str, list[dict]] = {}
    warnings: list[str] = []
    price_date = ""

    for token in tokens:
        code, volume = parse_position(token)
        card = smeta_client.rascenka(code)
        calc = smeta_client.position(code, volume)
        # Сервер отдаёт ошибку внутри успешного ответа: «расценка не найдена в базе».
        if card.get("error") or calc.get("error"):
            raise SystemExit(str(calc.get("error") or card.get("error")))
        price_date = calc.get("price_date", "")
        unit_price = calc["total"] / volume if volume else 0.0
        positions.append({
            "code": code,
            "title": calc["title"].strip(),
            "unit": calc["unit"],
            "volume": volume,
            "price": round(unit_price, 4),
            "zp": round(card["zarplata"], 4),
            "em": round(card["ekspl_mashin"], 4),
            "zp_m": round(card["v_tch_zp_mashin"], 4),
            "materials": round(card["materialy"], 4),
            "labor": round(calc["trud"]["stroiteley_chel_ch"] / volume, 4) if volume else 0.0,
        })
        resources[code] = [{
            "kind": row["kind"],
            "code": row["code"],
            "name": row["name"],
            "unit": row["unit"],
            "norma": row["kol"],
            "price": row["cena_ed"],
        } for row in calc.get("rows", [])]
        for warning in calc.get("warnings", []):
            warnings.append(f"{code}: {warning}")

    assumptions = [
        "Объёмы заданы в единицах расценки при сборке спецификации.",
        f"Цены расценок: {price_date}; повторное индексирование не выполняется.",
    ] + warnings
    return {
        "object": {
            "name": name,
            "customer": "<заказчик — уточнить>",
            "contractor": "<подрядчик — уточнить>",
            "basis": "<основание — уточнить>",
            "location": "<район, город — уточнить>",
            "zone": "<городское строительство / сельская местность>",
            "price_date": price_date,
            "base": "НРР-2017, выгрузка 8844",
            "file_stem": name,
        },
        "norms": norms,
        "positions": positions,
        "resources": resources,
        "assumptions": assumptions,
    }


def main() -> None:
    """Entry point."""
    for stream in (sys.stdout, sys.stderr):
        try:
            stream.reconfigure(encoding="utf-8")
        except AttributeError:  # not reconfigurable
            pass

    parser = argparse.ArgumentParser(description="Собрать спецификацию сметы из кодов и объёмов")
    parser.add_argument("tokens", nargs="+", metavar="КОД=ОБЪЁМ")
    parser.add_argument("--name", required=True, help="наименование объекта")
    parser.add_argument("--out", type=pathlib.Path, required=True, help="путь к JSON")
    parser.add_argument("--ohr", default="construction_city")
    parser.add_argument("--profit", default="construction_city")
    parser.add_argument("--vzis", default="housing")
    parser.add_argument("--winter", default="housing_masonry")
    parser.add_argument("--contingency", default="housing_individual")
    args = parser.parse_args()

    norms = {
        "ohr_opr": args.ohr,
        "plan_profit": args.profit,
        "vzis": args.vzis,
        "winter": args.winter,
        "contingency": args.contingency,
    }
    spec = build(args.name, args.tokens, norms)
    args.out.write_text(json.dumps(spec, ensure_ascii=False, indent=2), encoding="utf-8")
    print(f"записано: {args.out} — позиций {len(spec['positions'])}")


if __name__ == "__main__":
    main()
