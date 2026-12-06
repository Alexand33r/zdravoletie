import { cn } from "@/lib/cn";

/** Monogram: two helix strands crossing inside a circle. */
function Mark({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 32 32" aria-hidden="true" className={cn("size-7", className)}>
      <circle cx="16" cy="16" r="15.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <path d="M11 6.5c0 6 10 7 10 9.5s-10 3.500-10 9.500" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path
        d="M21 6.500c0 6-10 7-10 9.500s10 3.500 10 9.500"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.500"
        strokeLinecap="round"
        opacity="0.45"
      />
    </svg>
  );
}

export function Wordmark({ className }: { className?: string }) {
  return (
    <span className={cn("inline-flex items-center gap-2.5", className)}>
      <Mark />
      <span className="font-display text-[1.375rem] leading-none tracking-[-0.01em]">Zdravoletie</span>
    </span>
  );
}
