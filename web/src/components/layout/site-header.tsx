"use client";

import { AnimatePresence, motion } from "motion/react";
import { useTranslations } from "next-intl";
import { useEffect, useRef, useState } from "react";

import { Link, usePathname } from "@/i18n/navigation";
import { cn } from "@/lib/cn";

import { LocaleSwitch } from "./locale-switch";
import { Wordmark } from "./wordmark";

const NAV = [
  { href: "/report", key: "report" },
  { href: "/scan", key: "scan" },
  { href: "/population", key: "population" },
  { href: "/method", key: "method" },
  { href: "/about", key: "about" },
] as const;

/** From this width the links sit in the bar. It is Tailwind's lg, where the Bulgarian labels fit on one line. */
const INLINE_NAV_QUERY = "(min-width: 64rem)";

/** Height of the dark landing hero that the header sits on top of, in viewport heights. */
const HERO_VIEWPORTS = 0.9;

export function SiteHeader() {
  const t = useTranslations("nav");
  const pathname = usePathname();
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);
  const [pastHero, setPastHero] = useState(false);
  const menuButton = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    function onScroll() {
      setScrolled(window.scrollY > 8);
      setPastHero(window.scrollY > window.innerHeight * HERO_VIEWPORTS - 64);
    }
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
    };
  }, []);

  useEffect(() => {
    if (!open) {
      return;
    }
    // While the menu covers the page, the page behind it takes no focus, no clicks and no scroll.
    const behind = [document.getElementById("main"), document.querySelector("footer")].filter((node) => node !== null);
    const inlineNav = window.matchMedia(INLINE_NAV_QUERY);
    function close() {
      setOpen(false);
    }
    function onKey(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setOpen(false);
        menuButton.current?.focus();
      }
    }
    document.body.style.overflow = "hidden";
    for (const node of behind) {
      node.inert = true;
    }
    window.addEventListener("keydown", onKey);
    // Rotating a tablet or widening the window swaps the menu for the inline links; the lock must not outlive it.
    inlineNav.addEventListener("change", close);
    return () => {
      document.body.style.overflow = "";
      for (const node of behind) {
        node.inert = false;
      }
      window.removeEventListener("keydown", onKey);
      inlineNav.removeEventListener("change", close);
    };
  }, [open]);

  // On the landing page the header rides on the dark hero until it scrolls away.
  const onDark = pathname === "/" && !pastHero && !open;

  return (
    <header
      className={cn(
        "no-print fixed inset-x-0 top-0 z-50 transition-[background-color,border-color,color] duration-300",
        onDark ? "text-paper" : "text-ink",
        "border-b",
        onDark && (scrolled ? "bg-ink-deep border-white/15" : "border-transparent"),
        !onDark && (scrolled || open ? "border-line bg-paper" : "border-transparent"),
      )}
    >
      <div className="container-page flex h-16 items-center justify-between">
        <Link href="/" aria-label={t("home")} onClick={() => setOpen(false)} className="-ml-1 rounded-full p-1">
          <Wordmark />
        </Link>

        <nav aria-label={t("primary")} className="hidden items-center gap-1 lg:flex">
          {NAV.map((item) => {
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "relative rounded-full px-3.5 py-2 text-[0.9375rem] whitespace-nowrap transition-opacity",
                  active ? "opacity-100" : "opacity-70 hover:opacity-100",
                )}
              >
                {t(item.key)}
                {active && (
                  <motion.span
                    layoutId="nav-active"
                    className="absolute inset-x-3.5 -bottom-px h-px bg-current"
                    transition={{ type: "spring", stiffness: 380, damping: 34 }}
                  />
                )}
              </Link>
            );
          })}
        </nav>

        <div className="flex items-center gap-4">
          <LocaleSwitch />
          <button
            ref={menuButton}
            type="button"
            className="-mr-2 grid size-10 place-items-center rounded-full lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-nav"
            aria-label={open ? t("closeMenu") : t("openMenu")}
            onClick={() => setOpen((value) => !value)}
          >
            <span className="relative block h-3 w-5">
              <span
                className={cn(
                  "absolute inset-x-0 top-0 h-px bg-current transition-transform duration-300",
                  open && "translate-y-[5.5px] rotate-45",
                )}
              />
              <span
                className={cn(
                  "absolute inset-x-0 bottom-0 h-px bg-current transition-transform duration-300",
                  open && "-translate-y-[5.5px] -rotate-45",
                )}
              />
            </span>
          </button>
        </div>
      </div>

      <AnimatePresence>
        {open && (
          <motion.nav
            id="mobile-nav"
            aria-label={t("primary")}
            className="border-line bg-paper border-t lg:hidden"
            initial={{ height: 0, opacity: 0 }}
            animate={{ height: "auto", opacity: 1 }}
            exit={{ height: 0, opacity: 0 }}
            transition={{ duration: 0.3, ease: [0.22, 1, 0.36, 1] }}
            style={{ overflow: "hidden" }}
          >
            <ul className="container-page flex h-[calc(100dvh-4rem)] flex-col gap-1 py-6">
              {NAV.map((item, index) => (
                <motion.li
                  key={item.href}
                  initial={{ opacity: 0, y: 12 }}
                  animate={{ opacity: 1, y: 0 }}
                  transition={{ delay: 0.05 + index * 0.04, duration: 0.4, ease: [0.22, 1, 0.36, 1] }}
                >
                  <Link
                    href={item.href}
                    onClick={() => setOpen(false)}
                    className="border-line font-display text-ink block border-b py-4 text-4xl font-light"
                  >
                    {t(item.key)}
                  </Link>
                </motion.li>
              ))}
            </ul>
          </motion.nav>
        )}
      </AnimatePresence>
    </header>
  );
}
