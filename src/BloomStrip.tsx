'use client';

import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react';
import type { CSSProperties, KeyboardEvent, ReactNode } from 'react';
import { EDGE, bloomMetrics, bloomTarget, copiesFor, itemSeed, mod, visibleRange, wrapLeft, wrapScroll } from './core.js';
import type { Seed } from './core.js';

export interface BloomStripItem {
  /** Stable, unique key of the item. */
  id: string | number;
  /** Photo address. It is requested only when the photo comes near the visible part of the strip. */
  src?: string;
  /** Text alternative of the photo. */
  alt?: string;
  /** Accessible name of the item. */
  label?: string;
  /** Makes the item a link. Without `onOpen`, opening the item navigates to this address. */
  href?: string;
}

export interface BloomStripHandle {
  /** Brings an item to the middle of the strip, by the shortest way round the loop. */
  goTo(index: number): void;
  /** Moves the focus by `delta` items; negative values go back. */
  step(delta: number): void;
}

export interface BloomStripProps {
  /** Items of the strip, in order. The strip loops, so the first item follows the last. */
  items: readonly BloomStripItem[];
  /** Called when the focused item is opened: a click, a tap on the focused photo, or Enter. */
  onOpen?: (item: BloomStripItem, index: number) => void;
  /** Called when the focused item changes. `null` and `-1` mean no item. */
  onFocusChange?: (item: BloomStripItem | null, index: number) => void;
  /** Width of a photo at rest, in pixels. */
  itemWidth?: number;
  /** Height of a photo at rest, in pixels. */
  itemHeight?: number;
  /** Space between two photos at rest, in pixels. */
  gap?: number;
  /** Pixels per second while the strip runs by itself. Negative values run the other way, `0` stands still. */
  speed?: number;
  /** Stops the strip from running by itself. The bloom keeps working. */
  paused?: boolean;
  /** How long the strip waits after a touch, a key or `goTo` before running again, in milliseconds. */
  resumeDelay?: number;
  /** Photos closer to the focus than this bloom, in pixels. Capped at 42% of the strip width. */
  bloomRadius?: number;
  /** Height of the focused photo, in pixels. Capped at 36% of the strip height. */
  bloomSize?: number;
  /** Photos are requested this far outside the visible part of the strip, in pixels. */
  loadMargin?: number;
  /** Lets a vertical mouse wheel scroll the strip while the pointer is over it. */
  wheelScroll?: boolean;
  /** A badge that follows the mouse and replaces the cursor, for example a round "Open" label. */
  cursor?: ReactNode;
  /** Builds the content of an item. The default is the photo in `item.src`. */
  renderItem?: (item: BloomStripItem, index: number) => ReactNode;
  className?: string;
  style?: CSSProperties;
  /** Accessible name of the strip. */
  'aria-label'?: string;
}

const STYLES = `
.rbs{position:relative;width:100%;height:100%}
.rbs-scroll{position:relative;width:100%;height:100%;overflow-x:auto;overflow-y:hidden;scrollbar-width:none;overscroll-behavior-x:contain;cursor:pointer}
.rbs-scroll::-webkit-scrollbar{display:none}
.rbs-scroll:focus-visible{outline-offset:-2px}
.rbs-track{position:relative;height:100%}
.rbs-item{position:absolute;top:50%;display:block;transform:translate(-50%,-50%);background:var(--rbs-item-background,rgba(127,127,127,.16));user-select:none;-webkit-user-select:none;-webkit-touch-callout:none}
.rbs-item[data-focused]{box-shadow:var(--rbs-focus-shadow,0 0 0 .08px rgba(255,255,255,.9),0 1px 3px rgba(0,0,0,.6))}
.rbs-item img{display:block;width:100%;height:100%;max-width:none;object-fit:cover}
.rbs-cursor{position:absolute;left:0;top:0;z-index:2000;display:none;pointer-events:none}
@media (hover:hover) and (pointer:fine){.rbs[data-cursor] .rbs-scroll{cursor:none}.rbs-cursor[data-on]{display:block}}
`;

