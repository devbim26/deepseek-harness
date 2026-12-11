"""Norms used to build an estimate under the Belarusian 2026 rules.

Every value carries its act, article and base; nothing here is a remembered
"typical" figure. Values are percentages unless stated otherwise.

Sources
-------
* ОХР/ОПР and плановая прибыль — постановление Минстройархитектуры
  от 17.12.2025 № 146, приложение 1 (в силе с 13.02.2026).
* ВЗиС — НРР 8.01.102-2022, таблица А.1 (постановление № 23 от 14.02.2022).
* Зимние — НРР 8.01.103-2022, приложение А части 1 (там же).
* Обязательные страховые взносы, подготовка к приёмке, развитие МТБ,
  содержание заказчика, авторский надзор, непредвиденные — постановление
  № 116 от 13.10.2025 (ред. № 149 от 20.12.2025), пункты 31.2, 31.9, 31.14,
  32.1, 32.2, 33.
"""

from __future__ import annotations

from dataclasses import dataclass, field

#: Base of every percentage here: wage bill of builders and machinists.
BASE = "ЗП рабочих-строителей и машинистов"


@dataclass(frozen=True)
class Rate:
    """One percentage norm with its provenance."""

    percent: float
    source: str


#: ОХР и ОПР по видам работ — приложение 1 к постановлению № 146.
OHR_OPR: dict[str, Rate] = {
    "construction_city": Rate(67.30, "№ 146, прил. 1, п. 1.1 — строительные работы, городское строительство"),
    "construction_rural": Rate(80.54, "№ 146, прил. 1, п. 1.2 — строительные работы, сельская местность"),
    "precast_frame_city": Rate(109.31, "№ 146, прил. 1, п. 2.1 — монтаж сборных ЖБК каркасных зданий и КПД, город"),
    "precast_frame_rural": Rate(125.75, "№ 146, прил. 1, п. 2.2 — монтаж сборных ЖБК каркасных зданий и КПД, село"),
    "metal_frame": Rate(73.09, "№ 146, прил. 1, п. 3 — монтаж металлоконструкций каркасных зданий"),
    "electrical": Rate(61.01, "№ 146, прил. 1, п. 4.8 — электромонтажные работы"),
    "equipment_install": Rate(39.37, "№ 146, прил. 1, п. 4.7 — монтаж оборудования"),
    "sanitary_city": Rate(82.93, "№ 146, прил. 1, п. 4.2.1 — внутренние санитарно-технические работы, город"),
    "sanitary_rural": Rate(95.37, "№ 146, прил. 1, п. 4.2.2 — внутренние санитарно-технические работы, село"),
    "heat_insulation": Rate(70.28, "№ 146, прил. 1, п. 4.3 — теплоизоляционные работы"),
}

#: Плановая прибыль по видам работ — приложение 1 к постановлению № 146.
PLAN_PROFIT: dict[str, Rate] = {
    "construction_city": Rate(61.18, "№ 146, прил. 1, п. 1.1"),
    "construction_rural": Rate(61.93, "№ 146, прил. 1, п. 1.2"),
    "precast_frame_city": Rate(105.63, "№ 146, прил. 1, п. 2.1"),
    "precast_frame_rural": Rate(106.76, "№ 146, прил. 1, п. 2.2"),
    "metal_frame": Rate(61.26, "№ 146, прил. 1, п. 3"),
    "electrical": Rate(35.49, "№ 146, прил. 1, п. 4.8"),
    "equipment_install": Rate(32.65, "№ 146, прил. 1, п. 4.7"),
    "sanitary_city": Rate(64.32, "№ 146, прил. 1, п. 4.2.1"),
    "sanitary_rural": Rate(64.32, "№ 146, прил. 1, п. 4.2.2"),
    "heat_insulation": Rate(43.78, "№ 146, прил. 1, п. 4.3"),
}

#: Коэффициенты к нормам ОХР/ОПР и ПП — пункт 1.1 постановления № 146.
COEFF_RECONSTRUCTION = Rate(1.10, "№ 146, п. 1.1 — реконструкция и модернизация, кроме жилфонда")
COEFF_CURRENT_REPAIR = Rate(1.115, "№ 146, п. 1.1 — текущий ремонт, к нормам плановой прибыли")

#: ВЗиС от заработной платы по итогу глав 1-7 — НРР 8.01.102-2022, таблица А.1.
VZIS: dict[str, Rate] = {
    "housing": Rate(4.5, "НРР 8.01.102-2022, табл. А.1, п. 4.1.а — жилые дома всех типов"),
    "housing_quarter": Rate(3.7, "НРР 8.01.102-2022, табл. А.1, п. 4.1.б — районы (кварталы) жилой застройки"),
    "public_buildings": Rate(6.1, "НРР 8.01.102-2022, табл. А.1, п. 4.3 — школы, сады, магазины, административные здания"),
    "utilities": Rate(4.7, "НРР 8.01.102-2022, табл. А.1, п. 4.5 — объекты коммунального назначения"),
    "external_networks": Rate(3.8, "НРР 8.01.102-2022, табл. А.1, п. 4.6 — наружные сети линейной части"),
    "industry_generic": Rate(10.1, "НРР 8.01.102-2022, табл. А.1, п. 5.8 — прочие виды строительства"),
}

