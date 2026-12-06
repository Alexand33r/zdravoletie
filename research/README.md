# Research

The study behind the application: a BSc graduation project in Applied
Mathematics at Fontys University of Applied Sciences, carried out with the
Zdravoletie centre in Burgas.

| Path | What it is |
|---|---|
| `Experiment_1.py` | Five regressors compared over 30 grouped splits, with paired Wilcoxon tests |
| `Experiment_2.py` | Training on real scans, real plus synthetic, and synthetic only |
| `Experiment_3.py` | Four cumulative feature groups |
| `config.py` | Seed, paths, split protocol and hyperparameters shared by the three scripts |
| `notebooks/` | The data preparation pipeline as it was run: cleaning, feature engineering, model fitting, synthetic generation |
| `shapiro_test.py` | Normality check on the per-split errors, behind the choice of Wilcoxon tests |
| `thesis/` | Only a README: the thesis and its supporting documents are available on request |
| `model_improvement_investigation.md` | Follow-up from summer 2026: collinearity, LASSO selection, nested tuning |
| `future_work.md` | Ideas that were left out of scope |

## Running the experiments

The scripts need the centre's scan exports in `data/private/`, which are not
distributed. With those in place, from any directory:

```bash
pip install -r research/requirements.txt
python research/Experiment_1.py
python research/Experiment_2.py
python research/Experiment_3.py
```

They write to `results/`, which the application reads, so a rerun overwrites
what the Method page shows. `Experiment_1.py --out DIR` writes elsewhere.

On Linux with the pinned versions in `requirements.txt`, Experiment 1
reproduces the committed files: the summary, baseline and significance files
byte for byte, the scores to floating-point noise.

On macOS (Apple Silicon, November 2026) it does not reproduce exactly, which we
put down to platform numerics. Random forest, ridge, SVR and histogram gradient
boosting match. Gradient boosting differs on 8 of the 30 splits: its mean MAE
by 0.0014 years (2.5109 against 2.5123), and a single split by at most 0.019
years of MAE, 0.024 of RMSE and 0.030 of R2. The order of the five models and
the significance flags are the same, so the conclusions are unaffected.

The larger difference seen in an October 2026 rerun also included the sentinel
fix (-1 in `sportSafeRisk` and `sportLevel` treated as missing). It is now off
by default; `--sentinel-fix` turns it on and requires `--out`.

## About the notebooks

The notebooks are a record of how the data and the model were produced. They
are not maintained as a runnable pipeline:

- They read the exports from `data/`, where the files lived before the records
  were taken out of the repository.
- The data collection script is not published.
- `Health_Pipeline.ipynb` refits the model and overwrites `models/`. The
  application and its parity tests depend on the committed artifacts, so do not
  run it unless you intend to replace the model.
- `WI_IS.ipynb` wrote the original Streamlit application, which the web
  application in `web/` and `api/` has replaced.

## Corrections to the thesis

- The scripts apply the Bonferroni correction twice. The application applies
  it once and reports both flags. See `core/study.py`.
- The scripts compute naive t intervals and Wilcoxon tests that treat the 30
  overlapping splits as independent. The application serves the corrected
  resampled t of Nadeau and Bengio (2003) from `core/study.py`; the scripts'
  outputs stay as the thesis wrote them.
- The thesis dates the scans to 2022 to 2024. The exports run from May 2024 to
  January 2026.
