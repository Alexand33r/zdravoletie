"use client";

import { AnimatePresence, useReducedMotion, useScroll } from "motion/react";
import { useLocale, useTranslations } from "next-intl";
import dynamic from "next/dynamic";
import { useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState } from "react";

import { AnimatedNumber } from "@/components/ui/animated-number";
import { Arrow, ButtonLink } from "@/components/ui/button";
import type { ErrorStat } from "@/lib/error-stat";
import { unitLabel, type HeroFeature } from "@/lib/features";
import { clientLabel, formatNumber, formatSigned, formatValue } from "@/lib/format";
import { useIdle, useMediaQuery, useWebglAvailable } from "@/lib/use-media-query";

import { FeaturePanel } from "./feature-panel";
import { cardLines, type HelixState } from "./helix-card";
import { clientRanking, type HelixModel } from "./helix-data";
import { HelixBand } from "./helix-band";
import { HelixFallback } from "./helix-fallback";
import { buildModelHelix, HELIX, helixGeometry, panelPlacement } from "./helix-geometry";
import type { Point } from "./helix-layout";
import { HELIX_PALETTE } from "./helix-palette";
import type { RungCard } from "./helix-scene";

const HelixScene = dynamic(() => import("./helix-scene"), { ssr: false });
/** The explanation of the typical error and its chart load the first time the reader asks for them. */
const loadExplainer = () => import("./error-explainer");
const ErrorExplainer = dynamic(loadExplainer, { ssr: false });
/** The card's widest size, and the room it keeps from the site header and the helix caption. */
const EXPLAINER_WIDTH = 416;
const EXPLAINER_GAP = 16;

type HeroProps = {
  /** The part of the catalogue the hero shows, not the whole of /meta: it all travels to the browser. */
  catalogue: readonly HeroFeature[];
  /** The typical error on unseen clients, and what the card behind it explains. */
  errorStat: ErrorStat;
  /** Number of study scans the global importance is averaged over. */
  scans: number;
  model: HelixModel;
};

