"use client";

import { Canvas, useFrame, useThree, type ThreeEvent } from "@react-three/fiber";
import { type MotionValue } from "motion/react";
import { type RefObject, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import * as THREE from "three";

import type { HelixGeometry, HelixRung } from "./helix-geometry";
import { boundsOf, grow, placeCard, placeTags, union, type Point, type Rect, type Side, type Size } from "./helix-layout";

export type RungCard = {
  rank: string;
  name: string;
  lines: readonly string[];
};

type View = "global" | "client";

type HelixSceneProps = {
  rungs: readonly HelixRung[];
  /** Geometry and colours shared with the static picture, passed in so this lazy chunk does not split them out of the page's. */
  geometry: HelixGeometry;
  /** Features lit and tagged 01 to 05 in the global view, and in the client view. */
  litGlobal: readonly string[];
  litClient: readonly string[];
  /** Text of the card for the rung being read. */
  cardFor: (feature: string) => RungCard;
  /** An input's name in the page's language, as the card gives it. */
  labelOf: (feature: string) => string;
  activeFeature: string | null;
  onHover: (feature: string | null) => void;
  onSelect: (feature: string) => void;
  /** 0 at the top of the page, 1 when the hero has scrolled away. It turns the helix slowly; it does not change the view. */
  scroll: MotionValue<number>;
  /** False when there is no demo client: the helix then stays on global importance. */
  morphs: boolean;
  /** The view on show, chosen with the hero's buttons. The helix morphs to it. */
  view: View;
  onReady: () => void;
  /** The browser took the WebGL context away; the page falls back to the static picture. */
  onContextLost: () => void;
  /** The hero, which bounds the card, and its text block, which the card keeps clear of. */
  heroRef: RefObject<HTMLElement | null>;
  textRef: RefObject<HTMLElement | null>;
  /** Written every frame: the active rung's tip in hero pixels, or null. The feature panel keeps clear of it. */
  tipRef: { current: Point | null };
};

type Tag = { feature: string; rank: number; view: View; name: string };

/** The DOM the frame loop moves: the card, the leader lines, the rank tags and the frame that carries the test hooks. */
type OverlayRefs = {
  frameRef: RefObject<HTMLDivElement | null>;
  cardRef: RefObject<HTMLDivElement | null>;
  leaderRef: RefObject<SVGLineElement | null>;
  tagsRef: RefObject<(HTMLSpanElement | null)[]>;
  tagLeadersRef: RefObject<(SVGLineElement | null)[]>;
};

/** The scene's colours, built once from the palette. */
type Tones = Record<"neutral" | "lit" | "raise" | "lower" | "node" | "fog", THREE.Color>;

/** While a rung is read, the other bars lean this far towards the background. */
const DIM_OTHERS = 0.3;
/** In the client view, rungs below the noticeable threshold lean this far towards the background. */
const FADE_UNNOTICED = 0.72;
const CAMERA_Z = 11;
/** Radians per second. One full turn takes about ninety seconds. */
const IDLE_SPEED = 0.07;
const STRAND_RADIUS = 0.024;
/**
 * One thickness for every rung: length is the only thing that encodes a number.
 * Neighbouring rungs are 0.105 apart along the axis, so bars this thick keep a
 * gap of about a sixth of the spacing where they pass each other.
 */
const BAR_RADIUS = 0.044;
/** Invisible hit cylinders, about half the spacing between neighbouring rungs. */
const HIT_RADIUS = 0.06;
const NODE_RADIUS = 0.11;
/** Bars and nodes: smoother than chalk, so they keep their colour under the lights, with a glow of their own colour. */
const BAR_ROUGHNESS = 0.45;
const SELF_GLOW = 0.28;
/** The bars grow once from the axis to their length when the scene first appears. */
const INTRO_SECONDS = 0.6;
/** The tags stand in one column on this side of the helix: the hero text is further left, and the card goes right first. */
const TAG_SIDE: Side = "left";
/**
 * The widths a tag may wrap within, most wanted first: 11rem down to 7rem. A label that would need more than three
 * lines at a width rules that width out. When none fits between the hero text and the helix, the view has no tags:
 * a rank without its name would say nothing.
 */
const TAG_WIDTHS = [176, 168, 160, 152, 144, 136, 128, 120, 112].map((width) => `${width}px`);
const TAG_LINES = 3;
/** Room kept around the helix outline for the nodes at the strands, in pixels. */
const NODE_ROOM = 8;
/** Clearance below the fixed site header and above the bottom of the window, in pixels. */
const HEADER_CLEARANCE = 80;
const EDGE = 16;
/** Points sampled around each end of the helix to find its outline on screen; it does not change as the helix turns. */
const OUTLINE_SAMPLES = 24;
const UP = new THREE.Vector3(0, 1, 0);
/** Scratch objects, so a frame allocates nothing. */
const SCRATCH = new THREE.Vector3();
const SCRATCH_B = new THREE.Vector3();
const DIRECTION = new THREE.Vector3();
const DUMMY = new THREE.Object3D();
const TINT = new THREE.Color();
const CLIENT_TINT = new THREE.Color();

/**
 * A rung's colour at morph t. Global view: the neutral tone, the five largest
 * lit brighter. Client view: raise or lower at full strength for a noticeable
 * contribution; the rest fade towards the background.
 */
function toneOf(
  rung: HelixRung,
  noticeable: boolean,
  t: number,
  litGlobal: number,
  focus: "active" | "other" | "none",
  tones: Tones,
  target: THREE.Color,
): THREE.Color {
  if (focus === "active") {
    return target.copy(tones.node);
  }
  target.copy(tones.neutral).lerp(tones.lit, litGlobal);
  if (rung.clientLength !== null && t > 0) {
    if (noticeable) {
      CLIENT_TINT.copy(rung.clientLength >= 0 ? tones.raise : tones.lower);
    } else {
      CLIENT_TINT.copy(tones.neutral).lerp(tones.fog, FADE_UNNOTICED);
    }
    target.lerp(CLIENT_TINT, t);
  }
  return focus === "other" ? target.lerp(tones.fog, DIM_OTHERS) : target;
}

/**
 * A standard material whose glow takes each instance's own colour, so the far
 * side of the helix and the shadowed half of each bar do not go muddy.
 */
function selfLitMaterial(): THREE.MeshStandardMaterial {
  // White, so each instance's colour from the palette shows unchanged in both the shading and the glow.
  const material = new THREE.MeshStandardMaterial({
    color: "#ffffff",
    roughness: BAR_ROUGHNESS,
    metalness: 0,
    emissive: "#ffffff",
    emissiveIntensity: SELF_GLOW,
  });
  material.onBeforeCompile = (shader) => {
    shader.fragmentShader = shader.fragmentShader.replace(
      "#include <emissivemap_fragment>",
      "#include <emissivemap_fragment>\n#ifdef USE_COLOR\n\ttotalEmissiveRadiance *= vColor.rgb;\n#endif",
    );
  };
  return material;
}

/** Projects a point in the helix group's space to canvas pixels. */
function toScreen(
  root: THREE.Object3D,
  point: readonly [number, number, number],
  camera: THREE.Camera,
  size: { width: number; height: number },
): Point {
  SCRATCH.set(point[0], point[1], point[2]);
  root.localToWorld(SCRATCH).project(camera);
  return { x: (SCRATCH.x * 0.5 + 0.5) * size.width, y: (0.5 - SCRATCH.y * 0.5) * size.height };
}

/**
 * Where the hero and its text sit relative to the canvas, measured on resize rather than every frame. `text` is
 * the text block's box, which the card keeps clear of; `ink` is only what is drawn in it, its lines and buttons,
 * which the tags keep clear of: the box runs on past the end of the longest line.
 */
type Layout = { canvasInHero: Point; heroWidth: number; heroDocTop: number; heroLeft: number; text: Rect | null; ink: Rect | null };

/** The rectangle around an element's lines of text and its links, relative to `origin`. */
function inkOf(element: HTMLElement, origin: DOMRect): Rect | null {
  const rects: Rect[] = [];
  const add = (box: DOMRect) => {
    if (box.width > 0 && box.height > 0) {
      rects.push({
        left: box.left - origin.left,
        top: box.top - origin.top,
        right: box.right - origin.left,
        bottom: box.bottom - origin.top,
      });
    }
  };
  const walker = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
  const range = document.createRange();
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    range.selectNodeContents(node);
    for (const box of range.getClientRects()) {
      add(box);
    }
  }
  element.querySelectorAll("a, button").forEach((control) => add(control.getBoundingClientRect()));
  return rects.length > 0 ? rects.reduce(union) : null;
}

