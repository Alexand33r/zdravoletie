import { RAMP, type ColorScale } from "@/lib/color-scale";

type ColorLegendProps = {
  scale: ColorScale;
  /** The input's name, with its unit. */
  title: string;
  format: (value: number) => string;
  /** Whether any plotted scan has no value for this input. */
  hasMissing: boolean;
  labels: {
    missing: string;
    /** Read out for an end of the ramp that also stands for everything beyond it. */
    atMost: (value: string) => string;
    atLeast: (value: string) => string;
  };
};

/** The key to the scatter's colours: one swatch per class, or a gradient bar between the clamp bounds. */
export function ColorLegend({ scale, title, format, hasMissing, labels }: ColorLegendProps) {
  return (
    <div data-legend={scale.kind} className="flex w-full flex-wrap items-center gap-x-4 gap-y-2">
      <span className="text-text font-medium">{title}</span>
      {scale.kind === "discrete" ? (
        <ul aria-label={title} className="flex flex-wrap items-center gap-x-3 gap-y-1">
          {scale.classes.map((entry) => (
            <li key={entry.value} className="inline-flex items-center gap-1.5">
              <span aria-hidden="true" className="inline-block size-2.5 rounded-full" style={{ background: entry.color }} />
              <span className="tabular">{format(entry.value)}</span>
            </li>
          ))}
        </ul>
      ) : (
        <span className="inline-flex items-center gap-2">
          <End bound={format(scale.low)} clamped={scale.clampedLow} sign="≤" spoken={labels.atMost} />
          <span
            aria-hidden="true"
            data-gradient=""
            className="block h-2.5 w-28 rounded-full sm:w-40"
            style={{ background: `linear-gradient(to right, ${RAMP.join(", ")})` }}
          />
          <End bound={format(scale.high)} clamped={scale.clampedHigh} sign="≥" spoken={labels.atLeast} />
        </span>
      )}
      {hasMissing && (
        <span data-missing="" className="inline-flex items-center gap-1.5">
          <span aria-hidden="true" className="border-faint inline-block size-2.5 rounded-full border" /> {labels.missing}
        </span>
      )}
    </div>
  );
}

function End({ bound, clamped, sign, spoken }: { bound: string; clamped: boolean; sign: string; spoken: (value: string) => string }) {
  if (!clamped) {
    return <span className="tabular">{bound}</span>;
  }
  return (
    <span className="tabular whitespace-nowrap">
      <span aria-hidden="true">
        {sign} {bound}
      </span>
      <span className="sr-only">{spoken(bound)}</span>
    </span>
  );
}