const NONE: ReadonlySet<number> = new Set();

interface Part extends Seed {
  el: HTMLElement;
  left: number;
  /** Current, eased values. */
  s: number;
  dx: number;
  dy: number;
}

interface Engine {
  goTo(index: number): void;
  step(delta: number): void;
  open(): void;
}

function media(query: string): boolean {
  return typeof window.matchMedia === 'function' && window.matchMedia(query).matches;
}

function hasKeyboardFocus(el: Element): boolean {
  try {
    return el.matches(':focus-visible');
  } catch {
    return false;
  }
}

/**
 * One endless line of tiny photos that runs by itself and loops. Photos near the pointer, or
 * near the middle when no mouse is over the strip, bloom into a loose cluster of large photos.
 * The largest one, on the line, is the focused item.
 */
export const BloomStrip = forwardRef<BloomStripHandle, BloomStripProps>(function BloomStrip(props, ref) {
  const {
    items,
    itemWidth = 24,
    itemHeight = 16,
    gap = 4,
    cursor,
    renderItem,
    className,
    style,
    'aria-label': ariaLabel,
  } = props;

  const count = items.length;
  const pitch = Math.max(1, itemWidth + gap);
  const scrollRef = useRef<HTMLDivElement>(null);
  const cursorRef = useRef<HTMLSpanElement>(null);
  const engine = useRef<Engine | null>(null);
  const latest = useRef(props);
  const position = useRef(EDGE);
  const focusedIndex = useRef(-1);
  const loadedRef = useRef<ReadonlySet<number>>(NONE);
  // Places on the line whose content is mounted. A place keeps its content once it has it.
  const [loaded, setLoaded] = useState<ReadonlySet<number>>(NONE);
  // Short lists are repeated so that one loop is always longer than the visible line.
  const [copies, setCopies] = useState(1);

  useEffect(() => {
    latest.current = props;
  });

  useImperativeHandle(ref, () => ({
    goTo: (index) => engine.current?.goTo(index),
    step: (delta) => engine.current?.step(delta),
  }), []);

  useEffect(() => {
    const scroller = scrollRef.current;
    if (!scroller || count === 0) return;
    const track = scroller.firstElementChild as HTMLElement;
    const els = Array.from(track.children) as HTMLElement[];
    const slots = count * copies;
    if (els.length !== slots) return;

    const still = media('(prefers-reduced-motion: reduce)');
    const loop = slots * pitch;
    const itemLoop = count * pitch;
    const parts: Part[] = els.map((el, i) => ({ el, left: EDGE + i * pitch, ...itemSeed(i), s: 1, dx: 0, dy: 0 }));
    let pointerX: number | null = null; // in line coordinates; null = the middle is the focus
    let inside = false; // a mouse is over the strip
    let restUntil = 0;
    let frame = 0;
    let lastTime = 0;
    let pos = wrapScroll(position.current, loop); // exact scroll position; the browser may round its own
    let lastScroll = pos;
    let focusPlace = 0; // place number of the focus, not wrapped
    let focusedSlot = -1;
    let active = new Set<number>();

    // Photos near both ends are drawn one loop further on or back, whichever is nearer the screen.
    function place(all: boolean) {
      const width = scroller!.clientWidth;
      const centre = scroller!.scrollLeft + width / 2;
      const margin = latest.current.loadMargin ?? 400;
      const edge = Math.min(slots, Math.ceil((width + 2 * margin) / pitch) + 2);
      const fix = (i: number, wrap: boolean) => {
        const part = parts[i]!;
        const base = EDGE + i * pitch;
        const left = wrap ? wrapLeft(base, centre, loop) : base;
        if (left !== part.left || all) {
          part.left = left;
          part.el.style.left = `${left}px`;
        }
      };
      for (let i = 0; i < edge; i++) fix(i, true);
      for (let i = Math.max(edge, slots - edge); i < slots; i++) fix(i, true);
      // Photos in the middle of the loop never leave their own place.
      if (all) for (let i = edge; i < slots - edge; i++) fix(i, false);
    }

    function loadVisible() {
      const [from, to] = visibleRange(scroller!.scrollLeft, scroller!.clientWidth, latest.current.loadMargin ?? 400, pitch);
      let next: Set<number> | null = null;
      for (let k = from; k <= to; k++) {
        const slot = mod(k, slots);
        if (!loadedRef.current.has(slot) && !next?.has(slot)) (next ??= new Set(loadedRef.current)).add(slot);
      }
      if (next) {
        loadedRef.current = next;
        setLoaded(next);
      }
    }

    function setFocus(slot: number) {
      if (slot === focusedSlot) return;
      if (focusedSlot >= 0) parts[focusedSlot]?.el.removeAttribute('data-focused');
      if (slot >= 0) parts[slot]!.el.setAttribute('data-focused', '');
      focusedSlot = slot;
      const index = slot >= 0 ? slot % count : -1;
      if (index === focusedIndex.current) return;
      focusedIndex.current = index;
      latest.current.onFocusChange?.(index >= 0 ? (latest.current.items[index] ?? null) : null, index);
    }

    function draw() {
      const width = scroller!.clientWidth;
      const height = scroller!.clientHeight;
      const p = latest.current;
      const x = pointerX ?? scroller!.scrollLeft + width / 2;
      const metrics = bloomMetrics(width, height, p.itemHeight ?? 16, p.bloomRadius ?? 190, p.bloomSize ?? 190);
      focusPlace = Math.round((x - EDGE) / pitch);
      const targets = new Map<number, { d: number; isFocus: boolean }>();
      const from = Math.floor((x - metrics.radius - EDGE) / pitch);
      const to = Math.ceil((x + metrics.radius - EDGE) / pitch);
      for (let k = from; k <= to; k++) targets.set(mod(k, slots), { d: EDGE + k * pitch - x, isFocus: k === focusPlace });
      setFocus(mod(focusPlace, slots));
      const next = new Set<number>();
      for (const i of new Set([...active, ...targets.keys()])) {
        const part = parts[i]!;
        const target = targets.get(i);
        let ts = 1;
        let tx = 0;
        let ty = 0;
        if (target) {
          const t = bloomTarget(target.d, target.isFocus, part, metrics);
          ts = t.scale;
          tx = t.x;
          ty = t.y;
          part.el.style.zIndex = String(t.z);
        }
        const ease = still ? 1 : 0.16;
        part.s += (ts - part.s) * ease;
        part.dx += (tx - part.dx) * ease;
        part.dy += (ty - part.dy) * ease;
        const settled = Math.abs(ts - part.s) < 0.01 && Math.abs(tx - part.dx) < 0.3 && Math.abs(ty - part.dy) < 0.3;
        if (settled) {
          part.s = ts;
          part.dx = tx;
          part.dy = ty;
        }
        if (settled && ts === 1) {
          part.el.style.transform = '';
          part.el.style.zIndex = '';
        } else {
          part.el.style.transform = `translate(-50%, -50%) translate(${part.dx.toFixed(1)}px, ${part.dy.toFixed(1)}px) scale(${part.s.toFixed(3)})`;
          next.add(i);
        }
      }
      active = next;
    }

    // Called after every change of the scroll position, by the browser or by the strip itself.
    function sync() {
      let s = scroller!.scrollLeft;
      // The line has no end: past either end it jumps one whole loop, which looks the same.
      if (s > EDGE + loop) s -= loop;
      else if (s < EDGE) s += loop;
      if (s !== scroller!.scrollLeft) {
        scroller!.scrollLeft = s;
        pos = s;
      }
      if (Math.abs(s - pos) > 2) {
        // Moved by the visitor: follow, and wait a moment before running again.
        pos = s;
        rest();
      }
      // Keep the bloom under a resting mouse pointer while the line moves.
      if (pointerX !== null) pointerX += s - lastScroll;
      lastScroll = s;
      position.current = pos;
      place(false);
      loadVisible();
    }

    function tick() {
      frame = requestAnimationFrame(tick);
      const now = performance.now();
      const dt = Math.min(50, now - (lastTime || now));
      lastTime = now;
      const p = latest.current;
      const speed = p.speed ?? 32;
      const running = !p.paused && !still && speed !== 0 && !inside && now > restUntil && !hasKeyboardFocus(scroller!);
      if (running) {
        pos += (speed * dt) / 1000;
        if (pos > EDGE + loop) pos -= loop;
        else if (pos < EDGE) pos += loop;
        scroller!.scrollLeft = pos;
        sync();
      }
      draw();
    }

    function layout() {
      const width = scroller!.clientWidth;
      const need = copiesFor(count, pitch, width, latest.current.loadMargin ?? 400);
      if (need > copies) {
        setCopies(need);
        return;
      }
      track.style.width = `${EDGE * 2 + loop + width}px`;
      scroller!.scrollLeft = pos;
      lastScroll = scroller!.scrollLeft;
      place(true);
      loadVisible();
    }

    function rest() {
      restUntil = performance.now() + (latest.current.resumeDelay ?? 2500);
    }

    function hideCursor() {
      cursorRef.current?.removeAttribute('data-on');
    }

    // Brings a place on the line to the middle of the strip.
    function centreOn(linePosition: number) {
      const target = wrapScroll(linePosition - scroller!.clientWidth / 2, loop);
      pointerX = null;
      hideCursor();
      rest();
      scroller!.scrollLeft = target;
      pos = target;
      // Known at once, so a second key press before the next frame steps on from here.
      focusPlace = Math.round((target + scroller!.clientWidth / 2 - EDGE) / pitch);
      sync();
    }

    function goTo(index: number) {
      const centre = scroller!.scrollLeft + scroller!.clientWidth / 2;
      centreOn(wrapLeft(EDGE + mod(Math.round(index), count) * pitch, centre, itemLoop));
    }

    function step(delta: number) {
      centreOn(EDGE + (focusPlace + Math.round(delta)) * pitch);
    }

    function open() {
      if (focusedSlot < 0) return;
      const index = focusedSlot % count;
      const item = latest.current.items[index];
      if (!item) return;
      if (latest.current.onOpen) latest.current.onOpen(item, index);
      else if (item.href) window.location.assign(item.href);
    }

    function onMove(e: PointerEvent) {
      if (e.pointerType !== 'mouse') return;
      const r = scroller!.getBoundingClientRect();
      inside = true;
      pointerX = e.clientX - r.left + scroller!.scrollLeft;
      const cursorEl = cursorRef.current;
      if (cursorEl) {
        cursorEl.style.transform = `translate(${e.clientX - r.left}px, ${e.clientY - r.top}px) translate(-50%, -50%)`;
        cursorEl.setAttribute('data-on', '');
      }
    }

    function onLeave() {
      inside = false;
      pointerX = null;
      hideCursor();
    }

    // A finger holds the strip still; it runs again a moment after the finger lifts.
    function onTouch(e: PointerEvent) {
      if (e.pointerType === 'mouse') return;
      if (e.type === 'pointerdown') restUntil = performance.now() + 60000;
      else rest();
    }

    function onWheel(e: WheelEvent) {
      if (latest.current.wheelScroll === false) return;
      if (e.ctrlKey || Math.abs(e.deltaX) > Math.abs(e.deltaY)) return;
      e.preventDefault();
      scroller!.scrollLeft += e.deltaY;
      sync();
    }

    function onClick(e: MouseEvent) {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
      if (focusedSlot < 0) return;
      const tapped = (e.target as HTMLElement).closest<HTMLElement>('[data-rbs-item]');
      const tappedSlot = tapped ? els.indexOf(tapped) : -1;
      e.preventDefault();
      const pointerType = (e as PointerEvent).pointerType;
      if (pointerType === 'touch' || pointerType === 'pen') {
        if (tappedSlot < 0) return;
        // A photo away from the middle is first brought to the middle.
        if (tappedSlot !== focusedSlot) {
          centreOn(parts[tappedSlot]!.left);
          return;
        }
      }
      open();
    }

    engine.current = { goTo, step, open };
    layout();
    frame = requestAnimationFrame(tick);
    scroller.addEventListener('pointermove', onMove);
    scroller.addEventListener('pointerleave', onLeave);
    scroller.addEventListener('pointerdown', onTouch);
    scroller.addEventListener('pointerup', onTouch);
    scroller.addEventListener('pointercancel', onTouch);
    scroller.addEventListener('scroll', sync, { passive: true });
    scroller.addEventListener('wheel', onWheel, { passive: false });
    scroller.addEventListener('click', onClick);
    const observer = typeof ResizeObserver === 'function' ? new ResizeObserver(layout) : null;
    observer?.observe(scroller);
    if (!observer) window.addEventListener('resize', layout);
    return () => {
      cancelAnimationFrame(frame);
      scroller.removeEventListener('pointermove', onMove);
      scroller.removeEventListener('pointerleave', onLeave);
      scroller.removeEventListener('pointerdown', onTouch);
      scroller.removeEventListener('pointerup', onTouch);
      scroller.removeEventListener('pointercancel', onTouch);
      scroller.removeEventListener('scroll', sync);
      scroller.removeEventListener('wheel', onWheel);
      scroller.removeEventListener('click', onClick);
      observer?.disconnect();
      if (!observer) window.removeEventListener('resize', layout);
      hideCursor();
      for (const part of parts) {
        part.el.style.transform = '';
        part.el.style.zIndex = '';
        part.el.removeAttribute('data-focused');
      }
      engine.current = null;
    };
  }, [count, copies, pitch]);

  function onKeyDown(e: KeyboardEvent) {
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') {
      e.preventDefault();
      engine.current?.step(e.key === 'ArrowRight' ? 1 : -1);
    } else if (e.key === 'Home' || e.key === 'End') {
      e.preventDefault();
      engine.current?.goTo(e.key === 'Home' ? 0 : count - 1);
    } else if (e.key === 'Enter') {
      engine.current?.open();
    }
  }

  const itemStyle: CSSProperties = { width: itemWidth, height: itemHeight };
  const slots = count * copies;

  return (
    <div className={className ? `rbs ${className}` : 'rbs'} style={style} data-cursor={cursor != null ? '' : undefined}>
      <style>{STYLES}</style>
      <div className="rbs-scroll" ref={scrollRef} tabIndex={0} role="region" aria-label={ariaLabel} onKeyDown={onKeyDown}>
        <div className="rbs-track">
          {Array.from({ length: slots }, (_, slot) => {
            const index = slot % count;
            const copy = Math.floor(slot / count);
            const item = items[index]!;
            const content = loaded.has(slot)
              ? renderItem
                ? renderItem(item, index)
                : item.src
                  ? <img src={item.src} alt={item.alt ?? ''} decoding="async" draggable={false} />
                  : null
              : null;
            const shared = {
              className: 'rbs-item',
              'data-rbs-item': '',
              'aria-label': item.label,
              'aria-hidden': copy > 0 ? true : undefined,
              style: { ...itemStyle, left: EDGE + slot * pitch },
            };
            return item.href ? (
              <a key={`${item.id}:${copy}`} {...shared} href={item.href} tabIndex={-1} draggable={false}>
                {content}
              </a>
            ) : (
              <div key={`${item.id}:${copy}`} {...shared} role={item.label ? 'group' : undefined}>
                {content}
              </div>
            );
          })}
        </div>
      </div>
      {cursor != null && (
        <span className="rbs-cursor" ref={cursorRef} aria-hidden="true">
          {cursor}
        </span>
      )}
    </div>
  );
});
