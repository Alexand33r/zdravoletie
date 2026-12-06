"""One-page A4 report of a single scan, in English or Bulgarian.

Framework-free: the API hands in plain data and gets PDF bytes back.

The page says what the number is (a surrogate model's estimate of Anovator's
bodyAge score), how wrong it typically is on clients the model has not seen,
and which population it is compared with. Feature names come from core.catalog
in the requested language, never from the raw column names.

compose() builds every string on the page and render_pdf() only lays them out,
so the wording can be tested without reading a PDF.

Not thread-safe: matplotlib's rcParams and font caches are process-global, so
callers must serialise render_pdf(). The figure is built with the object API
and never registered with pyplot, so nothing outlives a call.
"""

from __future__ import annotations

import unicodedata
from collections.abc import Sequence
from dataclasses import dataclass
from datetime import date
from io import BytesIO
from typing import Any, Literal

import matplotlib
import numpy as np
from matplotlib.backends.backend_agg import FigureCanvasAgg
from matplotlib.figure import Figure
from matplotlib.lines import Line2D
from matplotlib.patches import Rectangle
from matplotlib.text import Text
from matplotlib.ticker import FuncFormatter, MaxNLocator

from core.catalog import feature_info

Locale = Literal["en", "bg"]
PopulationKind = Literal["synthetic_demo", "private"]
GapSource = Literal["estimated", "reported"]

LOCALES: tuple[Locale, ...] = ("en", "bg")
MAX_LABEL_CHARS = 80
TOP_CONTRIBUTIONS = 10
HISTOGRAM_BINS = 22

A4_INCHES = (8.27, 11.69)
INK = "#0F3E17"
TEXT = "#222222"
GRID = "#ECEBE6"
RAISES = "#B5652B"
LOWERS = "#2B7CAB"
POPULATION = "#4C9159"

# DejaVu Sans ships with matplotlib and covers Cyrillic. Type 42 embeds it as
# TrueType, which keeps the Bulgarian text selectable and searchable.
RC_PARAMS: dict[str, Any] = {
    "font.family": "DejaVu Sans",
    "pdf.fonttype": 42,
    "axes.unicode_minus": False,
    "text.usetex": False,
}

LEFT, RIGHT = 0.08, 0.92

DISCLAIMER: dict[Locale, str] = {
    "en": (
        "This tool approximates Anovator's bodyAge score. It is not a clinical measure of "
        "biological age, and it is not medical advice."
    ),
    "bg": (
        "Този инструмент дава приблизителна оценка на показателя bodyAge на Anovator. "
        "Това не е клинична мярка за биологична възраст и не е медицински съвет."
    ),
}

