import { act, cleanup, fireEvent, render } from '@testing-library/react';
import { createRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { BloomStrip } from '../src/index.js';
import type { BloomStripHandle, BloomStripItem } from '../src/index.js';

const WIDTH = 1000;
const HEIGHT = 500;
const EDGE = 400;
const PITCH = 28;
/** Item in the middle of a fresh strip: round((WIDTH / 2) / PITCH). It sits 4 px right of the exact middle. */
const MIDDLE = 18;

function makeItems(count: number, withHref = false): BloomStripItem[] {
  return Array.from({ length: count }, (_, i) => ({
    id: i,
    src: `https://example.com/${i}.jpg`,
    label: `Photo ${i + 1}`,
    href: withHref ? `/photos/${i}` : undefined,
  }));
}

/** Runs the animation frames the strip asked for. */
function runFrames(count = 60) {
  act(() => {
    for (let i = 0; i < count; i++) vi.advanceTimersByTime(16);
  });
}

function scroller(container: HTMLElement) {
  return container.querySelector<HTMLElement>('.rbs-scroll')!;
}

function slots(container: HTMLElement) {
  return Array.from(container.querySelectorAll<HTMLElement>('[data-rbs-item]'));
}

function focusedSlot(container: HTMLElement) {
  return slots(container).findIndex((el) => el.hasAttribute('data-focused'));
}

function scale(el: HTMLElement) {
  const m = /scale\(([\d.]+)\)/.exec(el.style.transform);
  return m ? Number(m[1]) : 1;
}

function reduceMotion(on: boolean) {
  window.matchMedia = ((query: string) => ({ matches: on && query.includes('reduce'), media: query })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame', 'cancelAnimationFrame', 'performance'] });
  vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(WIDTH);
  vi.spyOn(HTMLElement.prototype, 'clientHeight', 'get').mockReturnValue(HEIGHT);
  reduceMotion(false);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('BloomStrip', () => {
  it('renders one element per item inside a focusable region', () => {
    const { container, getByRole } = render(<BloomStrip items={makeItems(300)} aria-label="Team photos" />);
    expect(slots(container)).toHaveLength(300);
    const region = getByRole('region', { name: 'Team photos' });
    expect(region.tabIndex).toBe(0);
    expect(container.querySelector('style')!.textContent).toContain('.rbs-item');
  });

  it('renders links when items have an address', () => {
    const { container } = render(<BloomStrip items={makeItems(300, true)} />);
    const first = slots(container)[0]!;
    expect(first.tagName).toBe('A');
    expect(first.getAttribute('href')).toBe('/photos/0');
    expect(first.tabIndex).toBe(-1);
  });

  it('renders nothing but the frame for an empty list', () => {
    const { container } = render(<BloomStrip items={[]} />);
    runFrames(5);
    expect(slots(container)).toHaveLength(0);
  });

  it('applies the item size and spacing', () => {
    const { container } = render(<BloomStrip items={makeItems(300)} itemWidth={30} itemHeight={20} gap={10} />);
    const all = slots(container);
    expect(all[0]!.style.width).toBe('30px');
    expect(all[0]!.style.height).toBe('20px');
    expect(parseFloat(all[2]!.style.left) - parseFloat(all[1]!.style.left)).toBe(40);
  });

  it('repeats a short list so the loop has no gap', () => {
    const { container } = render(<BloomStrip items={makeItems(5)} />);
    runFrames(2);
    const all = slots(container);
    expect(all).toHaveLength(5 * 13);
    expect(all[5]!.getAttribute('aria-hidden')).toBe('true');
    expect(all[0]!.getAttribute('aria-hidden')).toBeNull();
  });

  it('mounts photos only near the visible part of the strip', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} paused />);
    runFrames(2);
    const all = slots(container);
    const withPhoto = all.filter((el) => el.querySelector('img'));
    expect(withPhoto.length).toBeGreaterThan(40);
    expect(withPhoto.length).toBeLessThan(80);
    expect(all[0]!.querySelector('img')!.getAttribute('src')).toBe('https://example.com/0.jpg');
    expect(all[499]!.querySelector('img')).not.toBeNull(); // just before the first photo, round the loop
    expect(all[250]!.querySelector('img')).toBeNull();
  });

  it('mounts more photos as the strip moves on', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} speed={600} />);
    runFrames(2);
    expect(slots(container)[90]!.querySelector('img')).toBeNull();
    runFrames(125); // two seconds
    expect(slots(container)[90]!.querySelector('img')).not.toBeNull();
  });

  it('runs by itself at the given speed', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} speed={100} />);
    runFrames(125); // two seconds
    const moved = scroller(container).scrollLeft - EDGE;
    expect(moved).toBeGreaterThan(180);
    expect(moved).toBeLessThan(210);
  });

  it('runs the other way with a negative speed and loops round the start', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} speed={-100} />);
    runFrames(125);
    const s = scroller(container).scrollLeft;
    expect(s).toBeGreaterThan(EDGE + 500 * PITCH - 210);
    expect(s).toBeLessThanOrEqual(EDGE + 500 * PITCH);
  });

  it('loops back to the start after the last photo', () => {
    const { container } = render(<BloomStrip items={makeItems(100)} speed={2000} />);
    for (let i = 0; i < 20; i++) {
      runFrames(30);
      const s = scroller(container).scrollLeft;
      expect(s).toBeGreaterThanOrEqual(EDGE);
      expect(s).toBeLessThanOrEqual(EDGE + 100 * PITCH);
    }
  });

  it('stands still while paused or with speed 0', () => {
    const paused = render(<BloomStrip items={makeItems(500)} paused />);
    runFrames();
    expect(scroller(paused.container).scrollLeft).toBe(EDGE);
    paused.rerender(<BloomStrip items={makeItems(500)} />);
    runFrames();
    expect(scroller(paused.container).scrollLeft).toBeGreaterThan(EDGE);
    cleanup();
    const zero = render(<BloomStrip items={makeItems(500)} speed={0} />);
    runFrames();
    expect(scroller(zero.container).scrollLeft).toBe(EDGE);
  });

  it('stands still with reduced motion and blooms without easing', () => {
    reduceMotion(true);
    const { container } = render(<BloomStrip items={makeItems(500)} />);
    runFrames(2);
    expect(scroller(container).scrollLeft).toBe(EDGE);
    expect(scale(slots(container)[MIDDLE]!)).toBeCloseTo(180 / 16, 1);
  });

  it('blooms the photos round the middle and focuses the one on the line', () => {
    const onFocusChange = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500)} paused onFocusChange={onFocusChange} />);
    runFrames();
    const all = slots(container);
    expect(focusedSlot(container)).toBe(MIDDLE);
    expect(onFocusChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: MIDDLE }), MIDDLE);
    // The focused photo is 36% of the strip height: 180 px from 16 px.
    expect(scale(all[MIDDLE]!)).toBeCloseTo(180 / 16, 1);
    expect(all[MIDDLE]!.style.zIndex).toBe('1000');
    expect(scale(all[MIDDLE + 2]!)).toBeGreaterThan(1);
    expect(scale(all[MIDDLE + 2]!)).toBeLessThan(180 / 16);
    expect(all[MIDDLE + 12]!.style.transform).toBe('');
  });

  it('honours bloomSize and bloomRadius', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} paused bloomSize={80} bloomRadius={60} />);
    runFrames();
    const all = slots(container);
    expect(scale(all[MIDDLE]!)).toBeCloseTo(80 / 16, 1);
    expect(all[MIDDLE + 4]!.style.transform).toBe('');
  });

  it('moves the bloom under the mouse and holds the strip while the mouse is over it', () => {
    const onFocusChange = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500)} onFocusChange={onFocusChange} />);
    runFrames(2);
    fireEvent.pointerMove(scroller(container), { pointerType: 'mouse', clientX: 100, clientY: 200 });
    const before = scroller(container).scrollLeft;
    runFrames();
    expect(scroller(container).scrollLeft).toBe(before);
    const under = Math.round((100 + before - EDGE) / PITCH);
    expect(focusedSlot(container)).toBe(under);
    expect(onFocusChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: under }), under);
    fireEvent.pointerLeave(scroller(container), { pointerType: 'mouse' });
    runFrames();
    expect(scroller(container).scrollLeft).toBeGreaterThan(before);
    expect(focusedSlot(container)).toBeGreaterThanOrEqual(MIDDLE);
  });

  it('shows the cursor badge at the mouse', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} cursor={<b>Open</b>} />);
    const badge = container.querySelector<HTMLElement>('.rbs-cursor')!;
    expect(badge.textContent).toBe('Open');
    expect(badge.hasAttribute('data-on')).toBe(false);
    expect(container.querySelector('.rbs')!.hasAttribute('data-cursor')).toBe(true);
    fireEvent.pointerMove(scroller(container), { pointerType: 'mouse', clientX: 120, clientY: 80 });
    expect(badge.hasAttribute('data-on')).toBe(true);
    expect(badge.style.transform).toContain('translate(120px, 80px)');
    fireEvent.pointerLeave(scroller(container), { pointerType: 'mouse' });
    expect(badge.hasAttribute('data-on')).toBe(false);
  });

  it('has no cursor badge unless one is given', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} />);
    expect(container.querySelector('.rbs-cursor')).toBeNull();
    expect(container.querySelector('.rbs')!.hasAttribute('data-cursor')).toBe(false);
  });

  it('opens the focused item on a mouse click', () => {
    const onOpen = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500, true)} paused onOpen={onOpen} />);
    runFrames(2);
    fireEvent.click(scroller(container));
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: MIDDLE }), MIDDLE);
  });

  it('leaves clicks with a modifier key to the browser', () => {
    const onOpen = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500, true)} paused onOpen={onOpen} />);
    runFrames(2);
    fireEvent.click(slots(container)[MIDDLE]!, { ctrlKey: true });
    expect(onOpen).not.toHaveBeenCalled();
  });

  it('on touch, the first tap brings a photo to the middle and the second opens it', () => {
    const onOpen = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500)} paused onOpen={onOpen} />);
    runFrames(2);
    const target = slots(container)[MIDDLE + 3]!;
    const tap = () => {
      const event = new MouseEvent('click', { bubbles: true, cancelable: true });
      Object.defineProperty(event, 'pointerType', { value: 'touch' });
      act(() => { target.dispatchEvent(event); });
    };
    tap();
    runFrames(2);
    expect(onOpen).not.toHaveBeenCalled();
    expect(focusedSlot(container)).toBe(MIDDLE + 3);
    expect(scroller(container).scrollLeft).toBe(EDGE + (MIDDLE + 3) * PITCH - WIDTH / 2);
    tap();
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: MIDDLE + 3 }), MIDDLE + 3);
  });

  it('moves with the arrow keys, Home and End, and opens with Enter', () => {
    const onOpen = vi.fn();
    const { container } = render(<BloomStrip items={makeItems(500)} paused onOpen={onOpen} />);
    runFrames(2);
    const region = scroller(container);
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    runFrames(2);
    expect(focusedSlot(container)).toBe(MIDDLE + 1);
    fireEvent.keyDown(region, { key: 'ArrowLeft' });
    fireEvent.keyDown(region, { key: 'ArrowLeft' });
    runFrames(2);
    expect(focusedSlot(container)).toBe(MIDDLE - 1);
    fireEvent.keyDown(region, { key: 'End' });
    runFrames(2);
    expect(focusedSlot(container)).toBe(499);
    fireEvent.keyDown(region, { key: 'ArrowRight' });
    runFrames(2);
    expect(focusedSlot(container)).toBe(0);
    fireEvent.keyDown(region, { key: 'Home' });
    runFrames(2);
    expect(focusedSlot(container)).toBe(0);
    fireEvent.keyDown(region, { key: 'Enter' });
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 0 }), 0);
  });

  it('waits after a key before running again', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} resumeDelay={1000} />);
    runFrames(2);
    fireEvent.keyDown(scroller(container), { key: 'ArrowRight' });
    const after = scroller(container).scrollLeft;
    runFrames(50); // 0.8 s
    expect(scroller(container).scrollLeft).toBe(after);
    runFrames(40);
    expect(scroller(container).scrollLeft).toBeGreaterThan(after);
  });

  it('holds while a finger is down and runs again after it lifts', () => {
    const { container } = render(<BloomStrip items={makeItems(500)} resumeDelay={500} />);
    runFrames(2);
    const region = scroller(container);
    fireEvent.pointerDown(region, { pointerType: 'touch' });
    const held = region.scrollLeft;
    runFrames(120);
    expect(region.scrollLeft).toBe(held);
    fireEvent.pointerUp(region, { pointerType: 'touch' });
    runFrames(20);
    expect(region.scrollLeft).toBe(held);
    runFrames(40);
    expect(region.scrollLeft).toBeGreaterThan(held);
  });

  it('scrolls sideways with a vertical wheel unless wheelScroll is off', () => {
    const on = render(<BloomStrip items={makeItems(500)} paused />);
    runFrames(2);
    fireEvent.wheel(scroller(on.container), { deltaY: 140 });
    expect(scroller(on.container).scrollLeft).toBe(EDGE + 140);
    runFrames(2);
    expect(focusedSlot(on.container)).toBe(MIDDLE + 5);
    cleanup();
    const off = render(<BloomStrip items={makeItems(500)} paused wheelScroll={false} />);
    runFrames(2);
    fireEvent.wheel(scroller(off.container), { deltaY: 140 });
    expect(scroller(off.container).scrollLeft).toBe(EDGE);
  });

  it('follows a scroll made by the visitor and loops at both ends', () => {
    const { container } = render(<BloomStrip items={makeItems(100)} paused />);
    runFrames(2);
    const region = scroller(container);
    region.scrollLeft = EDGE - 56;
    fireEvent.scroll(region);
    expect(region.scrollLeft).toBe(EDGE + 100 * PITCH - 56);
    runFrames(2);
    expect(focusedSlot(container)).toBe(MIDDLE - 2);
    region.scrollLeft = EDGE + 100 * PITCH + 28;
    fireEvent.scroll(region);
    expect(region.scrollLeft).toBe(EDGE + 28);
  });

  it('draws the last photos before the first one, so the loop has no seam', () => {
    const { container } = render(<BloomStrip items={makeItems(100)} paused />);
    runFrames(2);
    const all = slots(container);
    expect(parseFloat(all[0]!.style.left)).toBe(EDGE);
    expect(parseFloat(all[99]!.style.left)).toBe(EDGE - PITCH);
    expect(parseFloat(all[50]!.style.left)).toBe(EDGE + 50 * PITCH);
  });

  it('goes to an item and steps through the ref handle', () => {
    const handle = createRef<BloomStripHandle>();
    const onFocusChange = vi.fn();
    const { container } = render(<BloomStrip ref={handle} items={makeItems(500)} paused onFocusChange={onFocusChange} />);
    runFrames(2);
    act(() => handle.current!.goTo(200));
    runFrames(2);
    expect(focusedSlot(container)).toBe(200);
    expect(onFocusChange).toHaveBeenLastCalledWith(expect.objectContaining({ id: 200 }), 200);
    act(() => handle.current!.step(-3));
    runFrames(2);
    expect(focusedSlot(container)).toBe(197);
    act(() => handle.current!.goTo(499));
    runFrames(2);
    expect(focusedSlot(container)).toBe(499);
    const s = scroller(container).scrollLeft;
    expect(s).toBeGreaterThanOrEqual(EDGE);
    expect(s).toBeLessThanOrEqual(EDGE + 500 * PITCH);
  });

  it('navigates to the address of the item when there is no onOpen', () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign });
    const { container } = render(<BloomStrip items={makeItems(500, true)} paused />);
    runFrames(2);
    fireEvent.keyDown(scroller(container), { key: 'Enter' });
    expect(assign).toHaveBeenCalledWith(`/photos/${MIDDLE}`);
    vi.unstubAllGlobals();
  });

  it('uses renderItem for the content, only for mounted places', () => {
    const renderItem = vi.fn((item: BloomStripItem) => <span data-testid="custom">{item.label}</span>);
    const { container } = render(<BloomStrip items={makeItems(500)} paused renderItem={renderItem} />);
    runFrames(2);
    const all = slots(container);
    expect(all[3]!.textContent).toBe('Photo 4');
    expect(all[3]!.querySelector('img')).toBeNull();
    expect(all[250]!.textContent).toBe('');
  });

  it('cleans up when it unmounts', () => {
    const { container, unmount } = render(<BloomStrip items={makeItems(500)} />);
    runFrames(5);
    const region = scroller(container);
    unmount();
    const before = region.scrollLeft;
    runFrames(30);
    expect(region.scrollLeft).toBe(before);
  });
});
