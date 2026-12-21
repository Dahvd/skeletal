// Dev-only page: every specimen x every layer, for tuning the reveal. Open /debug.html
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DigCanvas from './components/DigCanvas.jsx';
import './styles.css';
import { ALL_PUZZLES, parseBox } from './lib/daily.js';
import { loadSpecimen } from './lib/image.js';
import { boneGrid, buildLayers, LAYER_COUNT } from './lib/reveal.js';

function Row({ puzzle }) {
  const seed = `${puzzle.date}-${puzzle.category}`;
  const [dig, setDig] = useState(null);
  useEffect(() => {
    loadSpecimen(puzzle).then(({ canvas }) => {
      const t = performance.now();
      const layers = buildLayers(boneGrid(canvas), seed, parseBox(puzzle.avoid_box_layer_1));
      setDig({ canvas, ...layers, ms: performance.now() - t });
    });
  }, [puzzle, seed]);
  if (!dig) return <p>loading {puzzle.common_name}…</p>;
  return (
    <section style={{ marginBottom: 16 }}>
      <div style={{ fontSize: 14, margin: '4px 8px' }}>
        {puzzle.common_name} · {seed} · coverage {dig.coverage.map((c) => Math.round(c * 100) + '%').join(' / ')} · {dig.ms.toFixed(0)}ms
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${LAYER_COUNT}, 1fr)`, gap: 6, padding: '0 8px' }}>
        {Array.from({ length: LAYER_COUNT }, (_, i) => (
          <DigCanvas key={i} seed={seed} specimen={dig.canvas} fineOrder={dig.fineOrder} progress={i + 1} />
        ))}
      </div>
    </section>
  );
}

createRoot(document.getElementById('root')).render(
  <StrictMode>
    {ALL_PUZZLES.map((p) => <Row key={p.date + p.category} puzzle={p} />)}
  </StrictMode>,
);