STRINGS: dict[Locale, dict[str, str]] = {
    "en": {
        "title": "bodyAge estimate report",
        "subtitle": "A surrogate model's estimate of Anovator's bodyAge score",
        "default_label": "Scan",
        "scan_date": "Scan date: {date}",
        "sex": "Sex: {sex}",
        "sex_F": "female",
        "sex_M": "male",
        "age": "Age: {age}",
        "gap_caption": "Estimated age gap",
        "gap_note": "Estimated bodyAge minus chronological age",
        "years": "years",
        "body_age": "Estimated bodyAge: {value} years",
        "percentile": "Higher than {n}% of the {scans} in this {population}.",
        "scans_one": "{k} scan",
        "scans_many": "{k} scans",
        "population_private": "population",
        "population_synthetic_demo": "synthetic demo population",
        "typical_error": "Typical error on clients the model has not seen: about {mae} years.",
        "drivers_title": "What moves this estimate most",
        "drivers_subtitle": "Contribution of each input to the estimated age gap, in years (SHAP values)",
        "raises": "Raises the estimate",
        "lowers": "Lowers the estimate",
        "drivers_axis": "Contribution to the estimated age gap (years)",
        "remainder": (
            "The other {n} inputs together: {value} years. "
            "The model's average estimate, where the contributions start: {base} years."
        ),
        "imputed_note": "* Not measured in this scan. The model used the median of its training data.",
        "histogram_estimated_private": "Estimated age gaps in this population",
        "histogram_estimated_synthetic_demo": "Estimated age gaps in the synthetic demo population",
        "histogram_reported_private": "Age gaps reported by Anovator in this population",
        "histogram_reported_synthetic_demo": "Age gaps in the synthetic demo population",
        "histogram_x": "Age gap (years)",
        "histogram_y": "Number of scans",
        "marker": "This scan: {value} years",
        "footer": "Model: {model} (surrogate), {n} inputs. Generated on {date}.",
        "grade": "grade {value}",
    },
    "bg": {
        "title": "Доклад за оценка на bodyAge",
        "subtitle": "Оценка на заместващ модел за показателя bodyAge на Anovator",
        "default_label": "Сканиране",
        "scan_date": "Дата на сканиране: {date}",
        "sex": "Пол: {sex}",
        "sex_F": "жена",
        "sex_M": "мъж",
        "age": "Възраст: {age} г.",
        "gap_caption": "Оценена възрастова разлика",
        "gap_note": "Оценена bodyAge минус реалната възраст",
        "years": "години",
        "body_age": "Оценена bodyAge: {value} години",
        "percentile": "По-високо от {n}% от {scans} в тази {population}.",
        "scans_one": "{k} сканиране",
        "scans_many": "{k}-те сканирания",
        "population_private": "популация",
        "population_synthetic_demo": "синтетична демо популация",
        "typical_error": "Типична грешка върху клиенти, които моделът не е виждал: около {mae} години.",
        "drivers_title": "Какво влияе най-силно на оценката",
        "drivers_subtitle": "Принос на всеки вход към оценената възрастова разлика, в години (SHAP стойности)",
        "raises": "Повишава оценката",
        "lowers": "Понижава оценката",
        "drivers_axis": "Принос към оценената възрастова разлика (години)",
        "remainder": (
            "Останалите {n} входа, общо: {value} години. "
            "Средната оценка на модела, от която тръгват приносите: {base} години."
        ),
        "imputed_note": "* Не е измерено при това сканиране. Моделът използва медианата от обучаващите данни.",
        "histogram_estimated_private": "Оценени възрастови разлики в тази популация",
        "histogram_estimated_synthetic_demo": "Оценени възрастови разлики в синтетичната демо популация",
        "histogram_reported_private": "Възрастови разлики, отчетени от Anovator, в тази популация",
        "histogram_reported_synthetic_demo": "Възрастови разлики в синтетичната демо популация",
        "histogram_x": "Възрастова разлика (години)",
        "histogram_y": "Брой сканирания",
        "marker": "Това сканиране: {value} години",
        # The Bulgarian date already ends with a full stop ("2026 г.").
        "footer": "Модел: {model} (заместващ), {n} входа. Генериран на {date}",
        "grade": "степен {value}",
    },
}

MONTHS: dict[Locale, tuple[str, ...]] = {
    "en": ("January", "February", "March", "April", "May", "June", "July", "August", "September", "October",
           "November", "December"),
    "bg": ("януари", "февруари", "март", "април", "май", "юни", "юли", "август", "септември", "октомври",
           "ноември", "декември"),
}

# Same table as the site (web/src/lib/features.ts); units not listed are international.
UNITS_BG: dict[str, str] = {
    "kg": "кг", "cm": "см", "kcal": "ккал", "ms": "мс", "ml": "мл", "bpm": "уд./мин", "kg/m²": "кг/м²",
}
# Written against the number, as in 14.5% and 180°.
UNITS_WITHOUT_SPACE = frozenset({"%", "°"})


@dataclass(frozen=True)
class Contribution:
    """One model input: its value after imputation and its SHAP value in years."""

    feature: str
    value: float
    shap: float
    imputed: bool = False


@dataclass(frozen=True)
class ReportInput:
    label: str
    locale: Locale
    sex: str | None
    age: float | None
    scanned_on: date | None
    gap: float
    base_value: float
    percentile: float | None
    contributions: Sequence[Contribution]
    population_gaps: np.ndarray
    population_kind: PopulationKind
    gap_source: GapSource
    typical_error: float
    model_name: str
    generated_on: date


@dataclass(frozen=True)
class DriverRow:
    name: str
    value: str
    shap: float
    shap_label: str


