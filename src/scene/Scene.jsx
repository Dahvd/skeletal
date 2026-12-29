import { useEffect, useRef } from 'react';
import { startScene } from './engine.js';

const WIDE = '(min-width: 1100px)';

/** Full-screen animated dig site behind the clipboard. Wide screens only. */
export default function Scene() {
  const ref = useRef(null);
  useEffect(() => {
    const mq = window.matchMedia(WIDE);
    let stop = null;
    const sync = () => {
      if (mq.matches && !stop) stop = startScene(ref.current);
      else if (!mq.matches && stop) {
        stop();
        stop = null;
      }
    };
    sync();
    mq.addEventListener('change', sync);
    return () => {
      mq.removeEventListener('change', sync);
      if (stop) stop();
    };
  }, []);
  return <canvas ref={ref} className="scene-canvas" aria-hidden="true" />;
}