export function Hero({ catalogue, errorStat, scans, model }: HeroProps) {
  const t = useTranslations("landing.hero");
  const locale = useLocale();
  const reduced = useReducedMotion();
  const sectionRef = useRef<HTMLElement>(null);
  const textRef = useRef<HTMLDivElement>(null);
  const panelRef = useRef<HTMLElement>(null);
  /** The active rung's tip in hero pixels, written by the scene every frame. */
  const tipRef = useRef<Point | null>(null);
  const [panelTop, setPanelTop] = useState<number | null>(null);
  const { scrollYProgress } = useScroll({ target: sectionRef, offset: ["start start", "end start"] });

  const features = useMemo(() => new Map(catalogue.map((feature) => [feature.name, feature])), [catalogue]);
  const rungs = useMemo(() => buildModelHelix(model), [model]);
  const rankedGlobal = useMemo(() => [...rungs].sort((a, b) => a.rank - b.rank), [rungs]);
  /** The client view's own order: by the client's absolute contribution, ties by global rank. */
  const rankedClient = useMemo(() => {
    const byFeature = new Map(rungs.map((rung) => [rung.feature, rung]));
    return clientRanking(model.data).map((feature) => byFeature.get(feature)!);
  }, [rungs, model]);
  const litGlobal = useMemo(() => rankedGlobal.slice(0, HELIX.featured).map((rung) => rung.feature), [rankedGlobal]);
  const litClient = useMemo(() => rankedClient.slice(0, HELIX.featured).map((rung) => rung.feature), [rankedClient]);
  const client = model.client;
  const clientName = client ? clientLabel(client.number) : "";

  const [hovered, setHovered] = useState<string | null>(null);
  const [selected, setSelected] = useState<string | null>(null);
  const [stepped, setStepped] = useState<number | null>(null);
  const [ready, setReady] = useState(false);
  const [lost, setLost] = useState(false);
  /** The view the buttons chose. It shows only while the canvas is up; the static picture is always global. */
  const [view, setView] = useState<HelixState>("global");
  // The canvas is for wide screens with WebGL and a reader who has not asked for less
  // motion. Phones keep the static picture: three.js would cost more of the load budget
  // than it gives back there. A lost WebGL context drops back to the static picture.
  const wide = useMediaQuery("(min-width: 768px)");
  const webglAvailable = useWebglAvailable();
  const idle = useIdle();
  const use3d = wide && webglAvailable && !reduced && idle && !lost;
  const morphs = client !== null;
  const canMorph = morphs && use3d;
  const showClient = canMorph && view === "client";
  const state: HelixState = showClient ? "client" : "global";
  /** The rungs in the order of the view on show: the keyboard steps through them, and the card numbers them. */
  const ranked = showClient ? rankedClient : rankedGlobal;
  const rankOf = useMemo(() => new Map(ranked.map((rung, index) => [rung.feature, index])), [ranked]);

  const labelOf = useCallback((name: string) => features.get(name)?.label ?? name, [features]);
  const cardFor = useCallback(
    (feature: string): RungCard => {
      const rung = rungs.find((candidate) => candidate.feature === feature);
      const input = features.get(feature);
      const unit = unitLabel(input?.unit ?? "", locale);
      const lines = rung
        ? cardLines(rung, state, {
            importance: (value) => t("importance", { value: formatNumber(value, locale, 2) }),
            value: (value) => {
              const text = formatValue(value, locale, input?.step ?? undefined);
              return t("card.value", { client: clientName, value: unit ? `${text} ${unit}` : text });
            },
            raises: (value) => t("card.raises", { value: formatNumber(value, locale, 1) }),
            lowers: (value) => t("card.lowers", { value: formatNumber(value, locale, 1) }),
            none: (signed) => t("card.contribution", { client: clientName, value: formatSigned(signed, locale, 1) }),
          })
        : [];
      const rank = String((rankOf.get(feature) ?? 0) + 1).padStart(2, "0");
      return {
        rank:
          state === "client"
            ? t("card.rankClient", { rank, total: rungs.length, client: clientName })
            : t("card.rank", { rank, total: rungs.length }),
        name: labelOf(feature),
        lines,
      };
    },
    [rungs, features, state, rankOf, clientName, labelOf, locale, t],
  );
  const onReady = useCallback(() => setReady(true), []);
  const onContextLost = useCallback(() => {
    setLost(true);
    setReady(false);
    setHovered(null);
    setStepped(null);
  }, []);
  const closePanel = useCallback(() => setSelected(null), []);

  // How the typical error is measured: a card on request. From tablet width up it opens upward over the hero text,
  // as wide as the room left of the helix caption allows and no taller than the room under the site header. Below
  // that it opens under the hero, and the hero text above keeps the height it had, so the card pushes content down.
  const textBlockRef = useRef<HTMLDivElement>(null);
  const statRef = useRef<HTMLDivElement>(null);
  const measureButtonRef = useRef<HTMLButtonElement>(null);
  const measureCardRef = useRef<HTMLDivElement>(null);
  const measureId = useId();
  const measureTitleId = useId();
  const [measureOpen, setMeasureOpen] = useState(false);
  const [measureRoom, setMeasureRoom] = useState<{ width: number; height: number } | null>(null);
  const [heldHeight, setHeldHeight] = useState<number | null>(null);
  const closeMeasure = useCallback(() => {
    setMeasureOpen(false);
    setHeldHeight(null);
    measureButtonRef.current?.focus({ preventScroll: true });
  }, []);
  const openMeasure = () => {
    if (!wide) {
      setHeldHeight(textBlockRef.current?.offsetHeight ?? null);
    }
    setMeasureOpen(true);
  };

  useLayoutEffect(() => {
    if (!measureOpen) {
      return;
    }
    measureCardRef.current?.focus({ preventScroll: wide });
    if (!wide) {
      return;
    }
    // The card opens upward, so it wants the page scrolled as far up as the button allows while it stays on screen.
    const button = measureButtonRef.current?.getBoundingClientRect();
    if (button) {
      const lowest = Math.max(0, window.scrollY + button.bottom - window.innerHeight + EXPLAINER_GAP);
      if (window.scrollY > lowest) {
        window.scrollTo({ top: lowest, behavior: "instant" });
      }
    }
    const place = () => {
      const stat = statRef.current?.getBoundingClientRect();
      if (!stat) {
        return;
      }
      const caption = sectionRef.current?.querySelector("[data-helix-caption]")?.getBoundingClientRect();
      const header = document.querySelector("header")?.getBoundingClientRect().bottom ?? 0;
      const besideCaption = caption && caption.width > 0 ? caption.left - stat.left - EXPLAINER_GAP * 1.5 : EXPLAINER_WIDTH;
      setMeasureRoom({
        width: Math.min(EXPLAINER_WIDTH, besideCaption),
        height: stat.top - EXPLAINER_GAP - Math.max(0, header) - EXPLAINER_GAP / 2,
      });
    };
    place();
    window.addEventListener("resize", place);
    window.addEventListener("scroll", place, { passive: true });
    return () => {
      window.removeEventListener("resize", place);
      window.removeEventListener("scroll", place);
    };
  }, [measureOpen, wide]);

  // Non-modal: Escape or a press anywhere outside the card and its button closes it.
  useEffect(() => {
    if (!measureOpen) {
      return;
    }
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        closeMeasure();
      }
    };
    const onPointerDown = (event: PointerEvent) => {
      const target = event.target as Node;
      if (!measureCardRef.current?.contains(target) && !measureButtonRef.current?.contains(target)) {
        closeMeasure();
      }
    };
    document.addEventListener("keydown", onKeyDown);
    document.addEventListener("pointerdown", onPointerDown);
    return () => {
      document.removeEventListener("keydown", onKeyDown);
      document.removeEventListener("pointerdown", onPointerDown);
    };
  }, [measureOpen, closeMeasure]);

  // The feature panel keeps clear of the selected rung: lower right as usual, upper right when the rung is there.
  useLayoutEffect(() => {
    const section = sectionRef.current;
    const panel = panelRef.current;
    if (!selected || !section || !panel || tipRef.current === null) {
      setPanelTop(null);
      return;
    }
    const place = panelPlacement({
      tipY: tipRef.current.y,
      visibleTop: -section.getBoundingClientRect().top,
      heroHeight: section.offsetHeight,
      panelHeight: panel.offsetHeight,
      bottomMargin: section.offsetHeight - panel.offsetTop - panel.offsetHeight,
    });
    setPanelTop(place.top);
  }, [selected]);

  const steppedFeature = stepped === null ? null : (ranked[stepped]?.feature ?? null);
  const active = hovered ?? steppedFeature ?? selected;
  const selectedRung = rungs.find((rung) => rung.feature === selected);
  const selectedFeature = selected ? features.get(selected) : undefined;
  const sceneOn = use3d && ready;
  const steppedCard = steppedFeature ? cardFor(steppedFeature) : null;

  const explainer = (
    <div
      ref={measureCardRef}
      id={measureId}
      role="dialog"
      aria-labelledby={measureTitleId}
      tabIndex={-1}
      hidden={!measureOpen}
      data-error-card
      style={wide && measureRoom ? { width: measureRoom.width, maxHeight: measureRoom.height } : undefined}
      className="card text-text pointer-events-auto relative z-20 w-full max-w-[26rem] p-5 shadow-[0_24px_60px_-24px_rgba(0,0,0,0.55)] outline-none md:absolute md:bottom-full md:left-0 md:mb-4 md:w-[26rem] md:overflow-y-auto"
    >
      {measureOpen && <ErrorExplainer stat={errorStat} titleId={measureTitleId} />}
    </div>
  );

  return (
    <section ref={sectionRef} className="bg-ink-deep text-paper relative isolate flex min-h-[max(100svh,44rem)] flex-col overflow-hidden">
      {/* Layered tints give the dark field depth without a gradient blob. */}
      <div
        aria-hidden="true"
        className="absolute inset-0 -z-10"
        style={{
          background: `radial-gradient(120% 80% at 78% 38%, ${HELIX_PALETTE.backgroundLight} 0%, ${HELIX_PALETTE.backgroundDark} 62%)`,
        }}
      />

      {/* Keyboard way into the canvas, which is hidden from assistive technology. Only while the scene is up. */}
      {sceneOn && (
        <input
          type="range"
          min={0}
          max={ranked.length - 1}
          step={1}
          value={stepped ?? 0}
          aria-label={t("control", { count: ranked.length })}
          aria-valuetext={steppedCard ? `${steppedCard.rank}. ${steppedCard.name}. ${steppedCard.lines.join(". ")}` : undefined}
          onFocus={() => setStepped((index) => index ?? 0)}
          onBlur={() => setStepped(null)}
          onChange={(event) => setStepped(Number(event.target.value))}
          onKeyDown={(event) => {
            if (event.key === "Enter" && steppedFeature) {
              event.preventDefault();
              setSelected(steppedFeature);
            }
          }}
          // Placed a third of the way down the hero, inside the first screen, so focusing it never scrolls the page.
          className="peer sr-only top-1/3"
        />
      )}
      {/* Shows where the keyboard is: a frame around the helix itself, clear of the text. */}
      <div
        aria-hidden="true"
        className="outline-sage pointer-events-none absolute top-14 right-[calc(29%-11rem)] bottom-60 hidden w-[22rem] rounded-[14px] outline-2 peer-focus-visible:block"
      />

      <div aria-hidden="true" className="absolute inset-y-0 right-0 hidden w-[58%] md:block">
        {/* From tablet width up, both pictures of the helix sit between the site header and the statistics row, on neither. */}
        <div
          data-helix-fallback
          className={`absolute inset-x-0 top-0 bottom-0 transition-opacity duration-700 md:top-14 md:bottom-60 ${sceneOn ? "opacity-0" : "opacity-100"}`}
        >
          <HelixFallback rungs={rungs} className="h-full w-full" />
        </div>
        {use3d && (
          <div
            className={`absolute inset-x-0 top-0 bottom-0 transition-opacity duration-700 md:top-12 md:bottom-60 ${ready ? "opacity-100" : "opacity-0"}`}
          >
            <HelixScene
              rungs={rungs}
              geometry={helixGeometry}
              litGlobal={litGlobal}
              litClient={litClient}
              cardFor={cardFor}
              labelOf={labelOf}
              activeFeature={active}
              onHover={setHovered}
              onSelect={setSelected}
              scroll={scrollYProgress}
              morphs={morphs}
              view={state}
              onReady={onReady}
              onContextLost={onContextLost}
              heroRef={sectionRef}
              textRef={textRef}
              tipRef={tipRef}
            />
          </div>
        )}
      </div>

      {/* This block spans the hero and lies over the canvas, so only its own content takes the pointer. */}
      <div
        ref={textBlockRef}
        style={heldHeight === null ? undefined : { minHeight: heldHeight }}
        className="container-page pointer-events-none relative flex flex-1 flex-col justify-end pt-20 pb-10 md:pt-28"
      >
        {/* On a phone the helix lies across the free space above the text, never under it. It takes only space the
            text leaves, capped in height, so the title and both buttons stay on the first screen. A screen tall
            enough keeps a minimum band even when the text is long; a short one gives the band up. */}
        <HelixBand rungs={rungs} className="-mx-5 mb-6 max-h-36 min-h-0 flex-1 sm:-mx-8 md:hidden [@media(min-height:780px)]:min-h-20" />
        <div ref={textRef} className="pointer-events-auto max-w-3xl md:max-w-[54%]">
          <p className="eyebrow !text-sage">{t("eyebrow")}</p>
          <h1 className="!text-paper mt-5 text-[clamp(2.75rem,6.1vw,5.75rem)] leading-[0.98] tracking-[-0.025em]">{t("title")}</h1>
          <p className="text-paper/75 mt-6 max-w-xl text-lg leading-relaxed">{t("lede")}</p>
          <div className="mt-9 flex flex-wrap gap-3">
            <ButtonLink href="/report" variant="inverse" className="group">
              {t("primary")} <Arrow />
            </ButtonLink>
            <ButtonLink href="/method" variant="ghost" className="!text-paper hover:!bg-paper/10">
              {t("secondary")}
            </ButtonLink>
          </div>
        </div>

        <div className="border-paper/15 pointer-events-auto mt-14 flex items-start justify-between gap-10 border-t pt-6 md:max-w-[38%]">
          <div ref={statRef} className="relative">
            <dl data-error-stat>
              <div>
                {/* A typical error, not a bound, so no ± in front of it. */}
                <dd className="tabular text-[2rem] leading-none font-light tracking-tight md:text-[3rem]">
                  <AnimatedNumber
                    value={errorStat.mae.mean}
                    from={0}
                    duration={1.4}
                    immediate
                    format={(value) => formatNumber(value, locale, 1)}
                  />
                  <span className="text-paper/60 ml-1.5 text-base">{t("years")}</span>
                </dd>
                <dt className="text-paper/60 mt-2 text-sm">{t("stats.error")}</dt>
                <dd className="text-paper/50 mt-1 text-xs">
                  {t("stats.interval", {
                    low: formatNumber(errorStat.mae.ciLower, locale, 1),
                    high: formatNumber(errorStat.mae.ciUpper, locale, 1),
                  })}
                </dd>
              </div>
            </dl>
            <button
              ref={measureButtonRef}
              type="button"
              aria-expanded={measureOpen}
              aria-controls={measureId}
              onClick={() => (measureOpen ? closeMeasure() : openMeasure())}
              // Fetches the card's code as soon as the reader shows an interest, so it is usually there on the click.
              onPointerEnter={() => void loadExplainer()}
              onFocus={() => void loadExplainer()}
              className="text-paper/80 hover:text-paper focus-visible:outline-sage mt-3 -ml-1 inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-sm underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2"
            >
              {t("stats.how")}
              <svg
                aria-hidden="true"
                viewBox="0 0 12 12"
                width="12"
                height="12"
                className={`transition-transform duration-200 ${measureOpen ? "rotate-180" : ""}`}
              >
                <path
                  d="M3 4.5 6 7.5 9 4.5"
                  fill="none"
                  stroke="currentColor"
                  strokeWidth="1.5"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              </svg>
            </button>
            {wide && explainer}
          </div>
        </div>
      </div>
      {!wide && <div className={measureOpen ? "container-page pb-10" : "hidden"}>{explainer}</div>}

      {/* What the picture shows and why, right under it. Text, so it is read; the picture itself is hidden from
          assistive technology. It has a fixed height and its content sits at the bottom, so the steps coming in
          once the scene can morph shift nothing, and both views share one grid cell so swapping them never
          changes the height either. From 1280 px it is wider, so the longest view (the Bulgarian client view) keeps
          to the same height under the helix. Only its content takes the pointer: the empty top may lie over the canvas. */}
      <div
        data-helix-caption={state}
        className="pointer-events-none absolute right-[calc(29%-12rem)] bottom-8 hidden h-[12.5rem] w-[24rem] flex-col justify-end md:flex xl:right-[calc(29%-14rem)] xl:w-[28rem] [&>*]:pointer-events-auto"
      >
        {canMorph && (
          <div role="group" aria-label={t("caption.views")} className="mb-3 flex flex-wrap gap-2">
            {(["global", "client"] as const).map((choice) => (
              <button
                key={choice}
                type="button"
                aria-pressed={state === choice}
                onClick={() => setView(choice)}
                className={`focus-visible:outline-sage rounded-full border px-3 py-1.5 text-xs transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 ${
                  state === choice
                    ? "border-paper bg-paper text-ink-deep"
                    : "border-paper/30 text-paper/80 hover:border-paper/60 hover:text-paper"
                }`}
              >
                {t(choice === "global" ? "caption.viewGlobal" : "caption.viewClient")}
              </button>
            ))}
          </div>
        )}
        <div className="grid">
          <div aria-hidden={showClient} className={`col-start-1 row-start-1 ${showClient ? "invisible" : ""}`}>
            <p className="text-paper/85 text-xs leading-relaxed">{t("caption.whatGlobal", { scans })}</p>
          </div>
          {morphs && (
            <div aria-hidden={!showClient} className={`col-start-1 row-start-1 ${showClient ? "" : "invisible"}`}>
              <p className="text-paper/85 text-xs leading-relaxed">{t("caption.whatClient", { client: clientName })}</p>
              <p className="text-paper/80 mt-1.5 flex gap-3 text-xs">
                {(
                  [
                    ["raise", "caption.raises"],
                    ["lower", "caption.lowers"],
                  ] as const
                ).map(([tone, key]) => (
                  <span key={tone} className="inline-flex items-center gap-1.5">
                    <span
                      aria-hidden="true"
                      className="inline-block h-1.5 w-4 rounded-full"
                      style={{ backgroundColor: HELIX_PALETTE[tone] }}
                    />
                    {t(key)}
                  </span>
                ))}
              </p>
            </div>
          )}
        </div>
        {/* The link follows the sentence on its line, so the caption keeps to the band under the helix. */}
        <p className="text-paper/65 mt-2 text-xs leading-relaxed">
          {t("caption.honesty")}{" "}
          <a href="#all-inputs" className="text-sage hover:text-paper whitespace-nowrap underline underline-offset-4">
            {t("caption.list")}
          </a>
        </p>
      </div>

      <AnimatePresence>
        {selectedRung && selectedFeature && (
          <FeaturePanel
            key={selectedRung.feature}
            rung={selectedRung}
            feature={selectedFeature}
            total={rungs.length}
            client={showClient && selectedRung.contribution !== null ? { name: clientName, contribution: selectedRung.contribution } : null}
            onClose={closePanel}
            panelRef={panelRef}
            top={panelTop}
          />
        )}
      </AnimatePresence>
    </section>
  );
}
