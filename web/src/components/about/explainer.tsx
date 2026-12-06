"use client";

import { motion, useReducedMotion } from "motion/react";
import { useTranslations } from "next-intl";
import { Tabs } from "radix-ui";
import { useId, useMemo, useState } from "react";

import type { Meta } from "@/lib/api/types";
import { drawnRegions, FEATURE_GROUPS, type BodyRegion } from "@/lib/features";
import { useMediaQuery } from "@/lib/use-media-query";

const STEPS = ["scan", "inputs", "model", "gap"] as const;
type Step = (typeof STEPS)[number];

function isStep(value: string): value is Step {
  return (STEPS as readonly string[]).includes(value);
}

const VIEW = 480;
const TREES = 100;

/**
 * The "inputs" step lists the groups as rows: name, count, then one dot per
 * input. Names run horizontally in a column of their own, so they stay
 * readable on a phone and cannot be clipped whatever their length.
 */
const ROWS = { top: 20, maxPitch: 46, labelX: 8, labelWidth: 176, countX: 214, dotsX: 232, dotPitch: 16.5 } as const;
/** Share of the font size an average glyph takes. Cyrillic runs a little wider than Latin. */
const GLYPH = 0.6;

/** One line, or two broken at the space nearest the middle when the text is longer than `limit` characters. */
function wrapLabel(text: string, limit: number): string[] {
  if (text.length <= limit) {
    return [text];
  }
  const middle = text.length / 2;
  let best = -1;
  for (let index = text.indexOf(" "); index !== -1; index = text.indexOf(" ", index + 1)) {
    if (best === -1 || Math.abs(index - middle) < Math.abs(best - middle)) {
      best = index;
    }
  }
  return best === -1 ? [text] : [text.slice(0, best), text.slice(best + 1)];
}

/** Where on the drawn figure a measurement from each region sits. */
const REGION_BOX: Record<BodyRegion | "whole", { x: number; y: number; w: number; h: number }> = {
  head: { x: 218, y: 52, w: 44, h: 46 },
  shoulders: { x: 180, y: 112, w: 120, h: 20 },
  right_arm: { x: 168, y: 140, w: 18, h: 120 },
  left_arm: { x: 294, y: 140, w: 18, h: 120 },
  trunk: { x: 198, y: 140, w: 84, h: 62 },
  waist: { x: 200, y: 208, w: 80, h: 30 },
  hips: { x: 196, y: 244, w: 88, h: 36 },
  right_leg: { x: 196, y: 290, w: 36, h: 140 },
  left_leg: { x: 248, y: 290, w: 36, h: 140 },
  whole: { x: 90, y: 60, w: 300, h: 370 },
};

/** Small deterministic generator so the layout is identical on server and client. */
function seeded(seed: number) {
  let state = seed;
  return () => {
    state = (state * 1664525 + 1013904223) % 4294967296;
    return state / 4294967296;
  };
}

type Dot = { name: string; group: string; scan: [number, number]; grid: [number, number]; funnel: [number, number] };

function layout(meta: Meta) {
  const random = seeded(42);
  const byGroup = FEATURE_GROUPS.map((group) => meta.features.filter((feature) => feature.group === group)).filter(
    (list) => list.length > 0,
  );
  const pitch = Math.min(ROWS.maxPitch, (VIEW - 2 * ROWS.top) / byGroup.length);
  const dots: Dot[] = [];
  const groupLabels: { group: string; y: number; count: number }[] = [];

  byGroup.forEach((list, row) => {
    const group = list[0]!.group;
    const y = ROWS.top + pitch * (row + 0.5);
    groupLabels.push({ group, y, count: list.length });
    list.forEach((feature, position) => {
      const regions = drawnRegions(feature.region);
      // Measurements without a region float around the figure.
      const box = regions.length > 0 ? REGION_BOX[regions[Math.floor(random() * regions.length)]!] : REGION_BOX.whole;
      let sx = box.x + random() * box.w;
      const sy = box.y + random() * box.h;
      if (regions.length === 0 && sx > 150 && sx < 330) {
        sx = sx < 240 ? sx - 110 : sx + 110;
      }
      const index = dots.length;
      dots.push({
        name: feature.name,
        group,
        scan: [sx, sy],
        grid: [ROWS.dotsX + position * ROWS.dotPitch, y],
        funnel: [40 + (index % 4) * 9, 70 + Math.floor(index / 4) * 15.5],
      });
    });
  });

  const trees = Array.from({ length: TREES }, (_, index) => {
    // Votes cluster around a centre with a few stragglers, like a real forest's.
    const u = random() + random() + random() - 1.5;
    return {
      grid: [176 + (index % 10) * 27, 96 + Math.floor(index / 10) * 27] as [number, number],
      vote: [240 + u * 105, 300 + (random() - 0.5) * 56] as [number, number],
    };
  });
  return { dots, groupLabels, trees };
}

