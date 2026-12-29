// The game on a field clipboard, centered over the dig site (wide screens). Once the day's
// dig is done you can fling the clipboard into the scene; the archaeologist reads it.
// On narrow screens the frame is hidden and it's just the game.
import { useEffect, useRef, useState } from 'react';
import App from '../App.jsx';
import { subscribeDig, onClip, emitClip } from '../lib/digEvents.js';
import { boardLanding } from './engine.js';

const WIDE = '(min-width: 1100px)';
const REST = 'rotate(-0.5deg)';

/** The tape on the clipboard names today's pit. */
function TapeLabel() {
  const [label, setLabel] = useState('Specimen log');
  useEffect(
    () =>
      subscribeDig((st) =>
        setLabel(st.practice ? 'Practice pit · Specimen log' : `Pit No. ${String(st.number).padStart(3, '0')} · Specimen log`),
      ),
    [],
  );
  return (
    <div className="clip-tape" aria-hidden="true">
      {label}
    </div>
  );
}

/**
 * The clipboard. Once the day's dig is done you can grab it by its frame and fling it into the
 * dig site; the archaeologist picks it up and reads your result. A button brings it back.
 */
export default function Clipboard() {
  const ref = useRef(null);
  const drag = useRef(null);
  const [done, setDone] = useState(false);
  const [away, setAway] = useState(false);
  const awayRef = useRef(false);

  const bringBack = () => {
    const el = ref.current;
    if (!el || !awayRef.current) return;
    awayRef.current = false;
    setAway(false);
    el.getAnimations().forEach((an) => an.cancel());
    el.style.visibility = '';
    el.style.transform = '';
    el.animate([{ transform: 'translate(0, 110vh) rotate(9deg)' }, { transform: REST }], {
      duration: 650,
      easing: 'cubic-bezier(.2,.8,.3,1)',
    });
  };

  const dailyDone = useRef(false);
  useEffect(
    () =>
      subscribeDig((st) => {
        const finished = st.status !== 'playing';
        if (!st.practice) dailyDone.current = finished;
        // only once today's dig is done (he reads your result), and not in the middle of practice
        setDone(finished && dailyDone.current);
        if (!finished && awayRef.current) emitClip({ type: 'return' }); // e.g. a dev reset
      }),
    [],
  );
  useEffect(() => onClip((e) => e.type === 'return' && bringBack()), []);
  // Narrowed below the dig site (no scene, no return button)? Then it comes back by itself.
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    const sync = () => !mq.matches && awayRef.current && emitClip({ type: 'return' });
    mq.addEventListener('change', sync);
    return () => mq.removeEventListener('change', sync);
  }, []);

  const onDown = (e) => {
    if (!done || awayRef.current || e.button) return;
    if (e.target.closest('.clip-sheet')) return; // the paper is for playing; grab the frame
    if (!window.matchMedia(WIDE).matches) return;
    const el = ref.current;
    el.setPointerCapture(e.pointerId);
    const r = el.getBoundingClientRect();
    drag.current = { id: e.pointerId, x0: e.clientX, y0: e.clientY, cx: r.left + r.width / 2, cy: r.top + r.height / 2, hist: [] };
    el.classList.add('dragging');
    e.preventDefault();
  };
  const onMove = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    const dx = e.clientX - d.x0;
    const dy = e.clientY - d.y0;
    ref.current.style.transform = `translate(${dx}px, ${dy}px) rotate(${-0.5 + dx * 0.02}deg)`;
    const now = performance.now();
    d.hist.push([dx, dy, now]);
    while (d.hist.length > 2 && now - d.hist[0][2] > 90) d.hist.shift();
    d.dx = dx;
    d.dy = dy;
  };
  const onUp = (e) => {
    const d = drag.current;
    if (!d || e.pointerId !== d.id) return;
    drag.current = null;
    const el = ref.current;
    el.classList.remove('dragging');
    const dx = d.dx || 0;
    const dy = d.dy || 0;
    const [hx, , ht] = d.hist[0] || [0, 0, performance.now()];
    const vx = (dx - hx) / Math.max(0.016, (performance.now() - ht) / 1000);
    if (Math.abs(dx) < 160 && Math.abs(vx) < 900) {
      // not far enough: settle back
      el.animate([{ transform: el.style.transform }, { transform: REST }], { duration: 300, easing: 'ease-out' });
      el.style.transform = '';
      return;
    }
    const dir = Math.sign(vx) || Math.sign(dx) || 1;
    const land = boardLanding(dir);
    const tx = land.x - d.cx;
    const ty = land.startY - d.cy;
    const from = el.style.transform;
    el.style.transform = '';
    awayRef.current = true;
    setAway(true);
    const an = el.animate(
      [
        { transform: from },
        { transform: `translate(${(dx + tx) / 2}px, ${Math.min(dy, ty) - 160}px) rotate(${dir * 200}deg) scale(0.4)`, offset: 0.5 },
        { transform: `translate(${tx}px, ${ty}px) rotate(${dir * 360 - 0.5}deg) scale(0.06)` },
      ],
      { duration: 700, easing: 'ease-in', fill: 'forwards' },
    );
    an.onfinish = () => {
      if (!awayRef.current) return;
      el.style.visibility = 'hidden';
      emitClip({ type: 'flung', dir });
    };
  };

  return (
    <>
      <div
        ref={ref}
        className={`clip${done ? ' can-flick' : ''}`}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
        onPointerCancel={onUp}
      >
        <div className="clip-board" aria-hidden="true" />
        <div className="clip-under" aria-hidden="true" />
        <TapeLabel />
        <div className="clip-clamp" aria-hidden="true" />
        <div className="clip-sheet" aria-hidden={away || undefined}>
          <App introPopup={false} />
        </div>
      </div>
      {away && (
        <button type="button" className="clip-return" onClick={() => emitClip({ type: 'return' })}>
          Back to the clipboard
        </button>
      )}
    </>
  );
}