@dataclass(frozen=True)
class ReportText:
    """Every string on the page, already in the report's language."""

    title: str
    subtitle: str
    label: str
    facts: str
    gap_caption: str
    gap_value: str
    gap_unit: str
    gap_note: str
    body_age: str | None
    percentile: str | None
    typical_error: str
    drivers_title: str
    drivers_subtitle: str
    raises: str
    lowers: str
    drivers: tuple[DriverRow, ...]
    drivers_axis: str
    remainder: str | None
    imputed_note: str | None
    histogram_title: str
    histogram_x: str
    histogram_y: str
    marker: str
    disclaimer: str
    footer: str

    def lines(self) -> list[str]:
        """All text on the page, for tests and for search."""
        fixed = [
            self.title, self.subtitle, self.label, self.facts, self.gap_caption, f"{self.gap_value} {self.gap_unit}",
            self.gap_note, self.body_age, self.percentile, self.typical_error, self.drivers_title,
            self.drivers_subtitle, self.raises, self.lowers, self.drivers_axis, self.remainder, self.imputed_note,
            self.histogram_title, self.histogram_x, self.histogram_y, self.marker, self.disclaimer, self.footer,
        ]
        rows = [f"{row.name}: {row.value} ({row.shap_label})" for row in self.drivers]
        return [line for line in [*fixed, *rows] if line]


# ── text ──────────────────────────────────────────────────────────────────────

def clean_label(label: str, locale: Locale) -> str:
    """The user's label as one printable line of at most MAX_LABEL_CHARS."""
    printable = "".join(
        " " if character.isspace() else character
        for character in label
        if character.isspace() or not unicodedata.category(character).startswith("C")
    )
    collapsed = " ".join(printable.split())
    return collapsed[:MAX_LABEL_CHARS].strip() or STRINGS[locale]["default_label"]


def format_number(value: float, decimals: int, locale: Locale, *, signed: bool = False) -> str:
    """Fixed decimals with the locale's decimal separator. Zero carries no sign."""
    magnitude = f"{abs(value):.{decimals}f}"
    if float(magnitude) == 0:
        sign = ""
    elif value < 0:
        sign = "-"
    else:
        sign = "+" if signed else ""
    return sign + (magnitude.replace(".", ",") if locale == "bg" else magnitude)


def format_date(value: date, locale: Locale) -> str:
    text = f"{value.day} {MONTHS[locale][value.month - 1]} {value.year}"
    return f"{text} г." if locale == "bg" else text


def _input_decimals(value: float) -> int:
    if float(value).is_integer() or abs(value) >= 100:
        return 0
    return 1 if abs(value) >= 10 else 2


def format_input(contribution: Contribution, locale: Locale) -> str:
    """An input's value with its unit, as in '465 kcal', '14.5%' or 'grade 3'."""
    strings = STRINGS[locale]
    if contribution.feature == "sex_encoded":
        return strings["sex_M"] if contribution.value >= 0.5 else strings["sex_F"]
    number = format_number(contribution.value, _input_decimals(contribution.value), locale)
    unit = feature_info(contribution.feature).unit
    if unit == "grade":
        return strings["grade"].format(value=number)
    if not unit:
        return number
    shown = UNITS_BG.get(unit, unit) if locale == "bg" else unit
    return f"{number}{shown}" if unit in UNITS_WITHOUT_SPACE else f"{number} {shown}"


def _feature_label(name: str, locale: Locale) -> str:
    info = feature_info(name)
    return info.bg if locale == "bg" else info.en


def _driver_row(contribution: Contribution, locale: Locale) -> DriverRow:
    marker = "*" if contribution.imputed else ""
    return DriverRow(
        name=_feature_label(contribution.feature, locale),
        value=f"{format_input(contribution, locale)}{marker}",
        shap=contribution.shap,
        shap_label=format_number(contribution.shap, 2, locale, signed=True),
    )


def _facts(report: ReportInput) -> str:
    strings = STRINGS[report.locale]
    parts: list[str] = []
    if report.scanned_on is not None:
        parts.append(strings["scan_date"].format(date=format_date(report.scanned_on, report.locale)))
    if report.sex in ("F", "M"):
        parts.append(strings["sex"].format(sex=strings[f"sex_{report.sex}"]))
    if report.age is not None:
        decimals = 0 if float(report.age).is_integer() else 1
        parts.append(strings["age"].format(age=format_number(report.age, decimals, report.locale)))
    return "  ·  ".join(parts)


def _percentile_sentence(report: ReportInput) -> str | None:
    count = len(report.population_gaps)
    if report.percentile is None or count == 0:
        return None
    strings = STRINGS[report.locale]
    scans = strings["scans_one" if count == 1 else "scans_many"].format(k=count)
    share = int(min(100, max(0, round(report.percentile))))
    return strings["percentile"].format(n=share, scans=scans, population=strings[f"population_{report.population_kind}"])


