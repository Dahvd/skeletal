import { useEffect, useMemo } from 'react';
import { CATEGORIES, dailyPuzzle } from '../lib/daily.js';
import { loadGame } from '../lib/storage.js';
import { CloseIcon } from './Icons.jsx';

export function isUrl(s) {
  return /^https?:\/\//.test(s || '');
}

/** One credit line: creator · license (linked) · source link · what we changed. */
export function Credit({ puzzle }) {
  return (
    <>
      {puzzle.creator} ·{' '}
      {isUrl(puzzle.license_url) ? (
        <a href={puzzle.license_url} target="_blank" rel="noreferrer noopener">
          {puzzle.license}
        </a>
      ) : (
        puzzle.license
      )}{' '}
      ·{' '}
      {isUrl(puzzle.source_url) ? (
        <a href={puzzle.source_url} target="_blank" rel="noreferrer noopener">
          source
        </a>
      ) : (
        <span className="muted">source pending</span>
      )}
      {puzzle.changes && <span className="muted"> · Modified: {puzzle.changes}</span>}
    </>
  );
}

/**
 * Credits without spoilers: only specimens already dug up are named. Today's puzzle is
 * credited once it's finished; later ones are just counted.
 */
export default function CreditsModal({ puzzles, dateKey, settings, onSettings, firstVisit, onClose }) {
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
    const live = new Set(CATEGORIES.filter((c) => c.enabled).map((c) => c.id));
    for (const p of puzzles) {
      if (!live.has(p.category)) continue; // e.g. prehistoric, until Fossil Friday launches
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
          <div>
            <p className="kicker">FIELD JOURNAL</p>
            <h2 id="credits-title">{firstVisit ? 'Welcome to the dig' : 'How to play'}</h2>
          </div>
          <button className="round-btn" onClick={onClose} aria-label="Close">
            <CloseIcon />
          </button>
        </header>
        <ol className="howto">
          <li>
            <strong>A skeleton is buried in today&apos;s dig.</strong> Name the animal it belongs to.
          </li>
          <li>
            <strong>Each wrong guess brushes away more dirt.</strong> So does <em>Brush away more</em>, if
            you&apos;d rather look before you guess.
          </li>
          <li>
            <strong>Five brushes and it&apos;s fully uncovered.</strong> You get one last guess. The fewer
            brushes you need, the better.
          </li>
        </ol>
        <p className="muted small">
          Everyone gets the same specimen, uncovered in the same pattern, on the same day. A new one
          surfaces at midnight, your local time. Stuck? The habitat hint is free, but it&apos;s noted in
          your shared result.
        </p>
        {firstVisit && (
          <button className="btn primary wide" onClick={onClose}>
            Start digging
          </button>
        )}

        <h3>Settings</h3>
        <label className="setting">
          <span>
            <strong>Family-tree hints</strong>
            <span className="muted small">
              After a wrong guess, say how closely it&apos;s related: same class (mammal, bird…), or the
              same broad group (carnivores, rodents…). Never closer than that: the bones still decide.
              Noted in your shared result.
            </span>
          </span>
          <input
            type="checkbox"
            role="switch"
            className="switch"
            checked={!!settings?.treeHints}
            onChange={(e) => onSettings?.({ treeHints: e.target.checked })}
          />
        </label>

        <h3>Specimen photos</h3>
        {todayPending > 0 && (
          <p className="muted small">Today&apos;s specimen is credited here once you&apos;ve finished it.</p>
        )}
        {shown.length > 0 ? (
          <ul className="credits">
            {shown.map((p) => (
              <li key={`${p.category}-${p.date}-${p.common_name}`}>
                <strong>{p.common_name}</strong>
                {p.specimen_species !== p.common_name && <>, {p.specimen_species}</>}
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
          All images come from Wikimedia Commons under the licenses shown. Each was cropped and had
          its background removed for the game; these modified versions are shared under the same
          license as the original.
        </p>
      </div>
    </div>
  );
}
