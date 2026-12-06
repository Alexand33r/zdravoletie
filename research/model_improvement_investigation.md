Track 1: Post-Graduation Model Improvement Investigation
Date: July 2026 Author: Alexander Tanev Status: Complete — no production changes made Context: Following graduation and defence, this investigation tested whether the production HistGradientBoosting model could be meaningfully improved without new data, directly addressing methodological gaps flagged during thesis review (multicollinearity, absence of formal hyperparameter tuning).


Summary
Five independent lines of investigation were carried out: baseline verification, sentinel value encoding correction, multicollinearity diagnosis (VIF), regularisation-based feature selection (LASSO), and nested hyperparameter tuning. All five converge on the same conclusion:

The 53-individual, single-centre dataset is the binding constraint on model performance. Neither feature engineering nor hyperparameter tuning produces a statistically or practically meaningful improvement over the original thesis pipeline.

No changes were made to the production model or the deployed Streamlit application as a result of this investigation. This document records what was tried, what was found, and why the production model was left unchanged.


1. Baseline Verification
Before making any changes, the original Experiment 1 protocol (30× GroupShuffleSplit, seed=42, five models) was re-run in a freshly configured environment to confirm reproducibility.

Result: Four of five models (HistGradientBoosting, RandomForest, Ridge, SVR) reproduced thesis-reported results exactly or within floating-point noise. GradientBoosting diverged on 8 of 30 folds (max difference 0.019 years MAE), confirmed not to be an environment or library version mismatch (scikit-learn 1.8.0 verified identical in both cases). This is documented as a known, accepted discrepancy that does not affect any headline conclusion — HistGradientBoosting remains the best-performing model regardless.

Model
MAE mean
95% CI
HistGradientBoosting
2.4266
[2.0923, 2.7610]
Ridge
2.4767
[2.0851, 2.8684]
RandomForest
2.5104
[2.1826, 2.8382]
GradientBoosting
2.5109
[2.1854, 2.8365]
SVR
2.6210
[2.3045, 2.9375]

Saved to results/baseline_results_v1.json and results/baseline_folds_v1.json (raw per-fold values for future paired comparisons).


2. Sentinel Value Encoding Fix
Issue: sportSafeRisk and sportLevel use -1 as a missing-data marker but were passed to models as literal numeric values — a documented thesis limitation.

Fix implemented: -1 replaced with NaN, median-imputed per fold; two new binary indicator features added (sportSafeRisk_missing, sportLevel_missing) to preserve any signal carried by missingness itself.

Deployment decision: The fix is implemented and tested in app_utils.py, gated behind USE_SENTINEL_FIX = False. It is not active in production, because activating it without retraining the deployed model would create a train/inference mismatch — the current model was calibrated on data where -1 sometimes appears as a raw input. The fix will be activated only alongside a full model retrain, should one occur in future (e.g. following a dataset expansion).

Verified byte-identical live app behaviour with the flag off, confirming zero risk to current production use.


3. Multicollinearity Diagnosis (VIF)
Formal Variance Inflation Factor analysis was run on the G1 anthropometric/metabolic feature group (63 features) to quantify the multicollinearity the thesis feedback identified qualitatively.

Result: severe, pervasive collinearity.

Threshold
Original G1 (63 features)
VIF > 10
52 features (82.5%)
VIF > 5
56 features (88.9%)
VIF ≤ 5
7 features (11.1%)

Notable finding beyond the original scope: four features — aerobicGoal, anaGoal, enduGoal, sportGoal — showed infinite VIF (exact linear determinism against the other 62 features). Investigation confirmed these are Anovator's own computed recommendations, not independently measured raw biometric inputs. Their inclusion is not only a severe collinearity source but philosophically inconsistent with the thesis's reverse-engineering premise (reproducing Anovator's output from raw inputs, not from Anovator's own partially-processed outputs fed back in).

Action taken: these four features were removed from the experimental G1 feature list (config.py, experimental scope only — production model_features.json untouched). Re-running VIF on the reduced 59-feature set confirmed their removal eliminated the infinite-VIF cases but did not resolve the underlying structural collinearity (82.5% → 81.4% still exceeding VIF > 10). The dominant remaining collinearity is structural: dozens of body-size measurements (segmental fat/muscle values, weight, BMI, waist, hips) mechanically co-vary because they measure overlapping aspects of the same individuals' body composition.

Saved to results/vif_analysis_g1.json and results/vif_analysis_g1_v2.json.


