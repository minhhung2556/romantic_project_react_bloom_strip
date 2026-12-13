/** Room before the first photo, so the loop always has neighbours on both sides. */
export const EDGE = 400;

/** Repeatable pseudo-random number in [0, 1) for a photo. */
export function rand(i: number, salt: number): number {
  const x = Math.sin(i * 127.1 + salt * 311.7) * 43758.5453;
  return x - Math.floor(x);
}

/** Remainder that is never negative. */
export function mod(a: number, n: number): number {
  return ((a % n) + n) % n;
}

/** Fixed per photo, so the bloom always opens the same way. */
export interface Seed {
  /** Vertical direction and reach, in [-1, -0.35] or [0.35, 1]. */
  ry: number;
  /** Horizontal drift, in [-1, 1). */
  rx: number;
  /** Size of the photo as a fraction of the focused photo, in [0.55, 1). */
  rs: number;
}

export function itemSeed(i: number): Seed {
  return {
    ry: (rand(i, 1) < 0.5 ? -1 : 1) * (0.35 + 0.65 * rand(i, 2)),
    rx: rand(i, 3) * 2 - 1,
    rs: 0.55 + 0.45 * rand(i, 4),
  };
}

/** Place of a photo on the line: its own place moved by whole loops to be nearest `centre`. */
export function wrapLeft(base: number, centre: number, loop: number): number {
  return base - Math.round((base - centre) / loop) * loop;
}

/** Scroll position moved by whole loops into [EDGE, EDGE + loop). */
export function wrapScroll(scroll: number, loop: number): number {
  return EDGE + mod(scroll - EDGE, loop);
}

/** First and last place number (not wrapped) within `margin` of the visible part of the line. */
export function visibleRange(scroll: number, width: number, margin: number, pitch: number): [number, number] {
  return [Math.floor((scroll - margin - EDGE) / pitch), Math.ceil((scroll + width + margin - EDGE) / pitch)];
}

/** How many times the items must repeat so one loop is longer than the visible line. */
export function copiesFor(count: number, pitch: number, width: number, margin: number): number {
  if (count <= 0 || pitch <= 0) return 1;
  return Math.max(1, Math.ceil((width + 2 * margin) / (count * pitch)));
}

export interface BloomMetrics {
  /** Photos closer to the focus than this take part in the bloom. */
  radius: number;
  /** Scale of the focused photo. */
  peak: number;
  /** Furthest a photo flies above or below the line. */
  reachY: number;
}

export function bloomMetrics(width: number, height: number, itemHeight: number, bloomRadius: number, bloomSize: number): BloomMetrics {
  const radius = Math.min(bloomRadius, width * 0.42);
  const big = Math.min(bloomSize, height * 0.36);
  return {
    radius,
    peak: Math.max(1, big / itemHeight),
    reachY: Math.max(0, height / 2 - big * 0.45 - 8),
  };
}

export interface BloomTarget {
  scale: number;
  x: number;
  y: number;
  z: number;
}

/**
 * Where a photo wants to be when it is `d` pixels from the focus. The focused photo stays on
 * the line at full size; its neighbours fly out and get smaller with distance.
 */
export function bloomTarget(d: number, isFocus: boolean, seed: Seed, m: BloomMetrics): BloomTarget {
  const u = m.radius > 0 ? Math.min(1, Math.abs(d) / m.radius) : 1;
  const weight = (1 - u * u) * (1 - u * u);
  const spread = isFocus ? 0 : Math.sin(Math.PI * Math.min(1, u * 1.15));
  return {
    scale: 1 + (m.peak * (isFocus ? 1 : seed.rs) - 1) * weight,
    x: seed.rx * m.radius * 0.35 * spread + Math.sign(d) * m.radius * 0.25 * spread,
    y: seed.ry * m.reachY * spread,
    z: isFocus ? 1000 : Math.round(weight * 100) + 1,
  };
}