def top_contributions(contributions: Sequence[Contribution], limit: int = TOP_CONTRIBUTIONS) -> list[Contribution]:
    """The `limit` largest contributions by magnitude, largest first."""
    return sorted(contributions, key=lambda contribution: abs(contribution.shap), reverse=True)[:limit]


def compose(report: ReportInput) -> ReportText:
    locale = report.locale
    strings = STRINGS[locale]
    shown = top_contributions(report.contributions)
    rest = len(report.contributions) - len(shown)
    rest_total = sum(item.shap for item in report.contributions) - sum(item.shap for item in shown)
    signed = {"signed": True}
    return ReportText(
        title=strings["title"],
        subtitle=strings["subtitle"],
        label=clean_label(report.label, locale),
        facts=_facts(report),
        gap_caption=strings["gap_caption"],
        gap_value=format_number(report.gap, 1, locale, **signed),
        gap_unit=strings["years"],
        gap_note=strings["gap_note"],
        body_age=(
            None if report.age is None
            else strings["body_age"].format(value=format_number(report.age + report.gap, 1, locale))
        ),
        percentile=_percentile_sentence(report),
        typical_error=strings["typical_error"].format(mae=format_number(report.typical_error, 1, locale)),
        drivers_title=strings["drivers_title"],
        drivers_subtitle=strings["drivers_subtitle"],
        raises=strings["raises"],
        lowers=strings["lowers"],
        drivers=tuple(_driver_row(item, locale) for item in shown),
        drivers_axis=strings["drivers_axis"],
        remainder=(
            None if rest <= 0
            else strings["remainder"].format(
                n=rest,
                value=format_number(rest_total, 2, locale, **signed),
                base=format_number(report.base_value, 2, locale, **signed),
            )
        ),
        imputed_note=strings["imputed_note"] if any(item.imputed for item in shown) else None,
        histogram_title=strings[f"histogram_{report.gap_source}_{report.population_kind}"],
        histogram_x=strings["histogram_x"],
        histogram_y=strings["histogram_y"],
        marker=strings["marker"].format(value=format_number(report.gap, 1, locale, **signed)),
        disclaimer=DISCLAIMER[locale],
        footer=strings["footer"].format(
            model=report.model_name, n=len(report.contributions), date=format_date(report.generated_on, locale)
        ),
    )


# ── layout ────────────────────────────────────────────────────────────────────

class _Page:
    """Text helpers bound to one figure. Every string is drawn with mathtext
    off, so '$', '^', '_' and braces in a label are printed, not parsed."""

    def __init__(self, figure: Figure) -> None:
        self.figure = figure
        self.renderer = FigureCanvasAgg(figure).get_renderer()

    def text(self, x: float, y: float, content: str, size: float, **style: Any) -> Text:
        style.setdefault("color", TEXT)
        style.setdefault("ha", "left")
        style.setdefault("va", "baseline")
        return self.figure.text(x, y, content, fontsize=size, parse_math=False, **style)

    def width(self, text: Text) -> float:
        """Rendered width as a fraction of the page width."""
        return text.get_window_extent(self.renderer).width / self.figure.bbox.width

    def height(self, text: Text) -> float:
        return text.get_window_extent(self.renderer).height / self.figure.bbox.height

    def fit(self, text: Text, max_width: float, min_size: float = 7.0) -> None:
        """Shrink, then truncate, a single line that is wider than `max_width`."""
        while self.width(text) > max_width and text.get_fontsize() > min_size:
            text.set_fontsize(text.get_fontsize() - 0.5)
        content = text.get_text()
        while self.width(text) > max_width and len(content) > 1:
            content = content[:-1]
            text.set_text(content.rstrip() + "...")

    def wrap(self, content: str, size: float, max_width: float) -> str:
        """Greedy word wrap measured with the real font."""
        probe = self.text(0, 0, "", size)
        lines: list[str] = []
        current = ""
        for word in content.split():
            candidate = f"{current} {word}".strip()
            probe.set_text(candidate)
            if current and self.width(probe) > max_width:
                lines.append(current)
                current = word
            else:
                current = candidate
        probe.remove()
        return "\n".join([*lines, current])

    def paragraph(self, x: float, top: float, content: str, size: float, max_width: float, **style: Any) -> float:
        """Draw wrapped text hanging from `top`; return the y of its lower edge."""
        text = self.text(x, top, self.wrap(content, size, max_width), size, va="top", linespacing=1.35, **style)
        return top - self.height(text)

    def rule(self, y: float) -> None:
        self.figure.add_artist(
            Line2D([LEFT, RIGHT], [y, y], transform=self.figure.transFigure, color=GRID, linewidth=1.2)
        )

    def swatch(self, x: float, y: float, color: str) -> None:
        side = 0.011
        height = side * A4_INCHES[0] / A4_INCHES[1]
        self.figure.add_artist(
            Rectangle((x, y), side, height, transform=self.figure.transFigure, facecolor=color, edgecolor="none")
        )


