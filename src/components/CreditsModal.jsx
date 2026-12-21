import { useEffect, useMemo } from 'react';
import { CATEGORIES, dailyPuzzle } from '../lib/daily.js';
import { loadGame } from '../lib/storage.js';

export function isUrl(s) {
  return /^https?:\/\//.test(s || '');
}

/** One credit line: creator · license · source link. */
export function Credit({ puzzle }) {
  return (
    <>
      {puzzle.creator} · {puzzle.license} ·{' '}
      {isUrl(puzzle.source_url) ? (
        <a href={puzzle.source_url} target="_blank" rel="noreferrer noopener">
          source
        </a>
      ) : (
        <span className="muted">source pending</span>
      )}
    </>
  );
}

/**
 * Credits without spoilers: only specimens already dug up are named. Today's puzzle is
 * credited once it's finished; later ones are just counted.
 */
export default function CreditsModal({ puzzles, dateKey, onClose }) {
  useEffect(() => {
    const onKey = (e) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  const { shown, todayPending, buried } = useMemo(() => {
    const todays = new Map(); // puzzle -> finished?
    for (const c of CATEGORIES.filter((c) => c.enabled)) {
      const p = dailyPuzzle(c.id, dateKey);
      if (p) todays.set(p, loadGame(c.id, dateKey).status !== 'playing');
    }
    const shown = [];
    let todayPending = 0;
    let buried = 0;
    for (const p of puzzles) {
      if (todays.has(p)) {
        if (todays.get(p)) shown.push(p);
        else todayPending++;
      } else if (p.date < dateKey) {
        shown.push(p);
      } else {
        buried++;
      }
    }
    shown.sort((a, b) => b.date.localeCompare(a.date));
    return { shown, todayPending, buried };
  }, [puzzles, dateKey]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal"
        role="dialog"
        aria-modal="true"
        aria-labelledby="credits-title"
        onClick={(e) => e.stopPropagation()}
      >
        <header>
          <h2 id="credits-title">About / Credits</h2>
          <button className="icon-btn" onClick={onClose} aria-label="Close">
            ✕
          </button>
        </header>
        <p>
          A new specimen is buried each day. Dig through five strata or guess early: every wrong
          guess or dig clears one more layer. Stuck? The 🧭 habitat hint is free, but it&apos;s noted
          in your shared result. Everyone gets the same specimen and the same dig pattern on the
          same date.
        </p>
        <h3>Specimen images</h3>
        {todayPending > 0 && (
          <p className="muted small">Today&apos;s specimen is credited here once you&apos;ve finished it.</p>
        )}
        {shown.length > 0 ? (
          <ul className="credits">
            {shown.map((p) => (
              <li key={`${p.category}-${p.date}-${p.common_name}`}>
                <strong>{p.common_name}</strong>, {p.specimen_species}
                {p.historical_flag && <span className="tag">historical</span>}
                <div className="credit-meta">
                  <Credit puzzle={p} />
                </div>
              </li>
            ))}
          </ul>
        ) : (
          <p className="muted small">No specimens unearthed yet.</p>
        )}
        {buried > 0 && (
          <p className="muted small">
            {buried} more specimen{buried === 1 ? '' : 's'} still buried. Their credits appear as they&apos;re dug up.
          </p>
        )}
        <p className="muted small">
          All images come from Wikimedia Commons under the licenses shown.
        </p>
      </div>
    </div>
  );
}