#: Зимние удорожания от заработной платы по итогу глав 1-7 — НРР 8.01.103-2022, прил. А ч. 1.
WINTER: dict[str, Rate] = {
    "housing_panel": Rate(2.34, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.1 — жилые крупнопанельные и объёмно-блочные"),
    "housing_masonry": Rate(2.58, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.2 — жилые кирпичные, каркасные, из блоков"),
    "housing_wood": Rate(3.59, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.3 — жилые деревянные"),
    "housing_monolithic": Rate(3.35, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.4 — жилые монолитные"),
    "public_buildings": Rate(2.96, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.5 — здания общественного назначения"),
    "utilities": Rate(2.96, "НРР 8.01.103-2022, прил. А ч. 1, п. 11.7 — объекты коммунального хозяйства"),
}

#: Возврат материалов от разборки временных зданий и сооружений.
VZIS_RETURN = Rate(15.0, "п. 30 № 116; п. 2.2 НРР 8.01.102-2022")

#: Нормы, заданные самой Инструкцией № 116.
INSURANCE = Rate(34.0, "п. 31.2 № 116 — обязательные страховые взносы")
ACCEPTANCE = Rate(0.306, "п. 31.9 № 116 — подготовка объекта к приёмке, от глав 1-8 без оборудования")
MTB = Rate(1.53, "п. 31.14 № 116 — развитие материально-технической базы, от глав 1-8 без монтируемого оборудования")
AUTHOR_SUPERVISION = Rate(0.21, "п. 32.2 № 116 — авторский надзор, от граф 3-6 глав 1-9, объекты с разрешительной документацией до 01.01.2026")

#: Содержание заказчика, застройщика — п. 32.1 № 116, шкала от итога глав 1-9.
CUSTOMER_FEE_SCALE: tuple[tuple[float, float], ...] = (
    (50_000.0, 2.69),
    (150_000.0, 2.50),
    (300_000.0, 2.18),
    (500_000.0, 1.96),
    (1_000_000.0, 1.90),
    (5_000_000.0, 1.87),
    (10_000_000.0, 1.82),
    (20_000_000.0, 1.79),
    (float("inf"), 1.75),
)

#: Непредвиденные работы и затраты — пункт 33 № 116, от итога глав 1-10.
CONTINGENCY: dict[str, Rate] = {
    "industrial_individual": Rate(4.0, "п. 33.1 № 116 — производственные, индивидуальный проект"),
    "nonindustrial_individual": Rate(3.0, "п. 33.1 № 116 — непроизводственные, индивидуальный проект"),
    "housing_individual": Rate(2.0, "п. 33.1 № 116 — жилые дома, индивидуальный проект"),
    "industrial_standard": Rate(2.0, "п. 33.2 № 116 — производственные, типовой проект"),
    "housing_standard": Rate(1.5, "п. 33.2 № 116 — непроизводственные и жилые, типовой проект"),
    "current_repair": Rate(1.5, "п. 33.5 № 116 — текущий ремонт"),
}

#: Коэффициенты к непредвиденным — пункт 33 № 116.
CONTINGENCY_BUILDING_PROJECT = Rate(0.8, "п. 33.3 № 116 — строительный проект")
CONTINGENCY_EXPERIMENTAL = Rate(1.25, "п. 33.4 № 116 — экспериментальные объекты")

#: Налог на добавленную стоимость.
VAT = Rate(20.0, "Налоговый кодекс Республики Беларусь, статья 102")


def customer_fee(total_chapters_1_9: float) -> Rate:
    """Return the customer-maintenance rate for a chapters 1-9 total.

    :param total_chapters_1_9: итог глав 1-9, рублей.
    :returns: применимая норма с шифром.
    """
    for ceiling, percent in CUSTOMER_FEE_SCALE:
        if total_chapters_1_9 <= ceiling:
            return Rate(percent, f"п. 32.1 № 116 — содержание заказчика, итог глав 1-9 до {ceiling:,.0f} руб.".replace(",", " "))
    raise AssertionError("шкала содержания заказчика не покрывает сумму")


@dataclass
class NormSet:
    """Selected norms for one estimate."""

    ohr_opr: Rate
    plan_profit: Rate
    vzis: Rate
    winter: Rate
    contingency: Rate
    vat: Rate = field(default=VAT)


def default_set() -> NormSet:
    """Return the norms for a residential building in city construction.

    :returns: набор норм для жилого дома, городское строительство.
    """
    return NormSet(
        ohr_opr=OHR_OPR["construction_city"],
        plan_profit=PLAN_PROFIT["construction_city"],
        vzis=VZIS["housing"],
        winter=WINTER["housing_masonry"],
        contingency=CONTINGENCY["housing_individual"],
    )