def _draw_header(page: _Page, text: ReportText) -> None:
    page.text(LEFT, 0.950, text.title, 17, color=INK, fontweight="bold")
    page.text(LEFT, 0.932, text.subtitle, 9.5)
    page.rule(0.920)
    page.fit(page.text(LEFT, 0.895, text.label, 13, fontweight="bold"), RIGHT - LEFT)
    if text.facts:
        page.text(LEFT, 0.876, text.facts, 9.5)


def _draw_estimate(page: _Page, text: ReportText) -> None:
    page.text(LEFT, 0.840, text.gap_caption, 9.5, fontweight="bold")
    number = page.text(LEFT, 0.787, text.gap_value, 40, color=INK, fontweight="bold")
    page.text(LEFT + page.width(number) + 0.012, 0.787, text.gap_unit, 13)
    page.text(LEFT, 0.767, text.gap_note, 8)

    column, width, y = 0.50, RIGHT - 0.50, 0.848
    for content, weight in ((text.body_age, "bold"), (text.percentile, "normal"), (text.typical_error, "normal")):
        if content:
            y = page.paragraph(column, y, content, 10, width, fontweight=weight) - 0.011


def _draw_legend(page: _Page, text: ReportText, y: float) -> None:
    """Colour key, right-aligned on the line of the section title."""
    x = RIGHT
    for content, color in ((text.lowers, LOWERS), (text.raises, RAISES)):
        entry = page.text(x, y, content, 8, ha="right")
        x -= page.width(entry) + 0.016
        page.swatch(x, y - 0.0005, color)
        x -= 0.022


# Narrowest half-width of the contribution axis. Tick labels have two decimals,
# so the axis never zooms in further than they can tell apart.
MIN_BAR_REACH = 0.05
# Axis half-width relative to the longest bar; the rest holds its value label.
BAR_LABEL_ROOM = 1.35


def _bar_limits(values: Sequence[float]) -> tuple[float, float]:
    """x limits with room for the value label at the end of the longest bars."""
    reach = max(max((abs(value) for value in values), default=0.0), MIN_BAR_REACH)
    low = -BAR_LABEL_ROOM * reach if any(value < 0 for value in values) else -0.10 * reach
    high = BAR_LABEL_ROOM * reach if any(value > 0 for value in values) else 0.10 * reach
    return low, high


def _draw_drivers(page: _Page, text: ReportText, locale: Locale) -> None:
    page.text(LEFT, 0.733, text.drivers_title, 12, color=INK, fontweight="bold")
    page.text(LEFT, 0.717, text.drivers_subtitle, 8.5)
    _draw_legend(page, text, 0.735)

    chart_left = 0.46
    axes = page.figure.add_axes((chart_left, 0.418, RIGHT - chart_left, 0.290))
    rows = text.drivers
    for position, row in enumerate(rows):
        y = len(rows) - 1 - position
        positive = row.shap > 0
        axes.barh(y, row.shap, height=0.30, color=RAISES if positive else LOWERS, zorder=3)
        axes.annotate(row.shap_label, (row.shap, y), xytext=(4 if positive else -4, 0),
                      textcoords="offset points", fontsize=8, color=TEXT, ha="left" if positive else "right",
                      va="center", parse_math=False)
    axes.set_ylim(-0.6, max(len(rows), 1) - 0.4)
    axes.set_xlim(*_bar_limits([row.shap for row in rows]))
    axes.axvline(0, color=TEXT, linewidth=0.8, zorder=4)
    axes.set_yticks([])
    axes.xaxis.set_major_formatter(FuncFormatter(lambda value, _: format_number(value, 2, locale, signed=True)))
    # Steps of 1, 2 or 5 only, so every tick is exact at two decimals.
    axes.xaxis.set_major_locator(MaxNLocator(nbins=5, steps=[1, 2, 5, 10]))
    axes.set_xlabel(text.drivers_axis, fontsize=8, color=TEXT)
    _style_axes(axes, grid_axis="x")
    _draw_driver_labels(page, axes, rows, chart_left - LEFT - 0.015)

    y = 0.378
    for note in (text.remainder, text.imputed_note):
        if note:
            y = page.paragraph(LEFT, y, note, 8, RIGHT - LEFT) - 0.005


