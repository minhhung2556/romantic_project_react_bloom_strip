import { describe, expect, it } from 'vitest';
import { EDGE, bloomMetrics, bloomTarget, copiesFor, itemSeed, mod, rand, visibleRange, wrapLeft, wrapScroll } from '../src/core.js';

describe('rand and mod', () => {
  it('gives the same number in [0, 1) for the same photo', () => {
    for (let i = 0; i < 200; i++) {
      const r = rand(i, 1);
      expect(r).toBeGreaterThanOrEqual(0);
      expect(r).toBeLessThan(1);
      expect(rand(i, 1)).toBe(r);
    }
    expect(rand(3, 1)).not.toBe(rand(3, 2));
  });

  it('never returns a negative remainder', () => {
    expect(mod(-1, 5)).toBe(4);
    expect(mod(-10, 5)).toBe(0);
    expect(mod(7, 5)).toBe(2);
  });
});

describe('itemSeed', () => {
  it('keeps every value inside its range', () => {
    for (let i = 0; i < 500; i++) {
      const seed = itemSeed(i);
      expect(Math.abs(seed.ry)).toBeGreaterThanOrEqual(0.35);
      expect(Math.abs(seed.ry)).toBeLessThanOrEqual(1);
      expect(seed.rx).toBeGreaterThanOrEqual(-1);
      expect(seed.rx).toBeLessThan(1);
      expect(seed.rs).toBeGreaterThanOrEqual(0.55);
      expect(seed.rs).toBeLessThan(1);
    }
  });

  it('sends photos both above and below the line', () => {
    const signs = Array.from({ length: 100 }, (_, i) => Math.sign(itemSeed(i).ry));
    expect(signs.filter((s) => s > 0).length).toBeGreaterThan(20);
    expect(signs.filter((s) => s < 0).length).toBeGreaterThan(20);
  });
});

describe('wrapping', () => {
  it('moves a photo by whole loops to be nearest the centre', () => {
    expect(wrapLeft(400, 500, 2800)).toBe(400);
    expect(wrapLeft(400, 3000, 2800)).toBe(3200);
    expect(wrapLeft(3100, 450, 2800)).toBe(300);
  });

  it('keeps the scroll position inside one loop', () => {
    expect(wrapScroll(EDGE, 1000)).toBe(EDGE);
    expect(wrapScroll(EDGE - 10, 1000)).toBe(EDGE + 990);
    expect(wrapScroll(EDGE + 1000, 1000)).toBe(EDGE);
    expect(wrapScroll(EDGE + 2350, 1000)).toBe(EDGE + 350);
  });
});

describe('visibleRange', () => {
  it('covers the visible part plus the margin on both sides', () => {
    expect(visibleRange(EDGE, 1000, 400, 28)).toEqual([Math.floor(-400 / 28), Math.ceil(1400 / 28)]);
  });

  it('follows the scroll position', () => {
    const [from, to] = visibleRange(EDGE + 2800, 1000, 0, 28);
    expect(from).toBe(100);
    expect(to).toBe(136);
  });
});

describe('copiesFor', () => {
  it('needs one copy when the loop is longer than the visible line', () => {
    expect(copiesFor(500, 28, 1000, 400)).toBe(1);
  });

  it('repeats a short list until the loop covers the line and both margins', () => {
    expect(copiesFor(5, 28, 1000, 400)).toBe(13);
    expect(5 * 28 * 13).toBeGreaterThanOrEqual(1800);
  });

  it('survives an empty list', () => {
    expect(copiesFor(0, 28, 1000, 400)).toBe(1);
  });
});

describe('bloomMetrics', () => {
  it('uses the given size on a large strip', () => {
    const m = bloomMetrics(1600, 800, 16, 190, 190);
    expect(m.radius).toBe(190);
    expect(m.peak).toBeCloseTo(190 / 16);
    expect(m.reachY).toBeCloseTo(400 - 190 * 0.45 - 8);
  });

  it('caps the bloom on a small strip', () => {
    const m = bloomMetrics(320, 300, 16, 190, 190);
    expect(m.radius).toBeCloseTo(320 * 0.42);
    expect(m.peak).toBeCloseTo((300 * 0.36) / 16);
  });

  it('never shrinks the focused photo', () => {
    expect(bloomMetrics(1000, 20, 16, 190, 190).peak).toBe(1);
  });
});

describe('bloomTarget', () => {
  const m = bloomMetrics(1600, 800, 16, 190, 190);
  const seed = { ry: -0.8, rx: 0.5, rs: 0.7 };

  it('keeps the focused photo on the line at full size and on top', () => {
    const t = bloomTarget(0, true, seed, m);
    expect(t.scale).toBeCloseTo(m.peak);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(0);
    expect(t.z).toBe(1000);
  });

  it('sends a neighbour off the line, smaller than the focus', () => {
    const t = bloomTarget(84, false, seed, m);
    expect(t.scale).toBeGreaterThan(1);
    expect(t.scale).toBeLessThan(m.peak);
    expect(t.y).toBeLessThan(0);
    expect(Math.abs(t.y)).toBeLessThanOrEqual(m.reachY);
    expect(t.z).toBeLessThan(1000);
  });

  it('pushes neighbours away from the focus on their own side', () => {
    const still = { ry: 1, rx: 0, rs: 1 };
    expect(bloomTarget(84, false, still, m).x).toBeGreaterThan(0);
    expect(bloomTarget(-84, false, still, m).x).toBeLessThan(0);
  });

  it('leaves photos at the edge of the bloom alone', () => {
    const t = bloomTarget(190, false, seed, m);
    expect(t.scale).toBeCloseTo(1);
    expect(t.x).toBeCloseTo(0);
    expect(t.y).toBeCloseTo(0);
  });

  it('does nothing when the strip has no width', () => {
    const t = bloomTarget(10, false, seed, bloomMetrics(0, 0, 16, 190, 190));
    expect(t.scale).toBe(1);
  });
});
