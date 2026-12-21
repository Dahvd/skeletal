import { useCallback, useEffect, useMemo, useState } from 'react';
import DigCanvas from './components/DigCanvas.jsx';
import GuessInput from './components/GuessInput.jsx';
import CreditsModal from './components/CreditsModal.jsx';
import ResultPanel, { shareText } from './components/ResultPanel.jsx';
import { ALL_PUZZLES, CATEGORIES, dailyPuzzle, guessPool, localDateKey, parseBox } from './lib/daily.js';
import { buildIndex } from './lib/match.js';
import { loadSpecimen } from './lib/image.js';
import { boneGrid, buildLayers, LAYER_COUNT, LAYER_TARGETS } from './lib/reveal.js';
import { loadGame, loadStats, saveGame } from './lib/storage.js';

const enabledCategories = CATEGORIES.filter((c) => c.enabled);

function useLocalDate() {
  const [dateKey, setDateKey] = useState(localDateKey);
  useEffect(() => {
    const check = () => setDateKey(localDateKey());
    const id = setInterval(check, 60_000);
    document.addEventListener('visibilitychange', check);
    window.addEventListener('focus', check);
    return () => {
      clearInterval(id);
      document.removeEventListener('visibilitychange', check);
      window.removeEventListener('focus', check);
    };
  }, []);
  return dateKey;
}

