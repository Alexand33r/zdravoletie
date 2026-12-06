"use client";

import { motion, useReducedMotion, useSpring, useTransform } from "motion/react";
import { useEffect, useId } from "react";

const WIDTH = 360;
const HEIGHT = 286;
const CENTER_X = WIDTH / 2;
const CENTER_Y = 176;
const RADIUS = 130;
const SWEEP_START = -124;
const SWEEP_END = 124;
const DIAL_MIN = -10;
const DIAL_MAX = 10;
const TICKS = [-10, -5, 0, 5, 10];
const MINOR_TICKS = [-7.5, -2.5, 2.5, 7.5];

function clamp(value: number): number {
  return Math.min(DIAL_MAX, Math.max(DIAL_MIN, value));
}

function angleOf(value: number): number {
  const share = (clamp(value) - DIAL_MIN) / (DIAL_MAX - DIAL_MIN);
  return SWEEP_START + share * (SWEEP_END - SWEEP_START);
}

function point(angleDegrees: number, radius: number): [number, number] {
  const radians = (angleDegrees * Math.PI) / 180;
  // Rounded so the server and the browser print the same attribute.
  return [Number((CENTER_X + radius * Math.sin(radians)).toFixed(2)), Number((CENTER_Y - radius * Math.cos(radians)).toFixed(2))];
}

function arc(fromValue: number, toValue: number, radius = RADIUS): string {
  const start = angleOf(fromValue);
  const end = angleOf(toValue);
  const [x0, y0] = point(start, radius);
  const [x1, y1] = point(end, radius);
  const large = Math.abs(end - start) > 180 ? 1 : 0;
  return `M ${x0.toFixed(2)} ${y0.toFixed(2)} A ${radius} ${radius} 0 ${large} 1 ${x1.toFixed(2)} ${y1.toFixed(2)}`;
}

type GapDialProps = {
  /** The estimate the dial points at, in years. */
  value: number;
  /** Half-width of the band around the estimate: the 90% range, or the typical error when the API gives no range. */
  bandHalfWidth: number;
  /** When set, the measured scan is drawn as a hollow marker and `value` is a scenario. */
  baseline?: number;
  title: string;
  description: string;
  tickLabel: (value: number) => string;
  className?: string;
};

/**
 * Semi-circular gauge for an age gap. Zero sits at the top; the thick arc is
 * the range around the estimate, so the reader sees a range before they see a
 * point.
 */
export function GapDial({ value, bandHalfWidth, baseline, title, description, tickLabel, className }: GapDialProps) {
  const reduced = useReducedMotion();
  const titleId = useId();
  const descriptionId = useId();
  const spring = useSpring(value, { stiffness: 90, damping: 20, mass: 0.9 });

  useEffect(() => {
    if (reduced) {
      spring.jump(value);
    } else {
      spring.set(value);
    }
  }, [value, reduced, spring]);

  const bandPath = useTransform(spring, (current) => arc(current - bandHalfWidth, current + bandHalfWidth));
  const markerX = useTransform(spring, (current) => point(angleOf(current), RADIUS)[0]);
  const markerY = useTransform(spring, (current) => point(angleOf(current), RADIUS)[1]);
  const needlePath = useTransform(spring, (current) => {
    const angle = angleOf(current);
    const [x0, y0] = point(angle, RADIUS - 26);
    const [x1, y1] = point(angle, RADIUS - 9);
    return `M ${x0.toFixed(2)} ${y0.toFixed(2)} L ${x1.toFixed(2)} ${y1.toFixed(2)}`;
  });

  const [baselineX, baselineY] = baseline === undefined ? [0, 0] : point(angleOf(baseline), RADIUS);

  return (
    <svg viewBox={`0 0 ${WIDTH} ${HEIGHT}`} role="img" aria-labelledby={`${titleId} ${descriptionId}`} className={className}>
      <title id={titleId}>{title}</title>
      <desc id={descriptionId}>{description}</desc>

      {/* Track */}
      <path d={arc(DIAL_MIN, DIAL_MAX)} fill="none" stroke="var(--color-line-strong)" strokeWidth="2" strokeLinecap="round" />

      {/* The range around the estimate */}
      <motion.path d={bandPath} fill="none" stroke="var(--color-sage)" strokeWidth="14" strokeLinecap="round" />

      {/* Ticks */}
      {MINOR_TICKS.map((tick) => {
        const [x0, y0] = point(angleOf(tick), RADIUS + 12);
        const [x1, y1] = point(angleOf(tick), RADIUS + 16);
        return <line key={tick} x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--color-line-strong)" strokeWidth="1" />;
      })}
      {TICKS.map((tick) => {
        const angle = angleOf(tick);
        const [x0, y0] = point(angle, RADIUS + 12);
        const [x1, y1] = point(angle, RADIUS + (tick === 0 ? 22 : 18));
        const [labelX, labelY] = point(angle, RADIUS + 34);
        return (
          <g key={tick}>
            <line
              x1={x0}
              y1={y0}
              x2={x1}
              y2={y1}
              stroke={tick === 0 ? "var(--color-ink)" : "var(--color-faint)"}
              strokeWidth={tick === 0 ? 1.5 : 1}
            />
            <text
              x={labelX}
              y={labelY}
              textAnchor="middle"
              dominantBaseline="central"
              className="tabular"
              fill="var(--color-muted)"
              fontSize="11"
            >
              {tickLabel(tick)}
            </text>
          </g>
        );
      })}

      {/* Measured scan, shown while a scenario is active */}
      {baseline !== undefined && (
        <circle cx={baselineX} cy={baselineY} r="6" fill="var(--color-paper)" stroke="var(--color-muted)" strokeWidth="1.5" />
      )}

      {/* Estimate */}
      <motion.path d={needlePath} stroke="var(--color-ink)" strokeWidth="1.5" strokeLinecap="round" />
      <motion.circle cx={markerX} cy={markerY} r="8" fill="var(--color-ink)" stroke="var(--color-paper)" strokeWidth="2.5" />
    </svg>
  );
}