4. LASSO Regularisation
LASSO (L1-regularised regression with cross-validated alpha selection) was applied to the reduced 59-feature G1 set, using the same 30-fold protocol, to test whether formal regularisation-based feature selection could resolve the multicollinearity while maintaining or improving accuracy.

Result: confirms the diagnosis, at a real accuracy cost.

	•	LASSO aggressively reduced the feature set to a mean of ~7 features per fold (median 6, range 5–31)
	•	Features dropped in 100% of folds matched exactly the highest-VIF offenders (waist, weight, muscleTrunk, etc.) — direct validation of the VIF analysis
	•	Aggregate MAE: 2.6337 [2.2523, 3.0151] — worse than baseline Ridge on the full 88-feature set (2.4767)

Sentinel-fixed rerun: repeating the LASSO analysis with the sentinel value fix applied revealed that sportLevel's apparent 100% retention rate in the original run was an artifact of the -1 encoding creating a spurious binary-like split, not genuine signal. Once corrected, sportLevel's raw value dropped to 6.7% retention, while the new sportLevel_missing indicator took over at 100% retention — confirming that whether the measurement was taken carries real signal, while the raw value (when present) largely does not, for this feature.

The sentinel-fixed LASSO result (MAE 2.6646 [2.2944, 3.0347]) was statistically indistinguishable from the unfixed version and remained worse than baseline Ridge.

Conclusion: LASSO/VIF-based feature selection is valuable for feature-space hygiene and directly answers the methodological question from the review, but does not translate into an accuracy improvement over the existing Ridge/HistGradientBoosting approach on this dataset.

Saved to results/lasso_g1_analysis.json and results/lasso_g1_sentinel_fixed.json.


5. Nested Hyperparameter Tuning (HistGradientBoosting)
The production model's hyperparameters were tuned using properly nested cross-validation (5-fold inner search within each of the 30 outer GroupShuffleSplit folds, full grid search over max_iter, max_depth, learning_rate, l2_regularization, and min_samples_leaf) to avoid overfitting the small dataset while testing whether the original untuned defaults could be improved.

Result: no stable optimal configuration exists; tuning provides no improvement.

Hyperparameter
Most frequent value
% of folds selecting it
max_iter
300
50.0%
max_depth
3
63.3%
learning_rate
0.2
36.7%
l2_regularization
1.0
36.7%
min_samples_leaf
5
53.3%

No hyperparameter converged on a dominant value across folds (the strongest was 63.3%) — a signature of a search fitting per-fold noise rather than discovering stable structure.

	•	Aggregate tuned MAE: 2.4723 [2.1296, 2.8149] — statistically indistinguishable from the untuned baseline (2.4266 [2.0923, 2.7610])
	•	Paired Wilcoxon signed-rank test vs. baseline: statistic = 172.0, p = 0.2206 (not significant)

Per-fold error remained erratic regardless of hyperparameters (some folds under 1.5 years MAE, others above 4–5 years), consistent with the thesis's already-documented "Unknown" client group distribution shift — a data structure issue no amount of tuning can address.

Saved to results/histgb_tuning_nested_cv.json.


Overall Conclusion
Two independent, methodologically rigorous investigations — feature-space multicollinearity correction and model hyperparameter tuning — arrive at the same answer through entirely different routes:

Dataset size (53 unique individuals) is the fundamental bottleneck on model performance, not feature engineering choices or model configuration.

This directly corroborates the thesis's own primary recommendation: multi-centre data expansion is the single highest-leverage next step for improving this tool's predictive accuracy. No amount of further feature selection or hyperparameter search is expected to produce a materially different result without more data.
What changed as a result of this investigation
	•	Sentinel value fix implemented and tested, but gated inactive pending a future retrain
	•	Four Anovator-derived "Goal" features identified and removed from the experimental feature set (not production)
	•	Comprehensive VIF, LASSO, and nested-tuning diagnostics documented for future reference
What did NOT change
	•	The deployed production model (models/anovator_age_gap_model.joblib) — untouched
	•	The live Streamlit application's inference behaviour — verified byte-identical throughout
	•	models/model_features.json — untouched
Recommendation for future work
If and when additional real scan data becomes available from Zdravoletie or other clinics, this entire investigation (sentinel fix activation, VIF/LASSO feature selection, hyperparameter tuning) should be re-run on the expanded dataset, since the negative results here are a direct function of sample size and may not hold at a larger scale.

