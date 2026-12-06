"use client";

import { AnimatePresence, motion } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import { useCallback, useMemo, useRef, useState, type FormEvent } from "react";
import { z } from "zod";

import { Button } from "@/components/ui/button";
import { Segmented } from "@/components/ui/segmented";
import type { Meta, ScanInput, Sex } from "@/lib/api/types";
import { cn } from "@/lib/cn";
import { featureLabel, indexFeatures, unitLabel } from "@/lib/features";
import { formatValue } from "@/lib/format";
import { scrollBehavior } from "@/lib/scroll";
import { removeSession, useSessionValue, writeSession } from "@/lib/session-store";

type Draft = Record<string, string>;

type ManualFormProps = {
  meta: Meta;
  pending: boolean;
  error: string | null;
  onSubmit: (input: ScanInput) => void;
};

const AGE = { min: 5, max: 100, default: 31 };
const STEP_KEYS = ["basic_info", "body_composition", "posture_risk", "review"] as const;
/** Height of the fixed site header plus a little air. A card whose top is above this line is partly hidden. */
const HEADER_CLEARANCE = 80;

/** Everything a reader has entered. Kept for the tab so a language switch does not empty the form. */
type FormState = { stepIndex: number; sex: Sex; age: string; postureScanned: boolean; values: Draft };

const DRAFT_KEY = "scan:draft";
const draftSchema = z.object({
  stepIndex: z
    .number()
    .int()
    .min(0)
    .max(STEP_KEYS.length - 1),
  sex: z.enum(["F", "M"]),
  age: z.string(),
  postureScanned: z.boolean(),
  values: z.record(z.string(), z.string()),
});

function parseDraft(value: unknown): FormState | null {
  const result = draftSchema.safeParse(value);
  return result.success ? result.data : null;
}

function parse(text: string): number | null {
  const value = Number(text.replace(",", "."));
  return text.trim() !== "" && Number.isFinite(value) ? value : null;
}

