/** Smallest vertical range drawn, in the data's unit. Keeps a flat history flat
 *  instead of stretching noise to the full height. */
const MIN_SPAN = 2;

type SparklineProps = {
  values: readonly number[];
  width?: number;
  height?: number;
  className?: string;
};

/** A small line of a client's age gap across scans. Decorative: the numbers sit beside it. */
export function Sparkline({ values, width = 96, height = 28, className }: SparklineProps) {
  if (values.length < 2) {
    return <svg width={width} height={height} aria-hidden="true" className={className} />;
  }
  const padding = 4;
  const centre = (Math.min(...values) + Math.max(...values)) / 2;
  const span = Math.max(Math.max(...values) - Math.min(...values), MIN_SPAN);
  const low = centre - span / 2;
  const points = values.map((value, index) => {
    const x = padding + (index / (values.length - 1)) * (width - 2 * padding);
    const y = padding + (1 - (value - low) / span) * (height - 2 * padding);
    return [x, y] as const;
  });
  const last = points[points.length - 1]!;
  return (
    <svg width={width} height={height} viewBox={`0 0 ${width} ${height}`} aria-hidden="true" className={className}>
      <polyline
        points={points.map(([x, y]) => `${x.toFixed(1)},${y.toFixed(1)}`).join(" ")}
        fill="none"
        stroke="currentColor"
        strokeWidth="1.5"
        strokeLinejoin="round"
        strokeLinecap="round"
        opacity="0.55"
      />
      <circle cx={last[0]} cy={last[1]} r="2.75" fill="currentColor" />
    </svg>
  );
}
