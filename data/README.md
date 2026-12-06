# Data

| File | What it is |
|---|---|
| `demo_population.csv` | 158 synthetic scans across 53 synthetic clients. This is what the app serves. No row describes a real person. |
| `Anovator_Synthetic_Population_1000.csv` | The Gaussian-mixture synthetic population from Experiment 2. Source rows for the demo set. |
| `Column_Units_Review_Bulgarian.xlsx`, `Prehled_Koloni_i_Edinici.xlsx` | Column names, Bulgarian translations and units. |
| `private/` | Not tracked. The centre's scan exports live here on machines that are allowed to hold them. |

The centre records the model was trained on are not distributed. They contain
contact details and health measurements. What the repository does ship is
the model fitted on them and aggregates derived from them. These are the files
in `models/`:

- `anovator_age_gap_model.joblib`: the served random forest.
- `anovator_biological_scaler.joblib`: the scaler fitted with it.
- `model_features.json`: the names of the 88 model inputs, in order.
- `prediction_intervals.json`: how the ranges are calibrated, their widths and
  their measured coverage.
- `training_medians.json`: per-feature medians used for imputation at inference.
- `global_shap_importance.json`: mean absolute SHAP value per feature.
- `feature_statistics.json`: per-feature quantiles, used for input ranges, and
  for inputs with few distinct values the share of each level (levels carried by
  at least 3 scans), used to build the demo set.

The served random forest grows leaves down to a single scan
(`min_samples_leaf=1`, see `forest` in `models/prediction_intervals.json`), so a
leaf can carry one real person's age gap. The model file is not an aggregate in
the sense the JSON files are.

To run the experiments or the full parity test you need the original exports in
`data/private/`. To point the app at them instead of the demo set:

    CLIENT_ID_SALT=<secret> ZDRAVOLETIE_POPULATION_CSV=data/private/Anovator_Biological_Master.csv uvicorn api.main:app

The age gap stored for each demo scan is the surrogate model's own estimate for
that synthetic scan, since no Anovator bodyAge exists for a synthetic person.
