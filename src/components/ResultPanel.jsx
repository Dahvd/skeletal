import { useEffect, useState } from 'react';
import { Credit } from './CreditsModal.jsx';
import { shortDate } from '../lib/daily.js';
import { LAYER_COUNT } from '../lib/reveal.js';
import { BrushIcon } from './Icons.jsx';

// Share squares: dirt for a brush, a cross for a wrong guess, a bone where you found it.
const EMOJI = { dig: '🟫', miss: '❌', win: '🦴', unused: '⬜' };

/** One cell per brush: { kind: 'dig' | 'miss' | 'win' | 'unused', title } */
export function resultCells(game, puzzle) {
  const misses = game.guesses.filter((g) => g !== puzzle.common_name);
  let m = 0;
  const cells = game.history.map((kind, i) => {
    const n = `Brush ${i + 1}`;
    if (kind === 'miss') return { kind, title: `${n}: wrong guess, ${misses[m++] ?? ''}` };
    if (kind === 'win') return { kind, title: `${n}: found it` };
    return { kind, title: `${n}: brushed away more dirt` };
  });
  while (cells.length < LAYER_COUNT) cells.push({ kind: 'unused', title: `Brush ${cells.length + 1}: not needed` });
  while (cells.length < LAYER_COUNT) cells.push({ kind: 'unused' });
  return cells;
}

function longDate(dateKey) {
  const [y, m, d] = dateKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
}

export function shareText({ game, puzzle, category, dateKey, number, streak }) {
  const cells = resultCells(game, puzzle).map((c) => EMOJI[c.kind]);
  const won = game.status === 'won';
  const label = category ? ` · ${category[0].toUpperCase()}${category.slice(1)}` : '';
  const extras = [game.hintUsed && '🧭 habitat hint', game.treeHints && '🌳 family-tree hints'].filter(Boolean);
  const lines = [
    `Skeletal 🦴 No. ${number}${label} · ${longDate(dateKey)}`,
    cells.join(''),
    won ? `Unearthed on brush ${game.layer} of ${LAYER_COUNT}` : `Still a mystery (X/${LAYER_COUNT})`,
  ];
  if (extras.length) lines.push(extras.join(' · '));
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

/**
 * Open the phone's share sheet (Messages, WhatsApp…) where there is one; otherwise copy the
 * text. Returns 'shared', 'copied', or null if the player closed the sheet or both failed.
 */
async function shareResult(text) {
  if (navigator.share) {
    try {
      await navigator.share({ text });
      return 'shared';
    } catch (e) {
      if (e?.name === 'AbortError') return null; // closed the share sheet
    }
  }
  return (await copy(text)) ? 'copied' : null;
}

function untilMidnight() {
  const now = new Date();
  const next = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 1);
  const s = Math.max(0, Math.floor((next - now) / 1000));
  const pad = (n) => String(n).padStart(2, '0');
  return `${pad(Math.floor(s / 3600))}:${pad(Math.floor((s % 3600) / 60))}:${pad(s % 60)}`;
}

function Countdown() {
  const [left, setLeft] = useState(untilMidnight);
  useEffect(() => {
    const id = setInterval(() => setLeft(untilMidnight()), 1000);
    return () => clearInterval(id);
  }, []);
  return <span className="tabular">{left}</span>;
}

/**
 * The finished dig, as a museum specimen label.
 *   share: daily result text, or null in practice, where onNext offers the next specimen.
 */
export default function ResultPanel({ puzzle, game, stats, number, dateKey, share, onNext }) {
  const [copied, setCopied] = useState(false);
  const won = game.status === 'won';
  const cells = resultCells(game, puzzle);
  // The exact species, when it says more than the answer itself (Nile crocodile, Great Dane).
  const species = puzzle.specimen_species !== puzzle.common_name ? puzzle.specimen_species : null;
  const winRate = stats?.played ? Math.round((stats.wins / stats.played) * 100) : 0;

  return (
    <article className={`label ${won ? 'won' : 'lost'}`} aria-labelledby="label-name">
      <p className="kicker">
        {number ? `SPECIMEN No. ${String(number).padStart(3, '0')} · ${shortDate(dateKey)}` : 'PRACTICE SPECIMEN'}
      </p>
      <span className="stamp" aria-hidden="true">
        {won ? (
          <>
            UNEARTHED
            <br />
            BRUSH {game.layer} OF {LAYER_COUNT}
          </>
        ) : (
          <>
            STILL A
            <br />
            MYSTERY
          </>
        )}
      </span>
      <h2 id="label-name">
        <span className="visually-hidden">{won ? 'You got it: ' : 'It was: '}</span>
        {puzzle.common_name}
      </h2>
      <p className="label-species">
        {species && <>{species} · </>}
        <em>{puzzle.scientific_name}</em>
        {puzzle.historical_flag && <span className="tag">historical image</span>}
      </p>

      <dl className="label-facts">
        <div>
          <dt>Size</dt>
          <dd>{puzzle.size_note}</dd>
        </div>
        <div>
          <dt>Habitat</dt>
          <dd>{puzzle.habitat}</dd>
        </div>
      </dl>

      <p className="label-fact">
        {puzzle.fun_fact}
        {/^https?:\/\//.test(puzzle.fact_source || '') && (
          <>
            {' '}
            <a href={puzzle.fact_source} target="_blank" rel="noreferrer noopener">
              source
            </a>
          </>
        )}
      </p>

      <div className="label-foot">
        <div className="cells" role="img" aria-label={won ? `Found on brush ${game.layer} of ${LAYER_COUNT}` : 'Not identified'}>
          {cells.map((c, i) => (
            <span key={i} className={`cell ${c.kind}`} title={c.title}>
              {c.kind === 'miss' && '✕'}
              {c.kind === 'win' && <BrushIcon size={13} />}
            </span>
          ))}
        </div>
        {share ? (
          <button
            className="btn primary"
            onClick={async () => {
              const how = await shareResult(share);
              if (how === 'copied') {
                setCopied(true);
                setTimeout(() => setCopied(false), 1800);
              }
            }}
          >
            {copied ? 'Copied!' : 'Share result'}
          </button>
        ) : (
          onNext && (
            <button className="btn primary" onClick={onNext}>
              Next specimen →
            </button>
          )
        )}
      </div>

      {share ? (
        <>
          {stats && (
            <dl className="stats">
              <div>
                <dt>Played</dt>
                <dd>{stats.played}</dd>
              </div>
              <div>
                <dt>Solved</dt>
                <dd>{winRate}%</dd>
              </div>
              <div>
                <dt>Streak</dt>
                <dd>{stats.streak}</dd>
              </div>
              <div>
                <dt>Best</dt>
                <dd>{stats.maxStreak}</dd>
              </div>
            </dl>
          )}
          <p className="kicker">
            Next specimen in <Countdown />
          </p>
        </>
      ) : (
        <p className="kicker">Practice digs don&apos;t count toward your streak.</p>
      )}

      <p className="credit-meta">
        Photo: <Credit puzzle={puzzle} />
      </p>
    </article>
  );
}