function Diagram({
  step,
  meta,
  labels,
  compact = false,
}: {
  step: Step;
  meta: Meta;
  labels: { title: string; groups: (group: string) => string; votes: string; mean: string; band: string };
  /** Drawn small, as on a phone: text is set larger in the drawing's own units to stay readable. */
  compact?: boolean;
}) {
  const { dots, groupLabels, trees } = useMemo(() => layout(meta), [meta]);
  const reduced = useReducedMotion();
  // Ids are per instance, so a second drawing on the page would not collide with this one.
  const arrowId = useId();
  const spring = reduced ? { duration: 0 } : ({ type: "spring", stiffness: 60, damping: 16 } as const);
  const stepIndex = STEPS.indexOf(step);
  const mean = trees.reduce((sum, tree) => sum + tree.vote[0], 0) / trees.length;
  const labelSize = compact ? 17 : 14;
  const noteSize = compact ? 17 : 12;
  const labelLimit = Math.floor(ROWS.labelWidth / (labelSize * GLYPH));

  return (
    <svg viewBox={`0 0 ${VIEW} ${VIEW}`} role="img" aria-label={labels.title} className="h-auto w-full">
      {/* Figure */}
      <motion.g
        initial={false}
        animate={{ opacity: step === "scan" ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.6 }}
        fill="var(--color-keylime)"
      >
        <ellipse cx="240" cy="75" rx="24" ry="27" />
        <rect x="180" y="110" width="120" height="24" rx="12" />
        <rect x="166" y="136" width="22" height="128" rx="11" />
        <rect x="292" y="136" width="22" height="128" rx="11" />
        <rect x="196" y="138" width="88" height="66" rx="10" />
        <rect x="200" y="208" width="80" height="30" rx="8" />
        <rect x="194" y="242" width="92" height="40" rx="14" />
        <rect x="194" y="286" width="40" height="148" rx="16" />
        <rect x="246" y="286" width="40" height="148" rx="16" />
      </motion.g>

      {/* Group names and counts beside their rows */}
      <motion.g initial={false} animate={{ opacity: step === "inputs" ? 1 : 0 }} transition={{ duration: reduced ? 0 : 0.5 }}>
        {groupLabels.map((entry) => {
          const lines = wrapLabel(labels.groups(entry.group), labelLimit);
          return (
            <g key={entry.group}>
              {lines.map((line, index) => (
                <text
                  key={line}
                  x={ROWS.labelX}
                  y={entry.y + (index - (lines.length - 1) / 2) * (labelSize + 2)}
                  dominantBaseline="central"
                  fontSize={labelSize}
                  fill="var(--color-text)"
                >
                  {line}
                </text>
              ))}
              <text
                x={ROWS.countX}
                y={entry.y}
                textAnchor="end"
                dominantBaseline="central"
                fontSize={labelSize}
                fontWeight="600"
                fill="var(--color-ink)"
                className="tabular"
              >
                {entry.count}
              </text>
            </g>
          );
        })}
      </motion.g>

      {/* Trees */}
      {trees.map((tree, index) => (
        <motion.rect
          key={index}
          width="13"
          height="13"
          rx="3"
          fill="var(--color-ink)"
          initial={false}
          animate={{
            x: (stepIndex >= 3 ? tree.vote[0] : tree.grid[0]) - 6.5,
            y: (stepIndex >= 3 ? tree.vote[1] : tree.grid[1]) - 6.5,
            opacity: stepIndex < 2 ? 0 : stepIndex === 2 ? 0.85 : 0.3,
            scale: stepIndex >= 3 ? 0.55 : 1,
          }}
          transition={{ ...spring, delay: reduced ? 0 : (index % 10) * 0.012 }}
        />
      ))}

      {/* The 88 inputs */}
      {dots.map((dot, index) => {
        const [x, y] = step === "scan" ? dot.scan : step === "inputs" ? dot.grid : dot.funnel;
        return (
          <motion.circle
            key={dot.name}
            r="5"
            fill="var(--color-ink)"
            stroke="var(--color-paper)"
            strokeWidth="1.5"
            initial={false}
            animate={{ cx: x, cy: y, opacity: stepIndex >= 3 ? 0 : 1 }}
            transition={{ ...spring, delay: reduced ? 0 : (index % 22) * 0.008 }}
          />
        );
      })}

      {/* Flow from inputs to forest */}
      <motion.path
        d="M 88 240 H 150"
        fill="none"
        stroke="var(--color-ink)"
        strokeWidth="1.5"
        strokeLinecap="round"
        markerEnd={`url(#${arrowId})`}
        initial={false}
        animate={{ opacity: step === "model" ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.4 }}
      />
      <defs>
        <marker id={arrowId} viewBox="0 0 8 8" refX="6" refY="4" markerWidth="7" markerHeight="7" orient="auto">
          <path d="M1 1 6 4 1 7" fill="none" stroke="var(--color-ink)" strokeWidth="1.500" strokeLinecap="round" strokeLinejoin="round" />
        </marker>
      </defs>

      {/* Result */}
      <motion.g
        initial={false}
        animate={{ opacity: step === "gap" ? 1 : 0 }}
        transition={{ duration: reduced ? 0 : 0.6, delay: reduced ? 0 : 0.35 }}
      >
        <rect x={mean - 70} y={236} width={140} height={128} rx="14" fill="var(--color-sage)" opacity="0.45" />
        <line x1={mean} x2={mean} y1={206} y2={372} stroke="var(--color-ink)" strokeWidth="2.5" strokeLinecap="round" />
        <line x1="60" x2="420" y1="380" y2="380" stroke="var(--color-line-strong)" />
        <text x={mean} y={194} textAnchor="middle" fontSize={noteSize + 1} fontWeight="600" fill="var(--color-ink)">
          {labels.mean}
        </text>
        <text x={VIEW / 2} y={406} textAnchor="middle" fontSize={noteSize} fill="var(--color-muted)">
          {labels.band}
        </text>
        <text x={VIEW / 2} y={150} textAnchor="middle" fontSize={noteSize} fill="var(--color-muted)">
          {labels.votes}
        </text>
      </motion.g>
    </svg>
  );
}