export function ManualForm({ meta, pending, error, onSubmit }: ManualFormProps) {
  const t = useTranslations("scan.manual");
  const report = useTranslations("report");
  const locale = useLocale();
  const features = useMemo(() => indexFeatures(meta), [meta]);
  const required = useMemo(() => new Set(meta.required), [meta]);

  const groups = useMemo(() => {
    const fields = (key: string) => (meta.form.find((group) => group.key === key)?.fields ?? []).filter((name) => name !== "age");
    return { basic_info: fields("basic_info"), body_composition: fields("body_composition"), posture_risk: fields("posture_risk") };
  }, [meta]);
  const allFields = useMemo(() => [...groups.basic_info, ...groups.body_composition, ...groups.posture_risk], [groups]);

  const defaults = useMemo<FormState>(
    () => ({
      stepIndex: 0,
      sex: "F",
      age: String(AGE.default),
      postureScanned: true,
      values: Object.fromEntries(allFields.map((name) => [name, String(features.get(name)?.range?.default ?? "")])),
    }),
    [allFields, features],
  );
  // What is typed here wins; otherwise what this tab remembers; otherwise the defaults.
  const remembered = useSessionValue(DRAFT_KEY, parseDraft);
  const [edited, setEdited] = useState<FormState | null>(null);
  const form = useMemo<FormState>(() => {
    const base = edited ?? remembered;
    // A remembered draft may predate a field, which then starts from its default.
    return base ? { ...base, values: { ...defaults.values, ...base.values } } : defaults;
  }, [edited, remembered, defaults]);
  const { stepIndex, sex, age, postureScanned, values: draft } = form;
  const modified = edited !== null ? edited !== defaults : remembered !== null;

  const [direction, setDirection] = useState(1);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const card = useRef<HTMLFormElement>(null);
  /** Set by a step change, so the heading of the step that then appears takes focus. */
  const stepChanged = useRef(false);

  function update(patch: Partial<FormState>) {
    const next = { ...form, ...patch };
    setEdited(next);
    writeSession(DRAFT_KEY, next);
  }

  function setValue(name: string, value: string) {
    update({ values: { ...draft, [name]: value } });
  }

  function problem(name: string): string | null {
    const feature = features.get(name);
    const range = feature?.range;
    const text = draft[name] ?? "";
    const value = parse(text);
    if (text.trim() === "") {
      return required.has(name) ? t("errors.required") : null;
    }
    if (value === null) {
      return t("errors.number");
    }
    if (range && (value < range.min || value > range.max)) {
      return t("errors.range", { min: formatValue(range.min, locale, range.step), max: formatValue(range.max, locale, range.step) });
    }
    return null;
  }

  const ageValue = parse(age);
  const ageProblem =
    age.trim() === ""
      ? null
      : ageValue === null
        ? t("errors.number")
        : ageValue < AGE.min || ageValue > AGE.max
          ? t("errors.range", { min: AGE.min, max: AGE.max })
          : null;

  const step = STEP_KEYS[stepIndex]!;
  const stepFields: readonly string[] = step === "review" ? [] : step === "posture_risk" && !postureScanned ? [] : groups[step];
  const stepProblems = stepFields.filter((name) => problem(name) !== null);
  const stepValid = stepProblems.length === 0 && (step !== "basic_info" || ageProblem === null);

  const provided = useMemo(() => {
    const values: Record<string, number> = {};
    for (const name of allFields) {
      if (!postureScanned && groups.posture_risk.includes(name)) {
        continue;
      }
      const value = parse(draft[name] ?? "");
      if (value !== null) {
        values[name] = value;
      }
    }
    return values;
  }, [allFields, draft, postureScanned, groups]);

  // Waist and hips give the ratio, weight and height give the BMI: the API fills both.
  const derivedCount =
    (provided.waist !== undefined && provided.hips !== undefined ? 1 : 0) +
    (provided.weight !== undefined && provided.height !== undefined ? 1 : 0);
  const rawTotal = meta.features.filter((feature) => !feature.derived).length;
  const suppliedCount = Object.keys(provided).length + derivedCount;

  function go(next: number) {
    setDirection(next > stepIndex ? 1 : -1);
    stepChanged.current = true;
    update({ stepIndex: next });
  }

  function advance() {
    if (!stepValid) {
      setTouched(new Set([...touched, ...stepFields]));
      // Take the reader to the first thing to fix.
      const first = step === "basic_info" && ageProblem !== null ? "age" : stepProblems[0];
      document.getElementById(`field-${first}`)?.focus();
      return;
    }
    go(stepIndex + 1);
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step !== "review") {
      advance();
    } else if (!pending) {
      onSubmit({ sex, age: ageValue ?? undefined, features: provided });
    }
  }

  function startOver() {
    removeSession(DRAFT_KEY);
    setTouched(new Set());
    setDirection(-1);
    stepChanged.current = stepIndex !== 0;
    setEdited(defaults);
  }

  // The step that appears after Continue or Back starts at its heading: in view below the
  // site header, and holding focus so a keyboard or screen reader continues from there.
  const enterStep = useCallback((heading: HTMLHeadingElement | null) => {
    if (!heading || !stepChanged.current) {
      return;
    }
    stepChanged.current = false;
    const element = card.current;
    if (element && element.getBoundingClientRect().top < HEADER_CLEARANCE) {
      element.scrollIntoView({ behavior: scrollBehavior(), block: "start" });
    }
    heading.focus({ preventScroll: true });
  }, []);

  function field(name: string) {
    const feature = features.get(name);
    if (!feature) {
      return null;
    }
    const range = feature.range;
    const issue = touched.has(name) ? problem(name) : null;
    const unit = unitLabel(feature.unit, locale);
    const label = featureLabel(feature, name, locale);
    const id = `field-${name}`;

    if (range?.integer && range.max - range.min <= 8) {
      const options = Array.from({ length: range.max - range.min + 1 }, (_, index) => String(range.min + index));
      return (
        <fieldset key={name}>
          <legend className="text-ink text-sm">{label}</legend>
          <div role="radiogroup" aria-label={label} className="mt-2 flex flex-wrap gap-1.5">
            {options.map((option) => {
              const active = draft[name] === option;
              return (
                <button
                  key={option}
                  type="button"
                  role="radio"
                  aria-checked={active}
                  onClick={() => setValue(name, option)}
                  className={cn(
                    "tabular grid size-10 place-items-center rounded-full border text-sm transition-colors duration-150",
                    active ? "border-ink bg-ink text-paper" : "border-line-strong bg-paper text-ink hover:border-ink",
                  )}
                >
                  {option.replace("-", "−")}
                </button>
              );
            })}
          </div>
        </fieldset>
      );
    }

    return (
      <div key={name}>
        <label htmlFor={id} className="flex items-baseline justify-between gap-3 text-sm">
          <span className="text-ink">
            {label}
            {!required.has(name) && <span className="text-faint ml-1.5 text-xs">{t("optional")}</span>}
          </span>
          {feature.study && (
            <span className="tabular text-faint text-xs">
              {t("typical", {
                low: formatValue(feature.study.p05, locale, range?.step),
                high: formatValue(feature.study.p95, locale, range?.step),
              })}
            </span>
          )}
        </label>
        <div
          className={cn(
            "bg-paper focus-within:border-ink mt-1.5 flex h-12 items-center rounded-[14px] border px-4 transition-colors",
            issue ? "border-raise" : "border-line-strong",
          )}
        >
          <input
            id={id}
            inputMode="decimal"
            autoComplete="off"
            value={draft[name] ?? ""}
            aria-invalid={issue !== null}
            aria-describedby={issue ? `${id}-error` : undefined}
            onChange={(event) => setValue(name, event.target.value)}
            onBlur={() => setTouched((previous) => new Set([...previous, name]))}
            className="tabular text-text w-full min-w-0 bg-transparent text-base outline-none"
          />
          {unit && <span className="text-muted ml-2 shrink-0 text-sm">{unit}</span>}
        </div>
        {issue && (
          <p id={`${id}-error`} className="text-raise mt-1 text-xs">
            {issue}
          </p>
        )}
      </div>
    );
  }

  return (
    <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_19rem]">
      {/* A form, so Enter in any field does what the button at the bottom does. */}
      <form ref={card} noValidate onSubmit={submit} className="card scroll-mt-4 p-6 sm:p-8">
        {/* Progress */}
        <ol className="flex items-center gap-2" aria-label={t("progress")}>
          {STEP_KEYS.map((key, index) => {
            const done = index < stepIndex;
            const current = index === stepIndex;
            return (
              <li key={key} className="flex min-w-0 flex-1 items-center gap-2">
                <button
                  type="button"
                  disabled={index > stepIndex}
                  aria-current={current ? "step" : undefined}
                  onClick={() => go(index)}
                  className={cn(
                    // The number is a small disc; the invisible margin around it makes it a fair target for a finger.
                    "relative flex min-w-0 items-center gap-2 text-left text-sm before:absolute before:-inset-2",
                    current ? "text-ink" : done ? "text-ink/70 hover:text-ink" : "text-faint",
                  )}
                >
                  <span
                    className={cn(
                      "tabular grid size-6 shrink-0 place-items-center rounded-full text-xs transition-colors",
                      current || done ? "bg-ink text-paper" : "border-line-strong border",
                    )}
                  >
                    {index + 1}
                  </span>
                  <span className="hidden truncate sm:inline">{t(`steps.${key}`)}</span>
                </button>
                {index < STEP_KEYS.length - 1 && (
                  <span className={cn("h-px flex-1 transition-colors duration-500", done ? "bg-ink" : "bg-line-strong")} />
                )}
              </li>
            );
          })}
        </ol>

        <div className="relative mt-8 min-h-[22rem]">
          <AnimatePresence mode="wait" initial={false} custom={direction}>
            <motion.div
              key={step}
              custom={direction}
              initial={{ opacity: 0, x: 24 * direction }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: -24 * direction }}
              transition={{ duration: 0.28, ease: [0.22, 1, 0.36, 1] }}
            >
              <h2 ref={enterStep} tabIndex={-1} className="display-sm">
                {t(`titles.${step}`)}
              </h2>
              <p className="text-muted mt-2 max-w-xl text-sm">{t(`help.${step}`)}</p>

              {step === "basic_info" && (
                <div className="mt-6 grid gap-5 sm:grid-cols-2">
                  <div>
                    <p className="text-ink text-sm">{t("sex")}</p>
                    <Segmented
                      className="mt-2"
                      label={t("sex")}
                      value={sex}
                      onChange={(next) => update({ sex: next })}
                      options={[
                        { value: "F", label: report("sex.F") },
                        { value: "M", label: report("sex.M") },
                      ]}
                    />
                  </div>
                  <div>
                    <label htmlFor="field-age" className="text-ink flex items-baseline justify-between text-sm">
                      {t("age")}
                      <span className="text-faint text-xs">{t("ageHint")}</span>
                    </label>
                    <div
                      className={cn(
                        "bg-paper focus-within:border-ink mt-1.5 flex h-12 items-center rounded-[14px] border px-4",
                        ageProblem ? "border-raise" : "border-line-strong",
                      )}
                    >
                      <input
                        id="field-age"
                        inputMode="numeric"
                        autoComplete="off"
                        value={age}
                        aria-invalid={ageProblem !== null}
                        aria-describedby={ageProblem ? "field-age-error" : undefined}
                        onChange={(event) => update({ age: event.target.value })}
                        className="tabular w-full bg-transparent text-base outline-none"
                      />
                      <span className="text-muted ml-2 text-sm">{t("years")}</span>
                    </div>
                    {ageProblem && (
                      <p id="field-age-error" className="text-raise mt-1 text-xs">
                        {ageProblem}
                      </p>
                    )}
                  </div>
                  {groups.basic_info.map(field)}
                </div>
              )}

              {step === "body_composition" && <div className="mt-6 grid gap-5 sm:grid-cols-2">{groups.body_composition.map(field)}</div>}

              {step === "posture_risk" && (
                <div className="mt-6">
                  <label className="text-ink flex items-center gap-3 text-sm">
                    <input
                      type="checkbox"
                      checked={!postureScanned}
                      onChange={(event) => update({ postureScanned: !event.target.checked })}
                      className="size-4 accent-[var(--color-ink)]"
                    />
                    {t("noPosture")}
                  </label>
                  {postureScanned && <div className="mt-6 grid gap-x-8 gap-y-6 sm:grid-cols-2">{groups.posture_risk.map(field)}</div>}
                </div>
              )}

              {step === "review" && (
                <dl className="mt-6 grid gap-x-8 gap-y-2 text-sm sm:grid-cols-2">
                  <ReviewRow label={t("sex")} value={report(`sex.${sex}`)} />
                  <ReviewRow label={t("age")} value={ageValue !== null ? `${ageValue} ${t("years")}` : t("notGiven")} />
                  {allFields.map((name) => {
                    const feature = features.get(name);
                    const value = provided[name];
                    const unit = unitLabel(feature?.unit ?? "", locale);
                    return (
                      <ReviewRow
                        key={name}
                        label={featureLabel(feature, name, locale)}
                        value={value === undefined ? t("fromMedian") : `${formatValue(value, locale, feature?.range?.step)} ${unit}`.trim()}
                        muted={value === undefined}
                      />
                    );
                  })}
                </dl>
              )}
            </motion.div>
          </AnimatePresence>
        </div>

        {error && (
          <p role="alert" className="bg-raise/10 text-raise mt-6 rounded-[14px] px-4 py-3 text-sm">
            {error}
          </p>
        )}

        <div className="border-line mt-8 flex items-center justify-between gap-3 border-t pt-6">
          <Button variant="ghost" onClick={() => go(stepIndex - 1)} disabled={stepIndex === 0 || pending}>
            {t("back")}
          </Button>
          {step === "review" ? (
            <Button type="submit" disabled={pending}>
              {pending ? t("working") : t("submit")}
            </Button>
          ) : (
            <Button type="submit">{t("next")}</Button>
          )}
        </div>
      </form>

      <aside className="card-tint h-fit p-6 lg:sticky lg:top-24">
        <p className="eyebrow">{t("coverage.eyebrow")}</p>
        <p className="tabular text-ink mt-3 text-[2.5rem] leading-none font-light">
          {suppliedCount}
          <span className="text-muted text-lg"> / {rawTotal}</span>
        </p>
        <p className="text-ink mt-2 text-sm">{t("coverage.title")}</p>
        <div className="bg-sage/60 mt-4 h-1.5 overflow-hidden rounded-full">
          <motion.div
            className="bg-ink h-full rounded-full"
            initial={false}
            animate={{ width: `${(suppliedCount / rawTotal) * 100}%` }}
            transition={{ type: "spring", stiffness: 160, damping: 26 }}
          />
        </div>
        <p className="text-muted mt-4 text-sm leading-relaxed">{t("coverage.body", { rest: rawTotal - suppliedCount })}</p>
        {modified && (
          <button type="button" onClick={startOver} className="link-quiet text-ink mt-4 inline-flex min-h-6 items-center text-sm">
            {t("reset")}
          </button>
        )}
      </aside>
    </div>
  );
}

function ReviewRow({ label, value, muted = false }: { label: string; value: string; muted?: boolean }) {
  return (
    <div className="border-line flex items-baseline justify-between gap-4 border-b py-2">
      <dt className="text-muted">{label}</dt>
      <dd className={cn("tabular text-right", muted ? "text-faint" : "text-text")}>{value}</dd>
    </div>
  );
}