/** Places a unit cylinder along a rung, between two signed distances from the axis. */
function placeBar(alongRung: HelixGeometry["alongRung"], rung: HelixRung, from: number, to: number, radius: number) {
  SCRATCH.set(...alongRung(rung, from));
  SCRATCH_B.set(...alongRung(rung, to));
  DIRECTION.subVectors(SCRATCH_B, SCRATCH);
  const length = Math.max(DIRECTION.length(), 1e-4);
  DUMMY.position.addVectors(SCRATCH, SCRATCH_B).multiplyScalar(0.5);
  DUMMY.quaternion.setFromUnitVectors(UP, DIRECTION.normalize());
  DUMMY.scale.set(radius, length, radius);
  DUMMY.updateMatrix();
}

function Helix({
  rungs,
  geometry,
  litGlobal,
  litClient,
  tags,
  activeFeature,
  onHover,
  onSelect,
  scroll,
  morphs,
  view,
  onReady,
  heroRef,
  textRef,
  tipRef,
  frameRef,
  cardRef,
  leaderRef,
  tagsRef,
  tagLeadersRef,
}: Omit<HelixSceneProps, "onContextLost" | "cardFor" | "labelOf"> & { tags: readonly Tag[] } & OverlayRefs) {
  const group = useRef<THREE.Group>(null);
  const bars = useRef<THREE.InstancedMesh>(null);
  const hits = useRef<THREE.InstancedMesh>(null);
  const nodes = useRef<THREE.InstancedMesh>(null);
  /** The tip of each tag's bar, from the last draw; the frame loop places the tags at them. */
  const tagTip = useRef<number[]>([]);
  /** The active rung's tip, from the last draw. */
  const activeTip = useRef(0);
  const pointer = useRef({ x: 0, y: 0 });
  // Start turned away so the first frames ease into place.
  const current = useRef({ turn: -1.4, tilt: 0.18 });
  /** The morph's linear clock, 0 global to 1 client; the drawn morph is its eased value. */
  const morphClock = useRef(0);
  const spin = useRef(0);
  const holding = useRef(false);
  /** Morph, intro growth and active rung the instances were last drawn for; -1 forces a redraw. */
  const drawn = useRef({ morph: -1, grow: -1, active: "" as string | null });
  const layout = useRef<Layout | null>(null);
  /** The card's eased position and the side it is on; null until it is first placed. */
  const card = useRef<{ x: number; y: number; jx: number; jy: number; side: Side; feature: string } | null>(null);
  const boundsText = useRef("");
  /** Each tag's size at every width, measured when the tags or their text change; and the width last applied. */
  const tagSizes = useRef<Size[][]>([]);
  /**
   * The width each view's tags use, or null for no tags, chosen once per window size and set of measured sizes,
   * against the room the helix leaves at any angle: as it turns, its tilted outline sways, and a choice made every
   * frame would make the tags come and go.
   */
  const tagChoice = useRef<{ key: string; envelope: Rect | null; global?: number | null; client?: number | null }>({
    key: "",
    envelope: null,
  });
  const tagApplied = useRef("");
  /** The card's own width and the text it was measured with. */
  const cardWidth = useRef({ content: "", width: 0 });
  const { invalidate, gl } = useThree();
  const { alongRung, easeMorph, isNoticeable, palette, rungBar, stepMorph, strandPoints, HELIX } = geometry;
  // The intro grows the bars once, whenever the scene first appears.
  const intro = useRef({ elapsed: 0, grow: 0 });
  const targetMorph: 0 | 1 = morphs && view === "client" ? 1 : 0;

  const tones = useMemo<Tones>(
    () => ({
      neutral: new THREE.Color(palette.neutral),
      lit: new THREE.Color(palette.lit),
      raise: new THREE.Color(palette.raise),
      lower: new THREE.Color(palette.lower),
      node: new THREE.Color(palette.node),
      fog: new THREE.Color(palette.fog),
    }),
    [palette],
  );
  const barMaterial = useMemo(() => selfLitMaterial(), []);
  const nodeMaterial = useMemo(() => selfLitMaterial(), []);
  useEffect(
    () => () => {
      barMaterial.dispose();
      nodeMaterial.dispose();
    },
    [barMaterial, nodeMaterial],
  );

  const indexOf = useMemo(() => new Map(rungs.map((rung, index) => [rung.feature, index])), [rungs]);
  /** Lit rank per rung in each view, if it is one of the five. */
  const lit = useMemo(() => {
    const globalRank = new Map(litGlobal.map((feature, rank) => [feature, rank]));
    const clientRank = new Map(litClient.map((feature, rank) => [feature, rank]));
    return rungs.map((rung) => ({ global: globalRank.get(rung.feature), client: clientRank.get(rung.feature) }));
  }, [rungs, litGlobal, litClient]);
  const activeRung = activeFeature === null ? undefined : rungs[indexOf.get(activeFeature) ?? -1];

  const tubes = useMemo(
    () =>
      ([0, 1] as const).map((strand) => {
        const curve = new THREE.CatmullRomCurve3(strandPoints(strand, 240).map((point) => new THREE.Vector3(...point)));
        return new THREE.TubeGeometry(curve, 480, STRAND_RADIUS, 8, false);
      }),
    [strandPoints],
  );
  useEffect(() => () => tubes.forEach((geometry) => geometry.dispose()), [tubes]);

  // Hit targets span the whole rung from strand to strand, whatever its bar shows, and never move.
  useLayoutEffect(() => {
    const mesh = hits.current;
    if (mesh) {
      rungs.forEach((rung, index) => {
        placeBar(alongRung, rung, -1, 1, HIT_RADIUS);
        mesh.setMatrixAt(index, DUMMY.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
      mesh.computeBoundingSphere();
    }
    drawn.current.morph = -1;
    invalidate();
    onReady();
  }, [rungs, alongRung, invalidate, onReady]);

  // The idle turn stops while a rung is being read, so it stays under the pointer.
  useEffect(() => {
    holding.current = activeFeature !== null;
    invalidate();
  }, [activeFeature, invalidate]);

  // A new view starts the morph; the frame loop runs it to the end.
  useEffect(() => invalidate(), [targetMorph, invalidate]);

  useEffect(() => {
    const element = gl.domElement;
    function onMove(event: PointerEvent) {
      // Over a tag the helix holds still, so the tag being pointed at does not slide out from under the pointer.
      if (event.target instanceof Element && event.target.closest("[data-helix-tag]")) {
        return;
      }
      const box = element.getBoundingClientRect();
      pointer.current = {
        x: ((event.clientX - box.left) / box.width - 0.5) * 2,
        y: ((event.clientY - box.top) / box.height - 0.5) * 2,
      };
      invalidate();
    }
    window.addEventListener("pointermove", onMove, { passive: true });
    const stopScroll = scroll.on("change", () => invalidate());
    return () => {
      window.removeEventListener("pointermove", onMove);
      stopScroll();
    };
  }, [gl, invalidate, scroll]);

  // Where the hero and its text sit relative to the canvas. They move together on scroll, so only a resize changes this.
  useEffect(() => {
    const hero = heroRef.current;
    const frame = frameRef.current;
    if (!hero || !frame) {
      return;
    }
    function measure() {
      const heroBox = hero!.getBoundingClientRect();
      const canvasBox = frame!.getBoundingClientRect();
      const textBox = textRef.current?.getBoundingClientRect();
      tagChoice.current = { key: "", envelope: null };
      layout.current = {
        ink: textRef.current ? inkOf(textRef.current, canvasBox) : null,
        canvasInHero: { x: canvasBox.left - heroBox.left, y: canvasBox.top - heroBox.top },
        heroWidth: heroBox.width,
        heroDocTop: heroBox.top + window.scrollY,
        heroLeft: heroBox.left,
        text: textBox
          ? {
              left: textBox.left - canvasBox.left,
              top: textBox.top - canvasBox.top,
              right: textBox.right - canvasBox.left,
              bottom: textBox.bottom - canvasBox.top,
            }
          : null,
      };
      invalidate();
    }
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(hero);
    observer.observe(frame);
    if (textRef.current) {
      observer.observe(textRef.current);
    }
    window.addEventListener("resize", measure);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [heroRef, textRef, frameRef, invalidate]);

  // Each tag's size at every width it may wrap within. Measured when the tags or their text change, and once the
  // fonts are in, never per frame.
  useLayoutEffect(() => {
    let live = true;
    function measure() {
      tagSizes.current = tags.map((_, index) => {
        const element = tagsRef.current[index];
        if (!element) {
          return TAG_WIDTHS.map(() => ({ width: Infinity, height: 0 }));
        }
        const line = parseFloat(getComputedStyle(element).lineHeight) || 16;
        const sizes = TAG_WIDTHS.map((width) => {
          element.style.maxWidth = width;
          const box = element.getBoundingClientRect();
          const size = { width: Math.ceil(box.width), height: Math.ceil(box.height) };
          return Math.round(size.height / line) <= TAG_LINES ? size : { ...size, width: Infinity };
        });
        element.style.maxWidth = "";
        return sizes;
      });
      // The frame loop picks each view's width again and sets it on the tags.
      tagApplied.current = "";
      tagChoice.current = { key: "", envelope: null };
      invalidate();
    }
    measure();
    void document.fonts?.ready.then(() => live && measure());
    return () => {
      live = false;
    };
  }, [tags, tagsRef, invalidate]);

  // Leaving the page while a rung is hovered must not leave the pointer cursor behind.
  useEffect(
    () => () => {
      document.body.style.cursor = "";
    },
    [],
  );

  /**
   * Bars, nodes and the tips the tags hang from, for one morph value and one
   * step of the intro, which scales every bar from the axis. Runs only when one
   * of those or the active rung changed.
   */
  function draw(t: number, growth: number) {
    const barMesh = bars.current;
    const nodeMesh = nodes.current;
    if (!barMesh || !nodeMesh) {
      return;
    }
    let node = 0;
    rungs.forEach((rung, index) => {
      const full = rungBar(rung, t);
      const bar = { from: full.from * growth, to: full.to * growth, tip: full.tip * growth };
      const active = rung.feature === activeFeature;
      const focus = active ? "active" : activeFeature === null ? "none" : "other";
      const weight = lit[index]!;
      const noticeable = isNoticeable(rung);
      // One thickness for every bar, the active one included: length is the only encoding.
      placeBar(alongRung, rung, bar.from, bar.to, BAR_RADIUS);
      barMesh.setMatrixAt(index, DUMMY.matrix);
      barMesh.setColorAt(index, toneOf(rung, noticeable, t, weight.global !== undefined ? 1 : 0, focus, tones, TINT));
      if (active) {
        activeTip.current = bar.tip;
      }

      // A node at the tip of each lit bar, growing in as its view comes in: white in the global view, and in the
      // client view the tone of the rung's direction.
      for (const [rank, scale, tone] of [
        [weight.global, 1 - t, tones.node],
        [weight.client, t, noticeable && rung.clientLength !== null ? (rung.clientLength >= 0 ? tones.raise : tones.lower) : tones.node],
      ] as const) {
        if (rank === undefined) {
          continue;
        }
        DUMMY.position.set(...alongRung(rung, bar.tip));
        DUMMY.quaternion.identity();
        DUMMY.scale.setScalar(NODE_RADIUS * Math.max(0.001, scale) * (active ? 1.3 : 1));
        DUMMY.updateMatrix();
        nodeMesh.setMatrixAt(node, DUMMY.matrix);
        nodeMesh.setColorAt(node, tone);
        node += 1;
      }
    });
    nodeMesh.count = node;
    barMesh.instanceMatrix.needsUpdate = true;
    for (const mesh of [barMesh, nodeMesh]) {
      if (mesh.instanceColor) {
        mesh.instanceColor.needsUpdate = true;
      }
    }
    nodeMesh.instanceMatrix.needsUpdate = true;

    tags.forEach((tag, index) => {
      const rung = rungs[indexOf.get(tag.feature) ?? -1];
      tagTip.current[index] = rung ? rungBar(rung, t).tip * growth : 0;
    });
  }

  useFrame((state, rawDelta) => {
    const root = group.current;
    if (!root) {
      return;
    }
    // A demand frame loop can hand over a long first delta; the timed motions count at most a frame's worth at a time.
    const delta = Math.min(rawDelta, 1 / 30);
    const progress = scroll.get();
    const target = {
      turn: pointer.current.x * 0.4 + progress * 2.4,
      // Held to the canvas's own range, which is the range the tags' room is measured over.
      tilt: 0.12 + Math.min(1, Math.max(-1, pointer.current.y)) * 0.1,
    };
    const ease = 1 - Math.exp(-rawDelta * 3.2);
    const now = current.current;
    now.turn += (target.turn - now.turn) * ease;
    now.tilt += (target.tilt - now.tilt) * ease;
    morphClock.current = stepMorph(morphClock.current, targetMorph, delta);
    const morph = easeMorph(morphClock.current);

    const turning = progress < 0.95 && !holding.current && document.visibilityState === "visible";
    if (turning) {
      spin.current += rawDelta * IDLE_SPEED;
    }
    root.rotation.set(now.tilt, now.turn + spin.current, -0.16);

    const growing = intro.current.grow < 1;
    if (growing) {
      intro.current.elapsed += delta;
      const x = Math.min(1, intro.current.elapsed / INTRO_SECONDS);
      intro.current.grow = 1 - (1 - x) ** 3;
    }
    const growth = intro.current.grow;
    if (morph !== drawn.current.morph || growth !== drawn.current.grow || activeFeature !== drawn.current.active) {
      draw(morph, growth);
      drawn.current = { morph, grow: growth, active: activeFeature };
    }
    const { camera, size } = state;

    // The helix outline on screen, from points around both ends of its cylinder.
    const outlineNow = () => {
      root.updateMatrixWorld();
      const outline: Point[] = [];
      for (const y of [-HELIX.height / 2, HELIX.height / 2]) {
        for (let index = 0; index < OUTLINE_SAMPLES; index += 1) {
          const angle = (index / OUTLINE_SAMPLES) * Math.PI * 2;
          outline.push(toScreen(root, [Math.cos(angle) * HELIX.radius, y, Math.sin(angle) * HELIX.radius], camera, size));
        }
      }
      return grow(boundsOf(outline), NODE_ROOM);
    };
    // Once per window size: the outline over every turn and every tilt the pointer can give, which the tags' layout
    // is chosen against.
    const choice = tagChoice.current;
    const key = `${size.width}x${size.height}`;
    if (choice.key !== key || choice.envelope === null) {
      const turn = root.rotation.y;
      const tilt = root.rotation.x;
      let envelope: Rect | null = null;
      for (const poseTilt of [0.02, 0.07, 0.12, 0.17, 0.22]) {
        for (let step = 0; step < 16; step += 1) {
          root.rotation.x = poseTilt;
          root.rotation.y = (step / 16) * Math.PI * 2;
          const pose = outlineNow();
          envelope = envelope ? union(envelope, pose) : pose;
        }
      }
      root.rotation.x = tilt;
      root.rotation.y = turn;
      tagChoice.current = { key, envelope };
    }
    const helix = outlineNow();

    // What of the canvas is on screen below the header, and the hero around it: the tags and the card stay inside.
    const measured = layout.current;
    const visibleTop = measured ? window.scrollY - measured.heroDocTop : 0;
    const bounds: Rect = measured
      ? {
          left: -measured.canvasInHero.x + EDGE,
          right: measured.heroWidth - measured.canvasInHero.x - EDGE,
          top: Math.max(0, visibleTop + HEADER_CLEARANCE - measured.canvasInHero.y),
          bottom: Math.min(size.height, visibleTop + window.innerHeight - EDGE - measured.canvasInHero.y),
        }
      : { left: 0, top: 0, right: size.width, bottom: size.height };

    // The tags of the view on show, in one column beside the helix, each joined to its node by a leader and ending
    // where it starts. Tags on the far side keep full strength: the leader shows which node they name. The active
    // rung's tag stays, drawn brighter.
    const onShow: View = morph >= 0.5 ? "client" : "global";
    const shown = tags.map((tag, index) => ({ tag, index })).filter(({ tag }) => tag.view === onShow);
    const tipPoints = shown.map(({ tag, index }) => {
      const rung = rungs[indexOf.get(tag.feature) ?? -1]!;
      return toScreen(root, alongRung(rung, tagTip.current[index] ?? 0), camera, size);
    });
    const layouts = TAG_WIDTHS.map((_, width) => shown.map(({ index }) => tagSizes.current[index]?.[width] ?? { width: 0, height: 0 }));
    if (tagChoice.current[onShow] === undefined) {
      tagChoice.current[onShow] = placeTags({
        nodes: tipPoints,
        helix: tagChoice.current.envelope!,
        bounds,
        side: TAG_SIDE,
        layouts,
        text: measured?.ink ?? null,
      }).layout;
    }
    const chosen = tagChoice.current[onShow] ?? null;
    // The choice already kept the text clear against every pose of the helix, so placing does not ask again: the
    // view's tags never vanish part-way through a turn.
    const column = chosen === null ? null : placeTags({ nodes: tipPoints, helix, bounds, side: TAG_SIDE, layouts: [layouts[chosen]!] });
    const applied = `${onShow}:${chosen}`;
    if (chosen !== null && tagApplied.current !== applied) {
      tagApplied.current = applied;
      for (const { index } of shown) {
        const element = tagsRef.current[index];
        if (element) {
          element.style.maxWidth = TAG_WIDTHS[chosen]!;
        }
      }
    }
    const silhouette = column && shown.length > 0 ? union(helix, grow(column.column, 4)) : helix;
    const placedAt = new Map(column ? shown.map(({ index }, order) => [index, order]) : []);
    tags.forEach((tag, index) => {
      const element = tagsRef.current[index];
      const leader = tagLeadersRef.current[index];
      const order = placedAt.get(index);
      const visible = order !== undefined;
      const active = visible && tag.feature === activeFeature;
      if (element) {
        if (visible) {
          const at = column!.tags[order]!;
          const x = TAG_SIDE === "left" ? at.rect.right : at.rect.left;
          const shift = TAG_SIDE === "left" ? "-100%" : "0";
          element.style.transform = `translate(${x.toFixed(1)}px, ${at.y.toFixed(1)}px) translate(${shift}, -50%)`;
        }
        element.style.visibility = visible ? "visible" : "hidden";
        if (element.hasAttribute("data-active") !== active) {
          element.toggleAttribute("data-active", active);
        }
      }
      if (leader) {
        if (leader.hasAttribute("data-active") !== active) {
          leader.toggleAttribute("data-active", active);
        }
        if (visible) {
          const at = column!.tags[order]!;
          const tip = tipPoints[order]!;
          leader.setAttribute("x1", at.joint.x.toFixed(1));
          leader.setAttribute("y1", at.joint.y.toFixed(1));
          leader.setAttribute("x2", tip.x.toFixed(1));
          leader.setAttribute("y2", tip.y.toFixed(1));
        }
        leader.style.visibility = visible ? "visible" : "hidden";
      }
    });

    // The card, in the free space beside the helix and its tags, joined to the rung's tip by a leader.
    let cardMoving = false;
    const cardElement = cardRef.current;
    const leader = leaderRef.current;
    if (activeRung && cardElement && measured) {
      const anchor = toScreen(root, alongRung(activeRung, activeTip.current), camera, size);
      tipRef.current = { x: anchor.x + measured.canvasInHero.x, y: anchor.y + measured.canvasInHero.y };
      // The card's own width, measured without any narrowing whenever its text changes.
      const content = cardElement.textContent ?? "";
      if (cardWidth.current.content !== content) {
        cardElement.style.width = "";
        cardWidth.current = { content, width: cardElement.offsetWidth };
      }
      const place = placeCard({
        anchor,
        silhouette,
        text: measured.text,
        bounds,
        size: { width: cardWidth.current.width, height: cardElement.offsetHeight },
        previous: card.current?.side,
      });
      const width = place.width < cardWidth.current.width ? `${Math.floor(place.width)}px` : "";
      if (cardElement.style.width !== width) {
        cardElement.style.width = width;
        // Narrower means taller: place it again on the next frame with its new height.
        cardMoving = true;
      }
      const now = card.current;
      if (!now) {
        card.current = { x: place.x, y: place.y, jx: place.joint.x, jy: place.joint.y, side: place.side, feature: activeRung.feature };
      } else {
        const follow = 1 - Math.exp(-rawDelta * 18);
        now.x += (place.x - now.x) * follow;
        now.y += (place.y - now.y) * follow;
        now.jx += (place.joint.x - now.jx) * follow;
        now.jy += (place.joint.y - now.jy) * follow;
        now.side = place.side;
        now.feature = activeRung.feature;
        cardMoving = Math.abs(place.x - now.x) + Math.abs(place.y - now.y) > 0.5;
      }
      const at = card.current!;
      cardElement.style.transform = `translate(${at.x.toFixed(1)}px, ${at.y.toFixed(1)}px)`;
      cardElement.style.visibility = "visible";
      if (leader) {
        leader.setAttribute("x1", anchor.x.toFixed(1));
        leader.setAttribute("y1", anchor.y.toFixed(1));
        leader.setAttribute("x2", at.jx.toFixed(1));
        leader.setAttribute("y2", at.jy.toFixed(1));
        leader.style.visibility = "visible";
      }
    } else {
      card.current = null;
      tipRef.current = null;
      if (leader) {
        leader.style.visibility = "hidden";
      }
    }

    // Test hook: the helix outline with its tags, in viewport pixels.
    const frame = frameRef.current;
    if (frame && measured) {
      const left = measured.heroLeft + measured.canvasInHero.x;
      const top = measured.heroDocTop - window.scrollY + measured.canvasInHero.y;
      const text = [silhouette.left + left, silhouette.top + top, silhouette.right + left, silhouette.bottom + top]
        .map(Math.round)
        .join(",");
      if (text !== boundsText.current) {
        boundsText.current = text;
        frame.dataset.helixBounds = text;
      }
      const tip = tipRef.current;
      const tipText = tip ? `${Math.round(tip.x + measured.heroLeft)},${Math.round(tip.y + measured.heroDocTop - window.scrollY)}` : "";
      if (frame.dataset.helixTip !== tipText) {
        frame.dataset.helixTip = tipText;
      }
    }

    // Keep rendering only while something moves.
    const settling = Math.abs(target.turn - now.turn) + Math.abs(target.tilt - now.tilt) > 0.0015 || morphClock.current !== targetMorph;
    if (turning || settling || cardMoving || growing) {
      state.invalidate();
    }
  });

  function featureAt(event: ThreeEvent<PointerEvent | MouseEvent>): string | null {
    const index = event.instanceId;
    return index === undefined ? null : (rungs[index]?.feature ?? null);
  }

  return (
    <group ref={group} scale={0.6}>
      {/* Quiet and darker than the rungs, so the rungs carry the picture. */}
      {tubes.map((geometry, index) => (
        <mesh key={index} geometry={geometry} frustumCulled={false} raycast={() => null}>
          <meshStandardMaterial color={palette.strand} roughness={0.85} metalness={0} />
        </mesh>
      ))}

      {/* All 88 bars in one draw call. Length from the axis is the only encoding. */}
      <instancedMesh ref={bars} args={[undefined, barMaterial, rungs.length]} frustumCulled={false} raycast={() => null}>
        <cylinderGeometry args={[1, 1, 1, 12, 1]} />
      </instancedMesh>

      {/* Lit nodes: the global five and the client five, each scaled by how far its view has come in. */}
      <instancedMesh ref={nodes} args={[undefined, nodeMaterial, rungs.length * 2]} frustumCulled={false} raycast={() => null}>
        <sphereGeometry args={[1, 24, 16]} />
      </instancedMesh>

      {/* Invisible, so never drawn; the pointer finds a rung by its instance id. */}
      <instancedMesh
        ref={hits}
        args={[undefined, undefined, rungs.length]}
        visible={false}
        onPointerMove={(event) => {
          event.stopPropagation();
          const feature = featureAt(event);
          if (feature !== activeFeature) {
            onHover(feature);
          }
          document.body.style.cursor = "pointer";
        }}
        onPointerOut={() => {
          onHover(null);
          document.body.style.cursor = "";
        }}
        onClick={(event) => {
          event.stopPropagation();
          const feature = featureAt(event);
          if (feature) {
            onSelect(feature);
          }
        }}
      >
        <cylinderGeometry args={[1, 1, 1, 6, 1]} />
      </instancedMesh>
    </group>
  );
}

/** Renders only while the picture is on screen and the tab is visible. */
function useOnScreen(target: RefObject<HTMLElement | null>): boolean {
  const [onScreen, setOnScreen] = useState(true);
  useEffect(() => {
    const element = target.current;
    if (!element) {
      return;
    }
    let intersecting = true;
    const update = () => setOnScreen(intersecting && document.visibilityState === "visible");
    const observer = new IntersectionObserver(([entry]) => {
      intersecting = entry?.isIntersecting ?? true;
      update();
    });
    observer.observe(element);
    document.addEventListener("visibilitychange", update);
    return () => {
      observer.disconnect();
      document.removeEventListener("visibilitychange", update);
    };
  }, [target]);
  return onScreen;
}

export default function HelixScene({ onContextLost, cardFor, labelOf, ...props }: HelixSceneProps) {
  const [dpr] = useState<[number, number]>([1, 1.5]);
  const frame = useRef<HTMLDivElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const leader = useRef<SVGLineElement>(null);
  const tagElements = useRef<(HTMLSpanElement | null)[]>([]);
  const tagLeaders = useRef<(SVGLineElement | null)[]>([]);
  const onScreen = useOnScreen(frame);
  const { litGlobal, litClient, morphs, activeFeature, geometry, onHover, onSelect } = props;
  const { palette } = geometry;
  /** One tag per lit position: the global five, then the client five. */
  const tags = useMemo<Tag[]>(
    () => [
      ...litGlobal.map((feature, rank) => ({ feature, rank, view: "global" as const, name: labelOf(feature) })),
      ...(morphs ? litClient.map((feature, rank) => ({ feature, rank, view: "client" as const, name: labelOf(feature) })) : []),
    ],
    [litGlobal, litClient, morphs, labelOf],
  );
  const activeCard = activeFeature === null ? null : cardFor(activeFeature);

  return (
    <div ref={frame} className="relative h-full w-full">
      <Canvas
        frameloop={onScreen ? "demand" : "never"}
        dpr={dpr}
        camera={{ position: [0, 0, CAMERA_Z], fov: 34 }}
        gl={{ antialias: true, alpha: true, powerPreference: "high-performance" }}
        style={{ touchAction: "pan-y" }}
        onCreated={({ gl }) => {
          gl.domElement.addEventListener("webglcontextlost", onContextLost, { once: true });
        }}
      >
        <fog attach="fog" args={[palette.fog, CAMERA_Z - 0.7, CAMERA_Z + 2.1]} />
        {/* A key light from the upper right gives the strands and nodes their shading; a hemisphere of warm white
            above and the hero's dark green below fills the shadow side without tinting the helix green, and a
            weak ambient keeps the far side from going black. */}
        <ambientLight intensity={0.3} />
        <hemisphereLight args={[palette.hemisphereSky, palette.hemisphereGround, 0.6]} />
        <directionalLight position={[3, 5, 8]} intensity={1.5} color={palette.keyLight} />
        <directionalLight position={[-6, -2, -4]} intensity={0.3} color={palette.rimLight} />
        <Helix {...props} tags={tags} frameRef={frame} cardRef={card} leaderRef={leader} tagsRef={tagElements} tagLeadersRef={tagLeaders} />
      </Canvas>

      {/* Labels in canvas pixels, moved by the frame loop. The card may reach past the canvas into the free part of the
          hero. Only the tags take the pointer. */}
      <div className="pointer-events-none absolute inset-0 overflow-visible">
        <svg aria-hidden="true" className="absolute top-0 left-0 overflow-visible" width="1" height="1">
          {tags.map((tag, index) => (
            <line
              key={`${tag.view}-${tag.feature}`}
              ref={(element) => {
                tagLeaders.current[index] = element;
              }}
              className="stroke-sage/50 data-[active]:stroke-paper/90"
              strokeWidth="1"
              style={{ visibility: "hidden" }}
            />
          ))}
          <line ref={leader} className="stroke-sage/60" strokeWidth="1" style={{ visibility: "hidden" }} />
        </svg>
        {/* Each tag acts for its rung: hovering it reads the rung, clicking opens the rung's panel. They stay hidden
            from assistive technology and out of the tab order on purpose: the slider before the canvas and the list
            of all inputs already give the keyboard and screen readers every rung, in the same order. */}
        {tags.map((tag, index) => (
          <span
            key={`${tag.view}-${tag.feature}`}
            ref={(element) => {
              tagElements.current[index] = element;
            }}
            aria-hidden="true"
            data-helix-tag={tag.view}
            data-helix-tag-feature={tag.feature}
            className="group/tag pointer-events-auto absolute top-0 left-0 w-max cursor-pointer text-right text-xs leading-snug"
            style={{ visibility: "hidden" }}
            onPointerEnter={() => onHover(tag.feature)}
            onPointerLeave={() => onHover(null)}
            onClick={() => onSelect(tag.feature)}
          >
            <span className="tabular text-sage group-data-[active]/tag:text-paper mr-1.5">{String(tag.rank + 1).padStart(2, "0")}</span>
            <span className="text-paper/85 group-data-[active]/tag:text-paper">{tag.name}</span>
          </span>
        ))}
        {activeFeature && activeCard && (
          <div
            key={activeFeature}
            ref={card}
            data-helix-label={activeFeature}
            className="tabular bg-ink-deep/90 border-paper/15 absolute top-0 left-0 w-max max-w-[15rem] animate-[fade-in_180ms_ease-out] rounded-xl border px-3 py-2"
            style={{ visibility: "hidden" }}
          >
            <span className="text-sage block text-[0.6875rem] tracking-[0.14em] uppercase">{activeCard.rank}</span>
            <span className="text-paper block text-sm font-medium">{activeCard.name}</span>
            {activeCard.lines.map((line) => (
              <span key={line} className="text-paper/75 block text-xs">
                {line}
              </span>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