export default function App() {
  const dateKey = useLocalDate();
  const [category, setCategory] = useState(enabledCategories[0].id);
  const [showCredits, setShowCredits] = useState(false);
  const [dig, setDig] = useState(null); // { specimen, fineOrder, coverage, isPlaceholder, seed }
  const [game, setGame] = useState(() => loadGame(category, dateKey));
  const [stats, setStats] = useState(() => loadStats(category, dateKey));
  const [message, setMessage] = useState('');
  const [hintJustShown, setHintJustShown] = useState(false);

  const puzzle = useMemo(() => dailyPuzzle(category, dateKey), [category, dateKey]);
  const seed = `${dateKey}-${category}`;
  const index = useMemo(() => buildIndex(guessPool(category)), [category]);

  // Reload saved progress whenever the day or tab changes.
  useEffect(() => {
    setGame(loadGame(category, dateKey));
    setStats(loadStats(category, dateKey));
    setMessage('');
  }, [category, dateKey]);

  // Load the image and precompute every layer's mask for today's seed.
  useEffect(() => {
    if (!puzzle) return undefined;
    let cancelled = false;
    setDig(null);
    loadSpecimen(puzzle).then(({ canvas, isPlaceholder }) => {
      if (cancelled) return;
      const grid = boneGrid(canvas);
      const { fineOrder, coverage } = buildLayers(grid, seed, parseBox(puzzle.avoid_box_layer_1));
      setDig({ specimen: canvas, fineOrder, coverage, isPlaceholder, seed });
    });
    return () => {
      cancelled = true;
    };
  }, [puzzle, seed]);

  const update = useCallback(
    (next) => {
      setGame(next);
      saveGame(category, dateKey, next);
      setStats(loadStats(category, dateKey));
    },
    [category, dateKey],
  );

  const playing = game.status === 'playing';

  // Optional habitat hint: free (no layer cost) but recorded, and shown in the share result.
  const onHint = () => {
    if (!playing || game.hintUsed) return;
    update({ ...game, hintUsed: true });
    // Flash the badge above the board so the reveal is noticed in both places.
    setHintJustShown(true);
    setTimeout(() => setHintJustShown(false), 1600);
  };

  const onDig = () => {
    if (!playing || game.layer >= LAYER_COUNT) return;
    setMessage('');
    update({ ...game, layer: game.layer + 1, history: [...game.history, 'dig'] });
  };

  const onUnknown = (text) => {
    setMessage(`Hmm, don't know "${text}". Check the spelling?`);
  };

  const onGuess = (answer) => {
    if (!playing) return;
    if (game.guesses.includes(answer)) {
      setMessage(`You already ruled out ${answer}.`);
      return;
    }
    const guesses = [...game.guesses, answer];
    if (answer === puzzle.common_name) {
      setMessage('');
      update({ ...game, guesses, history: [...game.history, 'win'], status: 'won' });
    } else if (game.layer >= LAYER_COUNT) {
      setMessage('');
      update({ ...game, guesses, history: [...game.history, 'miss'], status: 'lost' });
    } else {
      setMessage(`Not ${/^[aeiou]/i.test(answer) ? 'an' : 'a'} ${answer}. The next layer crumbles away…`);
      update({ ...game, guesses, layer: game.layer + 1, history: [...game.history, 'miss'] });
    }
  };

  if (!puzzle) {
    return <main className="app"><p>No specimens loaded for “{category}”.</p></main>;
  }

  const share = shareText({ game, category, dateKey, streak: stats.streak, layerCount: LAYER_COUNT });
  const pct = dig ? Math.round((playing ? dig.coverage[game.layer - 1] : 1) * 100) : null;

  return (
    <main className="app">
      <header className="top">
        <div>
          <h1>Skeletal</h1>
          <p className="sub">Daily specimen dig · {dateKey}</p>
        </div>
        <div className="top-right">
          <span className="streak" title={`Best: ${stats.maxStreak}`}>🔥 {stats.streak}</span>
          <button className="icon-btn" onClick={() => setShowCredits(true)} aria-label="About and credits">
            ⓘ
          </button>
        </div>
      </header>

      {enabledCategories.length > 1 && (
        <nav className="tabs">
          {enabledCategories.map((c) => (
            <button
              key={c.id}
              className={c.id === category ? 'tab active' : 'tab'}
              onClick={() => setCategory(c.id)}
            >
              {c.label}
            </button>
          ))}
        </nav>
      )}

      <div className="board-head">
        {!playing || game.hintUsed ? (
          <span className={hintJustShown ? 'badge flash' : 'badge'} title="Habitat">
            🧭 {puzzle.habitat_group}
          </span>
        ) : (
          <span className="badge hidden-hint">🧭 Habitat hidden</span>
        )}
        <span className="layer-label">
          Layer {playing ? game.layer : LAYER_COUNT}/{LAYER_COUNT}
          {pct !== null && <> · ~{pct}% exposed</>}
        </span>
      </div>

      <div className="board">
        {dig ? (
          <DigCanvas
            seed={dig.seed}
            specimen={dig.specimen}
            fineOrder={dig.fineOrder}
            progress={playing ? game.layer : LAYER_COUNT}
            label={`Excavation site, layer ${playing ? game.layer : LAYER_COUNT} of ${LAYER_COUNT}`}
          />
        ) : (
          <div className="dig-canvas loading">Brushing away dust…</div>
        )}
        {dig?.isPlaceholder && (
          <span className="placeholder-note">
            placeholder{playing ? '' : `: add public${puzzle.image_path}`}
          </span>
        )}
      </div>

      <ol className="depth" aria-label="Strata depth">
        {LAYER_TARGETS.map((t, i) => {
          const h = game.history[i];
          const cls = h || (playing && i === game.layer - 1 ? 'current' : 'unused');
          return <li key={i} className={cls} title={`Layer ${i + 1}: ~${Math.round(t * 100)}%`} />;
        })}
      </ol>

      {playing ? (
        <>
          <GuessInput index={index} onGuess={onGuess} onUnknown={onUnknown} disabled={!playing} />
          <div className="actions">
            {game.hintUsed ? (
              // The answer appears where the player tapped, not only up at the badge.
              <span className={hintJustShown ? 'hint-revealed flash' : 'hint-revealed'} role="status">
                🧭 Habitat: <strong>{puzzle.habitat_group}</strong>
              </span>
            ) : (
              <button className="btn" onClick={onHint} title="Free, but noted in your shared result">
                🧭 Habitat hint
              </button>
            )}
            <button className="btn" onClick={onDig} disabled={game.layer >= LAYER_COUNT}>
              ⛏ Dig deeper
            </button>
            {game.layer >= LAYER_COUNT && <span className="muted small">Fully exposed. Last guess!</span>}
          </div>
          {message && <p className="message" role="status">{message}</p>}
          {game.guesses.length > 0 && (
            <ul className="ruled-out">
              {game.guesses.map((g) => (
                <li key={g}>✗ {g}</li>
              ))}
            </ul>
          )}
        </>
      ) : (
        <ResultPanel puzzle={puzzle} game={game} share={share} />
      )}

      <footer>
        <button className="link" onClick={() => setShowCredits(true)}>About / Credits</button>
      </footer>

      {showCredits && <CreditsModal puzzles={ALL_PUZZLES} dateKey={dateKey} onClose={() => setShowCredits(false)} />}
    </main>
  );
}
