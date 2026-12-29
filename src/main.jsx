import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import Scene from './scene/Scene.jsx';
import Clipboard from './scene/Clipboard.jsx';
import './styles.css';
import './scene/scene.css';

// The animated dig site fills the window behind the game (wide screens only); the game sits
// on a field clipboard in the middle. Dev previews: ?hour=19 (time of day), ?act=lunch.
createRoot(document.getElementById('root')).render(
  <StrictMode>
    <Scene />
    <div className="clip-wrap">
      <Clipboard />
    </div>
  </StrictMode>,
);
