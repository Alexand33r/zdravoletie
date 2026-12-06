"""The one-page report: wording, labels, numbers, and that no label can break it."""

from __future__ import annotations

import re
import shutil
import subprocess
from dataclasses import replace
from datetime import date
from pathlib import Path

import numpy as np
import pytest

from core import paths, pdf_report, study
from core.catalog import CATALOG
from core.pdf_report import Contribution, ReportInput
from tests.conftest import scan_payload

# Written as code points so that this file itself carries neither character.
RIGHT_TO_LEFT_OVERRIDE = chr(0x202E)
EN_DASH, EM_DASH = chr(0x2013), chr(0x2014)
FORBIDDEN = ("biologically", "biological age", "биологично по", "биологична възраст")
RAW_NAMES = ("aerobicGoal", "fatTrunk", "r20LeftLeg", "weightControl", "inFat", "sex_encoded", "wc:")
HOSTILE_LABELS = [
    "$x^$",
    "$" + "{" * 38 + "x" + "}" * 38 + "$",
    "cost $5 and $6",
    r"a_b^c {x} \frac{1}{2} $\alpha",
    "$$",
    "\\",
    "W" * 80,
    "Иван Петров, преглед № 3",
    "line one\nline two\ttabbed\x00\x1b[31m",
    RIGHT_TO_LEFT_OVERRIDE + "right to left override",
]


def contributions(features: list[str]) -> list[Contribution]:
    """A deterministic value and SHAP value for every model feature."""
    generator = np.random.default_rng(7)
    values = generator.uniform(0.5, 400.0, size=len(features))
    shap_values = generator.normal(0.0, 0.15, size=len(features))
    return [
        Contribution(feature=name, value=float(value), shap=float(shap), imputed=False)
        for name, value, shap in zip(features, values, shap_values, strict=True)
    ]


@pytest.fixture(scope="module")
def report(assets) -> ReportInput:
    generator = np.random.default_rng(11)
    return ReportInput(
        label="Client 001",
        locale="en",
        sex="M",
        age=28.0,
        scanned_on=date(2025, 7, 7),
        gap=0.234,
        base_value=0.777,
        percentile=52.53,
        contributions=contributions(list(assets.features)),
        population_gaps=generator.normal(1.0, 2.5, size=158),
        population_kind="synthetic_demo",
        gap_source="estimated",
        typical_error=study.heldout_metrics()["MAE"].mean,
        model_name="RandomForestRegressor",
        generated_on=date(2026, 10, 3),
    )


def page_text(report: ReportInput) -> str:
    return "\n".join(pdf_report.compose(report).lines())


# ── wording ───────────────────────────────────────────────────────────────────

@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_disclaimer_is_printed_and_nothing_else_speaks_of_biological_age(report, locale) -> None:
    text = pdf_report.compose(replace(report, locale=locale))
    assert text.disclaimer == pdf_report.DISCLAIMER[locale]
    rest = "\n".join(line for line in text.lines() if line != text.disclaimer).lower()
    for phrase in FORBIDDEN:
        assert phrase not in rest
    assert "biologically" not in text.disclaimer.lower()


def test_disclaimer_wording_is_the_agreed_one() -> None:
    assert pdf_report.DISCLAIMER["en"] == (
        "This tool approximates Anovator's bodyAge score. It is not a clinical measure of biological age, "
        "and it is not medical advice."
    )
    assert pdf_report.DISCLAIMER["bg"] == (
        "Този инструмент дава приблизителна оценка на показателя bodyAge на Anovator. "
        "Това не е клинична мярка за биологична възраст и не е медицински съвет."
    )


