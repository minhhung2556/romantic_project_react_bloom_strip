import { useRef, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { BloomStrip } from 'react-bloom-strip';
import type { BloomStripHandle, BloomStripItem } from 'react-bloom-strip';
import { PHOTO_IDS } from './photos.js';

const items: BloomStripItem[] = PHOTO_IDS.map((id, index) => ({
  id,
  src: `https://images.unsplash.com/photo-${id}?w=600&q=70&auto=format&fit=crop`,
  label: `Photo ${index + 1}`,
  href: `https://images.unsplash.com/photo-${id}?w=1600&q=80&auto=format`,
}));

function App() {
  const strip = useRef<BloomStripHandle>(null);
  const [focused, setFocused] = useState(-1);
  const [paused, setPaused] = useState(false);

  return (
    <div className="page">
      <div className="stage">
        <BloomStrip
          ref={strip}
          items={items}
          paused={paused}
          aria-label="Photos from Unsplash. Arrow keys to browse, Enter to open."
          cursor={<span className="badge">Open</span>}
          onFocusChange={(_, index) => setFocused(index)}
          onOpen={(item) => window.open(item.href, '_blank', 'noopener')}
        />
      </div>
      <div className="bar">
        {/* Announced only while the strip stands still, so a screen reader is not flooded. */}
        <strong aria-live={paused ? 'polite' : 'off'}>{focused >= 0 ? items[focused]?.label : ''}</strong>
        <span>{focused >= 0 ? `${focused + 1} / ${items.length}` : ''}</span>
        <button type="button" aria-label="Previous photo" onClick={() => strip.current?.step(-1)}>‹</button>
        <button type="button" aria-label="Next photo" onClick={() => strip.current?.step(1)}>›</button>
        <button type="button" aria-pressed={paused} onClick={() => setPaused((p) => !p)}>{paused ? 'Run' : 'Pause'}</button>
      </div>
    </div>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
