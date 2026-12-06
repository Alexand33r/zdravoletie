# Zdravoletie

[![CI](https://github.com/Alexand33r/zdravoletie/actions/workflows/ci.yml/badge.svg)](https://github.com/Alexand33r/zdravoletie/actions/workflows/ci.yml)

Explains a body scanner's proprietary age score, input by input, with an honest error range.

Anovator body scanners print a number called `bodyAge`. The formula is not
published. This project fits a surrogate model to 158 scans from the
Zdravoletie centre in Burgas and measures how well the score can be
approximated from the scanner's own measurements.

The application explains each estimate input by input. It reverse-engineers a
proprietary score. It is not a validated measure of biological age and it is
not medical advice.

Live demo: <https://zdravoletie-app.vercel.app>

![Landing page](docs/screenshots/landing.webp)

## Key result

- Grouped-CV MAE 2.51 y against 2.74 y for the average-for-everyone baseline, lower on 25 of 30 splits.
- No established advantage over that baseline: R2 0.22, 95% CI -0.16 to 0.59.
- 90% interval half-width 4.76 y.

Stack: FastAPI, scikit-learn random forest with SHAP, Next.js, Fly.io and Vercel.

## Limits and corrections

### What the numbers say

| | |
|---|---|
| Target | `age_gap = bodyAge - chronological age`, in years |
| Data | 158 scans, 88 model inputs, 53 client groups |
| Served model | Random forest, 100 trees |
| Typical error on unseen clients | MAE 2.51 years, 95% CI 1.43 to 3.59, over 30 grouped splits |
| The average for everyone (training data) | MAE 2.74 years on the same splits; the model is lower on 25 of 30 |
| R2 against that average | 0.22, 95% CI -0.16 to 0.59: an advantage is not established |
| 90% range | half-width 4.76 years; on unseen clients 89.9% of scans inside (95% CI 84.6 to 94.2), 85.1% for clients with a client code (74.1 to 94.7); mean width 9.2 years against 11.1 for the same range around the average for everyone |
| Best model in the study | Histogram gradient boosting, MAE 2.43. Not significantly better (corrected paired t-test, adjusted p = 1.0; thesis Wilcoxon, adjusted p = 0.58) |

On unseen clients the model's typical error is lower than that of the
average for everyone, the training data's mean age gap, on most splits, but
it explains little of the variation (R2 about 0.2 against that average). The
three splits whose unseen clients are all scans without a client code are the
hardest, and on those the average for everyone does better. Against each test
set's own average, which is worked out from the answers and so cannot be known
in advance, R2 is -0.47 and negative for all five models
(`results/experiment_1_baseline.csv` has the baseline per split). The
application therefore presents every estimate with its range and treats the
SHAP attributions as a description of how the score behaves, not as a precise
individual result.

The error figures group the 103 scans without a client code as one block, so
they are always set aside together. The ranges treat each of those scans as
its own group.

The study behind these figures is three experiments, each with 30 repeated
grouped splits, 95% confidence intervals and Bonferroni-corrected Wilcoxon
tests: a five-model comparison, a synthetic-data ablation and a feature-group
ablation. Code in `research/Experiment_1.py` to `Experiment_3.py`, results in
`results/`. The thesis is not published; it is available on request.

One caveat the application states more strongly than the thesis does: in the
synthetic-data experiment the generator and the model that labels its rows
were fitted on all 158 scans, including the clients later set aside for
testing. The reported gain from synthetic rows is therefore an upper bound.

A second one: the 30 splits are repeated random splits of the same scans, so
their training parts overlap and their scores are not independent. The thesis'
intervals and Wilcoxon tests assumed they were, and its scripts also applied
the Bonferroni correction twice. The application uses the corrected resampled
t of Nadeau and Bengio (2003) for the intervals and for paired tests, with one
Bonferroni correction (`core/study.py`). The intervals are then about three
times as wide, and no comparison in any of the three experiments is significant: the
five models cannot be told apart, and the gain from synthetic rows does not
hold up. The thesis' Wilcoxon results are served alongside for reference.

## What is in the application

- **Report.** One client's scan: the estimated gap on a dial with its 90%
  range, calibrated on unseen clients (withheld for scans far outside the
  study's range, where the typical error is drawn as a band instead), a SHAP
  waterfall, a body map linked to the waterfall, scan history, all 88 inputs as
  a table, PDF export.
- **Scenario panel.** Move weight, body fat, muscle or waist (or any other
  input) and the estimate, waterfall and body map follow. Derived inputs such
  as BMI and waist-to-hip ratio are recomputed; targets whose formulas are not
  public stay fixed, and the panel says so.
- **New scan.** A guided form with ranges taken from the training data, or a
  CSV parsed in the browser. Only the model inputs of the chosen row are sent.
- **Population.** Scatter with rectangle and lasso selection, zoom, colouring
  by any input, and a histogram linked to the selection.
- **Method.** The three experiments with their uncertainty.
- **About.** How an estimate is made, and where it stops being reliable.
- **Staff.** Behind a password: open one real scan from its Anovator report
  link. Only the model inputs are kept, and nothing is stored.

English and Bulgarian throughout.

| | |
|---|---|
| ![Individual report](docs/screenshots/report.webp) | ![Population view](docs/screenshots/population.webp) |
| ![Method page](docs/screenshots/method.webp) | |

## Layout

```
api/       FastAPI service over core/. OpenAPI document in api/openapi.json.
core/      Feature preparation, inference, SHAP, PDF. No web framework imports.
web/       Next.js frontend. API types are generated from the OpenAPI document.
tests/     Parity, API, privacy and artifact tests.
scripts/   Regenerates the demo population, model aggregates and OpenAPI document.
models/    The fitted model, scaler, feature list and training aggregates.
data/      The synthetic demo population. Real records are not in the repository.
results/   Outputs of the three experiments. The Method page reads them.
research/  The experiments and the notebooks.
docs/      Deploy notes, copy glossary and screenshots.
```

`core/` was taken from the original Streamlit application without changing
behaviour. A frozen copy of that code lives in `tests/legacy_reference.py`,
and the parity tests hold `core/` and the API to it on every scan: predictions
within 1e-9, SHAP values within 1e-6.

## Run it

Python 3.11 and Node 22.

```bash
python -m venv .venv && source .venv/bin/activate
pip install -r requirements-dev.txt
uvicorn api.main:app --port 8000
```

```bash
cd web
npm ci
npm run dev        # http://localhost:3000
```

The API can also run from its image:

```bash
docker build -f api/Dockerfile -t zdravoletie-api .
docker run -p 8000:8000 zdravoletie-api
```

The API is configured through environment variables: the pseudonym salt,
rate limits, the inference queue and CORS. `docs/DEPLOY.md` lists them. None is
needed to run the demo locally.

## Test it

```bash
pytest                      # API, parity, privacy, data artifacts
ruff check .

cd web
npm run lint && npm run typecheck && npm test
npm run build && npm run test:e2e     # Playwright, starts the API itself
```

`pytest` runs everything. `pytest -m "not slow"` leaves out the tests marked
`slow`, which take over 30 seconds each, for a quicker loop while working.

The end-to-end suite runs every page on a desktop and a phone viewport,
applies the WCAG 2.2 AA rule set and fails on any console error.

Tests marked `private_data` need the centre exports and are skipped without
them.

## Data

The centre records are not in this repository. They contain contact details
next to health measurements. The application serves `data/demo_population.csv`:
158 synthetic scans across 53 synthetic clients, generated by
`scripts/build_demo_population.py`. No row describes a real person.

The model was trained on the real records. What ships from them is the fitted
model and the aggregate files in `models/`. The served forest grows leaves down
to a single scan, so a leaf can carry one real person's age gap; see
`data/README.md`.

The API never returns names, contact details or image links. Client ids are
salted pseudonyms generated on the server.

## Deploy

The API runs on Fly.io from `api/Dockerfile` (`fly.toml` at the root). The
frontend runs on Vercel with `web/` as the project root and two variables:
`API_URL` (the Fly address, read at build time and on the server) and
`NEXT_PUBLIC_SITE_URL`. Deploy the API first: the site prerenders its data
pages against it. `docs/DEPLOY.md` has the steps and every variable.

## Licence

The code is under the MIT licence (`LICENSE`). `NOTICE` lists what it does not
cover, including the model, the data files and the results.

## Credits

Built by Alexander Tanev. Started as a BSc graduation project in Applied
Mathematics (Fontys University of Applied Sciences) with the Zdravoletie
centre. Scan measurements are produced by Anovator devices; this project is
not affiliated with Anovator.