def test_page_says_surrogate_estimate_and_typical_error(report) -> None:
    english = pdf_report.compose(report)
    assert english.subtitle == "A surrogate model's estimate of Anovator's bodyAge score"
    assert english.typical_error == "Typical error on clients the model has not seen: about 2.5 years."
    assert english.body_age == "Estimated bodyAge: 28.2 years"
    assert (english.gap_value, english.gap_unit) == ("+0.2", "years")
    bulgarian = pdf_report.compose(replace(report, locale="bg"))
    assert "заместващ модел" in bulgarian.subtitle
    assert bulgarian.typical_error.endswith("около 2,5 години.")
    assert (bulgarian.gap_value, bulgarian.gap_unit) == ("+0,2", "години")


def test_percentile_sentence_counts_the_served_population_and_names_the_demo(report) -> None:
    assert pdf_report.compose(report).percentile == (
        "Higher than 53% of the 158 scans in this synthetic demo population."
    )
    private = replace(report, population_kind="private", population_gaps=np.zeros(412), percentile=7.4)
    sentence = pdf_report.compose(private).percentile
    assert sentence == "Higher than 7% of the 412 scans in this population."
    bulgarian = pdf_report.compose(replace(report, locale="bg")).percentile
    assert bulgarian == "По-високо от 53% от 158-те сканирания в тази синтетична демо популация."
    single = pdf_report.compose(replace(report, population_gaps=np.zeros(1), percentile=0.0)).percentile
    assert single == "Higher than 0% of the 1 scan in this synthetic demo population."


@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_no_ordinal_suffixes_anywhere(report, locale) -> None:
    for percentile in (1.0, 2.0, 3.0, 11.0, 53.0, 99.4):
        text = page_text(replace(report, locale=locale, percentile=percentile))
        assert not re.search(r"\d(st|nd|rd|th)\b", text)
        assert f"{round(percentile)}%" in text


def test_histogram_title_says_whose_gaps_it_shows(report) -> None:
    assert pdf_report.compose(report).histogram_title == "Estimated age gaps in the synthetic demo population"
    reported = replace(report, population_kind="private", gap_source="reported")
    assert pdf_report.compose(reported).histogram_title == "Age gaps reported by Anovator in this population"


def test_no_dashes_or_untranslated_keys_in_any_string() -> None:
    assert set(pdf_report.STRINGS["en"]) == set(pdf_report.STRINGS["bg"])
    for locale in pdf_report.LOCALES:
        for value in [*pdf_report.STRINGS[locale].values(), pdf_report.DISCLAIMER[locale], *pdf_report.MONTHS[locale]]:
            assert EN_DASH not in value and EM_DASH not in value


# ── labels and numbers ────────────────────────────────────────────────────────

@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_every_feature_is_printed_under_its_catalog_label(assets, report, locale) -> None:
    for name in assets.features:
        only = [Contribution(feature=name, value=3.0, shap=1.0)]
        row = pdf_report.compose(replace(report, locale=locale, contributions=only)).drivers[0]
        info = CATALOG[name]
        assert row.name == (info.bg if locale == "bg" else info.en)
        assert row.name != name


def test_rows_never_show_raw_column_names(report) -> None:
    text = page_text(report)
    for raw in RAW_NAMES:
        assert raw not in text


def test_top_ten_contributions_are_listed_largest_first(report) -> None:
    text = pdf_report.compose(report)
    assert len(text.drivers) == pdf_report.TOP_CONTRIBUTIONS
    magnitudes = [abs(row.shap) for row in text.drivers]
    assert magnitudes == sorted(magnitudes, reverse=True)
    assert text.remainder is not None and text.remainder.startswith("The other 78 inputs together: ")


@pytest.mark.parametrize(
    ("feature", "value", "english", "bulgarian"),
    [
        ("aerobicGoal", 464.55, "465 kcal", "465 ккал"),
        ("fat", 14.5, "14.5%", "14,5%"),
        ("wc", 0.8605, "0.86", "0,86"),
        ("postureRisk", 3.0, "grade 3", "степен 3"),
        ("bmi", 25.6, "25.6 kg/m²", "25,6 кг/м²"),
        ("front_left_leg_angle", 178.12, "178°", "178°"),
        ("sex_encoded", 1.0, "male", "мъж"),
        ("sex_encoded", 0.0, "female", "жена"),
    ],
)
def test_input_values_carry_their_unit(feature, value, english, bulgarian) -> None:
    contribution = Contribution(feature=feature, value=value, shap=0.1)
    assert pdf_report.format_input(contribution, "en") == english
    assert pdf_report.format_input(contribution, "bg") == bulgarian


