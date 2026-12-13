# Romantic Project - React Bloom Strip

A photo strip for React. Every photo sits on one endless line as a tiny thumbnail, the line runs by itself and loops, and the photos near the pointer bloom into a loose cluster of large photos with the focused one in the middle.

![Demo](./demo.gif)

## Features

- **Bloom:** photos within `bloomRadius` of the pointer fly off the line and grow. The one on the line is the focused item and the largest. Each photo always opens the same way, so the cluster does not flicker.
- **Endless loop:** the first photo follows the last, in both directions. A short list is repeated until the line is full.
- **Runs by itself:** `speed` pixels per second. It holds while the mouse is over the strip, while a finger is down, while it has keyboard focus, and it waits `resumeDelay` after the visitor moved it.
- **Lazy loading:** a photo is requested only when it comes near the visible part of the strip.
- **Mouse, touch and wheel:** the bloom follows the mouse. On touch the bloom stays in the middle, a swipe scrolls, a tap on a photo brings it to the middle and a tap on the focused photo opens it. A vertical wheel scrolls the strip sideways.
- **Keyboard:** the left and right arrows step, Home and End jump, Enter opens.
- **Cursor badge:** pass any node as `cursor` and it follows the mouse in place of the cursor.
- **Reduced motion:** with `prefers-reduced-motion: reduce` the strip does not run by itself and the bloom has no easing.
- **Bring your own item:** `renderItem` replaces the photo with any React node.
- **No dependencies:** only React 18 or newer. No stylesheet to import.

## Usage samples

```
npm install react-bloom-strip
```

The strip fills its parent, so the parent needs a size. The bloom uses the height: the focused photo is at most 36% of it.

```tsx
import { BloomStrip } from 'react-bloom-strip';

const items = photos.map((photo) => ({
  id: photo.id,
  src: photo.thumbnailUrl, // about 600 px wide is enough
  label: photo.title,
}));

export function Timeline() {
  return (
    <div style={{ height: '70vh' }}>
      <BloomStrip items={items} aria-label="Timeline" onOpen={(item) => openPhoto(item.id)} />
    </div>
  );
}
```

The [example](./example) adds a bar with the focused photo, previous and next buttons, a pause button and a cursor badge. The samples below cover options that the example does not show.

**Items that are links**

Give each item an `href` and leave `onOpen` out. Items render as `<a>` elements and opening one navigates to its address.

```tsx
<BloomStrip items={posts.map((post) => ({ id: post.slug, src: post.cover, label: post.title, href: `/posts/${post.slug}` }))} />
```

**Jump to an item**

```tsx
const strip = useRef<BloomStripHandle>(null);

<BloomStrip ref={strip} items={items} />
<button onClick={() => strip.current?.goTo(items.length - 1)}>Oldest</button>
```

**Larger thumbnails and a wider bloom**

```tsx
<BloomStrip items={items} itemWidth={36} itemHeight={24} gap={6} bloomRadius={260} bloomSize={280} />
```

**Run the other way, or not at all**

```tsx
<BloomStrip items={items} speed={-48} />
<BloomStrip items={items} speed={0} />
```

**Your own item content**

```tsx
<BloomStrip items={items} renderItem={(item) => <img src={item.src} alt="" style={{ borderRadius: 2 }} />} />
```

`renderItem` is called only for items near the visible part of the strip. The content is laid out at `itemWidth` by `itemHeight` and then scaled, so a 1 px border becomes about 12 px on the focused photo.

**Keep page scroll on the wheel**

```tsx
<BloomStrip items={items} wheelScroll={false} />
```

**Colors**

```css
.my-strip {
  --rbs-item-background: #1d1a18; /* shown while a photo loads */
  --rbs-focus-shadow: 0 0 0 0.15px #ffd166; /* ring of the focused photo, before scaling */
}
```

**Next.js App Router**

The component file starts with `'use client'`, so it can be imported from a Server Component. Callbacks such as `onOpen` and nodes built by `renderItem` must come from a Client Component.

## Customization

**`BloomStrip` props**

| Parameter | Type | Default | Description |
| --- | --- | --- | --- |
| `items` | `readonly BloomStripItem[]` | required | Items of the strip, in order. The first item follows the last. |
| `onOpen` | `(item, index) => void` | `undefined` | Called on a click, a tap on the focused photo, or Enter. Without it, an item with `href` navigates to that address. |
| `onFocusChange` | `(item \| null, index) => void` | `undefined` | Called when the focused item changes. While the strip runs this is about once a second. |
| `itemWidth` | `number` | `24` | Width of a photo at rest, in pixels. |
| `itemHeight` | `number` | `16` | Height of a photo at rest, in pixels. |
| `gap` | `number` | `4` | Space between two photos at rest, in pixels. |
| `speed` | `number` | `32` | Pixels per second while the strip runs by itself. Negative values run the other way, `0` stands still. |
| `paused` | `boolean` | `false` | Stops the strip from running by itself. The bloom keeps working. |
| `resumeDelay` | `number` | `2500` | How long the strip waits after a touch, a scroll, a key or `goTo` before running again, in milliseconds. |
| `bloomRadius` | `number` | `190` | Photos closer to the focus than this bloom, in pixels. Capped at 42% of the strip width. |
| `bloomSize` | `number` | `190` | Height of the focused photo, in pixels. Capped at 36% of the strip height. |
| `loadMargin` | `number` | `400` | Photos are requested this far outside the visible part of the strip, in pixels. |
| `wheelScroll` | `boolean` | `true` | Lets a vertical mouse wheel scroll the strip while the pointer is over it. |
| `cursor` | `ReactNode` | `undefined` | A badge that follows the mouse and replaces the cursor. |
| `renderItem` | `(item, index) => ReactNode` | `undefined` | Builds the content of an item. The default is the photo in `item.src`. |
| `className` | `string` | `undefined` | Extra class on the root element. |
| `style` | `CSSProperties` | `undefined` | Inline style of the root element. |
| `aria-label` | `string` | `undefined` | Accessible name of the strip. |

**`BloomStripItem`**

| Field | Type | Description |
| --- | --- | --- |
| `id` | `string \| number` | Stable, unique key of the item. |
| `src` | `string` | Photo address. It is requested only when the photo comes near the visible part of the strip. |
| `alt` | `string` | Text alternative of the photo. |
| `label` | `string` | Accessible name of the item. |
| `href` | `string` | Makes the item a link. |

**Ref handle (`BloomStripHandle`)**

| Method | Description |
| --- | --- |
| `goTo(index)` | Brings an item to the middle of the strip, by the shortest way round the loop. |
| `step(delta)` | Moves the focus by `delta` items. Negative values go back. |

## Development environment

```
Node 24.12.0, npm 11.6.2, TypeScript 6.0.3, React 19.3.1
```

Requires React >= 18. The package is ESM only and ships its own type declarations.

- `npm run example` starts the example app.
- `npm run check` runs lint, type check, tests, the build and the package checks.
