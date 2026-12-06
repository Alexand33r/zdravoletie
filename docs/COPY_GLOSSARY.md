# Copy glossary

One term per concept, in each language. Use these words in every string in
`web/src/messages/en.json` and `bg.json`, in page titles and in meta
descriptions. When a new concept needs a word, add it here first.

## Rules

- Short and plain. No marketing tone, no superlatives, no calls to action
  beyond the control's own job ("Open a report").
- Titles state or name something. No question hooks ("What if…?", "Which…?").
- Every limit stays visible: the typical error on unseen clients (MAE 2.51
  years), little of the variation explained (R² about 0.2 against the average
  for everyone), synthetic demo data, not a clinical measure, a
  reverse-engineering study of a third-party score.
- The typical error is not a bound. Never "within 2.5 years"; give the range
  as "9 in 10 within about 4.8 years either side of the estimate".
- No "±" in running copy. A typical error that stands alone as a figure is just
  the figure; a band drawn that wide around an estimate is named in its legend
  as "typical error of {error} years either side".
- No figure in the copy that is not already in the data or in a current string.
- EN: "centre", never "clinic". "unseen", never "held-out". "approximates",
  never "reproduces". Never "constant guess": say "the average for everyone".
- BG: address the reader with "вие" on every control (Отворете, Изберете,
  Влезте, Затворете). Names of the pages are fixed: Доклад, Популация, Метод,
  За проекта, Ново сканиране.
- BG: "невиждан" is avoided. It reads as "unprecedented", not as "the model has
  not seen it". Say "нови клиенти" in short labels and hints, and "клиенти, които
  моделът не е виждал" in full sentences.

## Terms

| Concept | EN | BG | Not |
|---|---|---|---|
| The page about one client | report | доклад | profile, card |
| The place the scans come from | centre | център | clinic (клиника) |
| A person in the data | client | клиент | patient, subject |
| One measurement session | scan | сканиране | measurement (for the session) |
| A client the model was not trained on | unseen client | нови клиенти in short labels and hints; клиенти, които моделът не е виждал in full sentences | held-out, new client, test client; невиждан клиент |
| Sets of clients kept apart for testing | set aside for testing | оставени за проверка | held out, held-out |
| One round of training with its own part set aside for testing | split | разделяне | fold, partition |
| Size of the usual miss | typical error | типична грешка | accuracy, precision |
| One quantity the model reads | input | вход | feature, field, variable, parameter |
| Mean absolute contribution of an input over the study scans | importance, mean contribution (in years) | важност, среден принос (в години) | weight, power, impact |
| The technical name of the mean contribution, used once in the helix caption | mean absolute SHAP value | средна абсолютна SHAP стойност | SHAP importance, feature importance |
| An input that moves the estimate a lot | what moves the estimate (the largest contributions) | какво влияе на оценката | driver, factor |
| The model's number for a scan | estimate | оценка | prediction, result, score (score is Anovator's) |
| Anovator's printed number | bodyAge score, the score | показател bodyAge, показателят | biological age |
| Estimate minus real age | age gap | възрастова разлика | delta, difference |
| What the model does to the score | approximates | приближава | reproduces, replicates, predicts exactly |
| The baseline everyone is compared with: the mean age gap of the training data, given to every unseen client | the average for everyone; the average for everyone (training data) where the source matters | средната стойност за всички; средната стойност за всички (данни за обучение) | constant guess, dummy model, mean model; "no better than the average" |
| The zero of R² as the experiments report it: the mean of the test set itself, worked out from the answers | each test set's own average | собствената средна стойност на тестовото множество | the average for everyone, baseline |
| Size of the usual miss next to the range | typical error; 9 in 10 within about 4.8 years either side | типична грешка; 9 от 10 в рамките на около 4,8 години от двете страни | within 2.5 years, accurate to, ±4.8 |
| An input value beyond the study's 1st/99th percentile padded by a quarter of their span on each side, where the interval is withheld | far outside the study's range | далеч извън обхвата на изследването | invalid, impossible |
| The what-if tool | scenario | сценарий | simulation, what-if |
| Data that is not real | synthetic | синтетичен | fake, simulated |
| The model | model, random forest (when naming the served model) | модел, случайна гора | algorithm, AI |
| An address to a page or report | link | връзка | линк |
| A saved measurement from the centre | centre records | записи на центъра | clinic data |

## Titles

A title names what is below it. "Full breakdown", "Change these inputs",
"Inputs the model leans on most". The landing page's limits summary states the
claim itself: typical error, and little of the variation explained.
