import type { ReactNode } from "react";

import { cn } from "@/lib/cn";

type PageIntroProps = {
  eyebrow: string;
  title: ReactNode;
  lede?: ReactNode;
  children?: ReactNode;
  className?: string;
};

/** The opening block of an inner page: label, large serif title, one paragraph. */
export function PageIntro({ eyebrow, title, lede, children, className }: PageIntroProps) {
  return (
    <header className={cn("container-page pt-32 pb-10 md:pt-40 md:pb-14", className)}>
      <p className="eyebrow">{eyebrow}</p>
      <h1 className="display-lg mt-3 max-w-4xl">{title}</h1>
      {lede && <p className="lede mt-5 max-w-2xl">{lede}</p>}
      {children}
    </header>
  );
}