def _draw_driver_labels(page: _Page, axes: Any, rows: Sequence[DriverRow], max_width: float) -> None:
    """Name and value of each input in the column left of the bars, level with
    its bar. Two lines, so a long Bulgarian name keeps its full size."""
    to_page = axes.transData + page.figure.transFigure.inverted()
    for position, row in enumerate(rows):
        _, y = to_page.transform((0.0, len(rows) - 1 - position))
        page.fit(page.text(LEFT, y + 0.0015, row.name, 8.5, va="bottom"), max_width)
        page.fit(page.text(LEFT, y - 0.0015, row.value, 7.5, va="top"), max_width)


def _draw_population(page: _Page, text: ReportText, report: ReportInput) -> None:
    gaps = np.asarray(report.population_gaps, dtype=float)
    gaps = gaps[np.isfinite(gaps)]
    if gaps.size == 0:
        return
    page.text(LEFT, 0.316, text.histogram_title, 12, color=INK, fontweight="bold")
    axes = page.figure.add_axes((LEFT + 0.045, 0.152, RIGHT - LEFT - 0.045, 0.130))
    counts, edges = np.histogram(gaps, bins=HISTOGRAM_BINS)
    axes.bar(edges[:-1], counts, width=np.diff(edges), align="edge", color=POPULATION, edgecolor="white",
             linewidth=0.6, zorder=3)
    low, high = min(edges[0], report.gap), max(edges[-1], report.gap)
    margin = 0.04 * ((high - low) or 1.0)
    axes.set_xlim(low - margin, high + margin)
    axes.set_ylim(0, max(counts.max(), 1) * 1.08)
    axes.axvline(report.gap, color=INK, linewidth=1.8, zorder=5)
    # Keep the marker's label inside the page whichever side the scan falls on.
    left_half = report.gap <= (low + high) / 2
    axes.annotate(text.marker, (report.gap, 1.0), xycoords=axes.get_xaxis_transform(),
                  xytext=(-2 if left_half else 2, 4), textcoords="offset points", fontsize=8.5, color=INK,
                  fontweight="bold", ha="left" if left_half else "right", va="bottom", parse_math=False)
    axes.xaxis.set_major_formatter(
        FuncFormatter(lambda value, _: format_number(value, 0, report.locale, signed=True))
    )
    # Whole years and whole scans: the tick labels carry no decimals.
    axes.xaxis.set_major_locator(MaxNLocator(nbins=9, integer=True))
    axes.yaxis.set_major_locator(MaxNLocator(nbins=4, integer=True))
    axes.set_xlabel(text.histogram_x, fontsize=8, color=TEXT)
    axes.set_ylabel(text.histogram_y, fontsize=8, color=TEXT)
    _style_axes(axes, grid_axis="y")


def _style_axes(axes: Any, grid_axis: Literal["x", "y"]) -> None:
    axes.set_facecolor("white")
    axes.grid(axis=grid_axis, color=GRID, linewidth=0.8, zorder=0)
    axes.set_axisbelow(True)
    axes.tick_params(colors=TEXT, labelsize=8, length=0)
    for side in ("top", "right", "left", "bottom"):
        axes.spines[side].set_visible(False)


def _draw_footer(page: _Page, text: ReportText) -> None:
    page.rule(0.098)
    page.paragraph(LEFT, 0.086, text.disclaimer, 8.5, RIGHT - LEFT)
    page.text(LEFT, 0.038, text.footer, 7.5)


def render_pdf(report: ReportInput) -> bytes:
    """The report as PDF bytes: one A4 portrait page."""
    text = compose(report)
    with matplotlib.rc_context(RC_PARAMS):
        figure = Figure(figsize=A4_INCHES, facecolor="white")
        try:
            page = _Page(figure)
            _draw_header(page, text)
            _draw_estimate(page, text)
            _draw_drivers(page, text, report.locale)
            _draw_population(page, text, report)
            _draw_footer(page, text)
            buffer = BytesIO()
            figure.savefig(buffer, format="pdf", metadata={"Title": text.title, "Creator": "Zdravoletie"})
            return buffer.getvalue()
        finally:
            # Nothing is registered with pyplot, but clearing drops the axes and
            # artists at once instead of waiting for the garbage collector.
            figure.clear()