def test_imputed_inputs_are_marked_and_explained(report) -> None:
    assert pdf_report.compose(report).imputed_note is None
    marked = [replace(item, imputed=True, shap=9.0) if item.feature == "agility" else item for item in report.contributions]
    text = pdf_report.compose(replace(report, contributions=marked))
    assert text.drivers[0].value.endswith("*")
    assert text.imputed_note is not None and text.imputed_note.startswith("* Not measured in this scan.")


@pytest.mark.parametrize(
    ("value", "signed", "english", "bulgarian"),
    [(0.234, True, "+0.23", "+0,23"), (-1.756, True, "-1.76", "-1,76"), (0.001, True, "0.00", "0,00"),
     (-0.004, True, "0.00", "0,00"), (2.5104, False, "2.51", "2,51")],
)
def test_numbers_use_the_locale_separator_and_zero_has_no_sign(value, signed, english, bulgarian) -> None:
    assert pdf_report.format_number(value, 2, "en", signed=signed) == english
    assert pdf_report.format_number(value, 2, "bg", signed=signed) == bulgarian


def test_facts_line_prints_what_is_known(report) -> None:
    assert pdf_report.compose(report).facts == "Scan date: 7 July 2025  ·  Sex: male  ·  Age: 28"
    assert pdf_report.compose(replace(report, locale="bg")).facts == (
        "Дата на сканиране: 7 юли 2025 г.  ·  Пол: мъж  ·  Възраст: 28 г."
    )
    unknown = pdf_report.compose(replace(report, scanned_on=None, sex=None, age=None))
    assert unknown.facts == "" and unknown.body_age is None


@pytest.mark.parametrize(
    ("label", "expected"),
    [
        ("  Client   001 \n", "Client 001"),
        ("a\x00b\x1b[31mc", "ab[31mc"),
        (RIGHT_TO_LEFT_OVERRIDE + "abc", "abc"),
        ("x" * 200, "x" * pdf_report.MAX_LABEL_CHARS),
        (" \n\t ", "Scan"),
    ],
)
def test_label_is_reduced_to_one_printable_bounded_line(label, expected) -> None:
    assert pdf_report.clean_label(label, "en") == expected


# ── rendering ─────────────────────────────────────────────────────────────────

def assert_one_a4_page(pdf: bytes) -> None:
    assert pdf.startswith(b"%PDF-")
    assert re.findall(rb"/Count (\d+)", pdf) == [b"1"]
    assert re.findall(rb"/MediaBox \[ 0 0 ([\d.]+) ([\d.]+) \]", pdf) == [(b"595.44", b"841.68")]


@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_renders_one_a4_portrait_page(report, locale) -> None:
    assert_one_a4_page(pdf_report.render_pdf(replace(report, locale=locale)))


@pytest.mark.parametrize("label", HOSTILE_LABELS)
def test_no_label_can_break_the_page(report, label) -> None:
    assert_one_a4_page(pdf_report.render_pdf(replace(report, label=label, locale="bg")))


def test_renders_at_the_edges_of_the_data(report) -> None:
    one_sided = [replace(item, shap=abs(item.shap)) for item in report.contributions]
    cases = [
        replace(report, population_gaps=np.array([]), percentile=None),
        replace(report, population_gaps=np.array([1.5]), percentile=0.0),
        replace(report, gap=40.0, percentile=100.0),
        replace(report, gap=-25.0, percentile=0.0, age=None, sex=None, scanned_on=None),
        replace(report, contributions=one_sided),
        replace(report, contributions=report.contributions[:3]),
        replace(report, contributions=[replace(item, shap=0.0) for item in report.contributions]),
    ]
    for case in cases:
        assert_one_a4_page(pdf_report.render_pdf(case))


