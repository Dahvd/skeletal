// Dev-only page: every specimen x every brush, for tuning the reveal. Open /debug.html
//   ?only=Deer,Elephant   just these specimens
//   ?boxes=0              hide the outlines of the hide areas / avoid box
import { StrictMode, useEffect, useState } from 'react';
import { createRoot } from 'react-dom/client';
import DigCanvas from './components/DigCanvas.jsx';
import './styles.css';
import { ALL_PUZZLES, parseBox, parseHides } from './lib/daily.js';
import { loadSpecimen } from './lib/image.js';
import { boneGrid, buildLayers, LAYER_COUNT } from './lib/reveal.js';

const params = new URLSearchParams(window.location.search);
const only = (params.get('only') || '').toLowerCase().split(',').filter(Boolean);
const showBoxes = params.get('boxes') !== '0';
const COLORS = { 2: '#4fc3f7', 3: '#ffd54f', 4: '#ff8a65', 5: '#e57373' };

function Boxes({ puzzle, brush }) {
  if (!showBoxes) return null;
  const avoid = parseBox(puzzle.avoid_box_layer_1);
  const hides = parseHides(puzzle.hide).filter((h) => brush == null || brush < h.until);
  const style = (b, color, dashed) => ({
    position: 'absolute',
    left: `${b.x * 100}%`,
    top: `${b.y * 100}%`,
    width: `${b.w * 100}%`,
    height: `${b.h * 100}%`,
    border: `2px ${dashed ? 'dashed' : 'solid'} ${color}`,
    pointerEvents: 'none',
  });
  return (
    <>
      {avoid && (brush == null || brush <= 2) && <div style={style(avoid, '#ffffff99', true)} />}
      {hides.map((h, i) => (
        <div key={i} style={style(h, COLORS[h.until] || '#fff', false)}>
          <span style={{ background: COLORS[h.until], color: '#000', fontSize: 11, padding: '0 3px' }}>{h.until}</span>
        </div>
      ))}
    </>
  );
}

function Row({ puzzle }) {
  const seed = `${puzzle.date}-${puzzle.category}`;
  const [dig, setDig] = useState(null);
  useEffect(() => {
    loadSpecimen(puzzle).then(({ canvas }) => {
      const t = performance.now();
      const layers = buildLayers(boneGrid(canvas), seed, parseBox(puzzle.avoid_box_layer_1), parseHides(puzzle.hide));
      setDig({ canvas, url: canvas.toDataURL(), ...layers, ms: performance.now() - t });
    });
  }, [puzzle, seed]);
  if (!dig) return <p>loading {puzzle.common_name}…</p>;
  return (
    <section style={{ marginBottom: 16 }} data-row={puzzle.common_name}>
      <div style={{ fontSize: 14, margin: '4px 8px' }}>
        {puzzle.common_name} · {seed} · coverage {dig.coverage.map((c) => Math.round(c * 100) + '%').join(' / ')} ·{' '}
        {dig.ms.toFixed(0)}ms
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: `repeat(${LAYER_COUNT + 1}, 1fr)`, gap: 6, padding: '0 8px' }}>
        <div style={{ position: 'relative', background: '#3a2b1f' }}>
          <img src={dig.url} alt="" style={{ display: 'block', width: '100%' }} />
          <Boxes puzzle={puzzle} />
        </div>
        {Array.from({ length: LAYER_COUNT }, (_, i) => (
          <div key={i} style={{ position: 'relative' }}>
            <DigCanvas seed={seed} specimen={dig.canvas} fineOrder={dig.fineOrder} progress={i + 1} />
            <Boxes puzzle={puzzle} brush={i + 1} />
          </div>
        ))}
      </div>
    </section>
  );
}

const list = ALL_PUZZLES.filter((p) => !only.length || only.includes(p.common_name.toLowerCase()));
createRoot(document.getElementById('root')).render(
  <StrictMode>
    {list.map((p) => (
      <Row key={p.date + p.category} puzzle={p} />
    ))}
  </StrictMode>,
);