/**
 * The path from a scan to an age gap as a strip of four steps. One step is
 * open at a time: its text, and the drawing rearranged to match.
 */
export function Explainer({ meta }: { meta: Meta }) {
  const t = useTranslations("about.explainer");
  const groups = useTranslations("groups");
  const [active, setActive] = useState<Step>("scan");
  const wide = useMediaQuery("(min-width: 1024px)");
  const stripId = useId();
  const values = { features: meta.model.n_features, trees: meta.model.n_estimators ?? 100 };

  const labels = {
    title: t("diagramTitle"),
    groups: (group: string) => groups(group),
    votes: t("votes"),
    mean: t("mean"),
    band: t("band"),
  };

  return (
    <section aria-labelledby={stripId} className="container-page">
      <h2 id={stripId} className="sr-only">
        {t("steps")}
      </h2>
      <Tabs.Root value={active} onValueChange={(value) => isStep(value) && setActive(value)}>
        <Tabs.List
          aria-labelledby={stripId}
          className="border-line bg-line grid grid-cols-2 gap-px overflow-hidden rounded-[14px] border lg:grid-cols-4"
        >
          {STEPS.map((step, index) => (
            <Tabs.Trigger
              key={step}
              value={step}
              className="bg-paper hover:bg-keylime/50 data-[state=active]:bg-keylime flex flex-col gap-3 p-4 text-left transition-colors duration-200 focus-visible:-outline-offset-2 sm:p-6"
            >
              <span className="tabular eyebrow">{String(index + 1).padStart(2, "0")}</span>
              <span className="font-display text-ink lining text-[clamp(1.125rem,1.6vw,1.5rem)] leading-tight font-light">
                {t(`${step}.title`, values)}
              </span>
            </Tabs.Trigger>
          ))}
        </Tabs.List>

        <div className="mt-6 grid items-center gap-x-16 gap-y-6 lg:grid-cols-[minmax(0,5fr)_minmax(0,6fr)]">
          <div className="lg:min-h-[14rem]">
            {STEPS.map((step) => (
              <Tabs.Content key={step} value={step} className="rounded-[14px]">
                <p className="text-text max-w-xl text-[1.0625rem] leading-relaxed">{t(`${step}.body`, values)}</p>
              </Tabs.Content>
            ))}
          </div>
          <div className="card p-4 sm:p-6">
            <div className="mx-auto max-w-md">
              <Diagram step={active} meta={meta} labels={labels} compact={!wide} />
            </div>
          </div>
        </div>
      </Tabs.Root>
    </section>
  );
}
