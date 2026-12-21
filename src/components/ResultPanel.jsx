import { useState } from 'react';
import { Credit } from './CreditsModal.jsx';

const EMOJI = { dig: '🟫', miss: '🟥', win: '🦴', unused: '⬛' };

export function shareText({ game, category, dateKey, streak, layerCount }) {
  const cells = game.history.map((h) => EMOJI[h]);
  while (cells.length < layerCount) cells.push(EMOJI.unused);
  const won = game.status === 'won';
  const label = category[0].toUpperCase() + category.slice(1);
  const lines = [
    `Skeletal 🦴 ${label} ${dateKey}`,
    cells.join(''),
    (won ? `Unearthed at Layer ${game.layer}/${layerCount}` : `Still buried (X/${layerCount})`) +
      (game.hintUsed ? ' · 🧭 hint used' : ''),
  ];
  if (streak > 0) lines.push(`🔥 ${streak}-day streak`);
  return lines.join('\n');
}

async function copy(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.style.position = 'fixed';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.select();
    const ok = document.execCommand('copy');
    ta.remove();
    return ok;
  }
}

export default function ResultPanel({ puzzle, game, share }) {
  const [copied, setCopied] = useState(false);
  const won = game.status === 'won';

  return (
    <section className={`result ${won ? 'won' : 'lost'}`}>
      <h2>{won ? `It's a ${puzzle.common_name}!` : `It was a ${puzzle.common_name}.`}</h2>
      <p className="species">
        {puzzle.specimen_species} · <em>{puzzle.scientific_name}</em>
        {puzzle.historical_flag && <span className="tag">historical image</span>}
      </p>
      <dl>
        <dt>Habitat</dt>
        <dd>{puzzle.habitat}</dd>
        <dt>Size</dt>
        <dd>{puzzle.size_note}</dd>
        <dt>Field note</dt>
        <dd>{puzzle.fun_fact}</dd>
      </dl>
      <p className="credit-meta">
        Image: <Credit puzzle={puzzle} />
      </p>
      <pre className="share-strip">{share}</pre>
      <button
        className="btn primary"
        onClick={async () => {
          if (await copy(share)) {
            setCopied(true);
            setTimeout(() => setCopied(false), 1800);
          }
        }}
      >
        {copied ? 'Copied!' : 'Copy result'}
      </button>
      <p className="muted small">A new specimen surfaces at midnight, your local time.</p>
    </section>
  );
}