def test_figure_is_released_when_rendering_fails(report, monkeypatch) -> None:
    cleared: list[bool] = []

    class FailingFigure(pdf_report.Figure):
        failed = False

        def savefig(self, *args, **kwargs):
            self.failed = True
            raise OSError("disk full")

        def clear(self, *args, **kwargs):
            # The constructor clears too; only the call after the failure counts.
            if self.failed:
                cleared.append(True)
            super().clear(*args, **kwargs)

    monkeypatch.setattr(pdf_report, "Figure", FailingFigure)
    with pytest.raises(OSError, match="disk full"):
        pdf_report.render_pdf(report)
    assert cleared == [True]


def test_rendering_registers_nothing_with_pyplot(report) -> None:
    import matplotlib.pyplot as plt

    before = plt.get_fignums()
    pdf_report.render_pdf(report)
    assert plt.get_fignums() == before


@pytest.mark.skipif(shutil.which("pdftotext") is None, reason="pdftotext is not installed")
@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_printed_page_carries_the_composed_text(report, locale, tmp_path: Path) -> None:
    target = tmp_path / "report.pdf"
    target.write_bytes(pdf_report.render_pdf(replace(report, locale=locale, label="Label $x^$ {y}")))
    printed = subprocess.run(["pdftotext", "-layout", str(target), "-"], capture_output=True, check=True).stdout
    page = " ".join(printed.decode("utf-8").split())
    text = pdf_report.compose(replace(report, locale=locale))
    assert "Label $x^$ {y}" in page
    assert " ".join(text.disclaimer.split()) in page
    assert text.title in page and text.histogram_title in page
    assert "biologically" not in page.lower()


# ── through the API ───────────────────────────────────────────────────────────

@pytest.fixture(scope="module")
def first_scan(client) -> dict:
    summary = client.get("/clients").json()[0]
    return client.get(f"/clients/{summary['client_id']}").json()["scans"][0]


@pytest.mark.parametrize("locale", pdf_report.LOCALES)
def test_export_pdf_in_both_languages(client, first_scan, locale) -> None:
    body = {**scan_payload(first_scan), "label": "Client 001", "locale": locale, "scanned_on": first_scan["scanned_on"]}
    response = client.post("/export-pdf", json=body)
    assert response.status_code == 200, response.text
    assert_one_a4_page(response.content)


def test_export_pdf_defaults_to_english_and_rejects_unknown_locales(client, first_scan) -> None:
    assert client.post("/export-pdf", json=scan_payload(first_scan)).status_code == 200
    assert client.post("/export-pdf", json={**scan_payload(first_scan), "locale": "de"}).status_code == 422
    too_long = {**scan_payload(first_scan), "label": "x" * (pdf_report.MAX_LABEL_CHARS + 1)}
    assert client.post("/export-pdf", json=too_long).status_code == 422


@pytest.mark.parametrize("label", ["$x^$", "$" + "{" * 38 + "x" + "}" * 38 + "$", "a_b^c {d}"])
def test_export_pdf_survives_mathtext_in_the_label(client, first_scan, label) -> None:
    response = client.post("/export-pdf", json={**scan_payload(first_scan), "label": label})
    assert response.status_code == 200, response.text
    assert_one_a4_page(response.content)


def test_api_report_describes_the_served_population(client, first_scan) -> None:
    engine = client.app.state.engine
    assert engine.reference_source == "estimated" and engine.dataset_kind == "synthetic_demo"
    assert len(engine.reference_gaps) == len(engine.scans) == 158


def test_api_no_longer_renders_with_the_legacy_report() -> None:
    source = (paths.REPO_ROOT / "api" / "engine.py").read_text(encoding="utf-8")
    assert "core.report" not in source and "generate_pdf_report" not in source
