import { useCallback, useEffect, useMemo, useState } from 'react';
import DigCanvas from './components/DigCanvas.jsx';
import GuessInput from './components/GuessInput.jsx';
import CreditsModal from './components/CreditsModal.jsx';
import ResultPanel, { shareText } from './components/ResultPanel.jsx';
import FieldNotes from './components/FieldNotes.jsx';
import { BrushIcon, CompassIcon, FlameIcon, InfoIcon } from './components/Icons.jsx';
import {
  ALL_PUZZLES,
  CATEGORIES,
  dailyNumber,
  dailyPuzzle,
  guessPool,
  localDateKey,
  parseBox,
  shortDate,
} from './lib/daily.js';
import { buildIndex } from './lib/match.js';
import { loadSpecimen } from './lib/image.js';
import { boneGrid, buildLayers, LAYER_COUNT } from './lib/reveal.js';
import { loadGame, loadStats, saveGame } from './lib/storage.js';
import { loadPractice, nextPractice, savePractice } from './lib/practice.js';
import { loadSettings, saveSettings } from './lib/settings.js';

const enabledCategories = CATEGORIES.filter((c) => c.enabled);

// In code a "layer" is one reveal step. Players see each step as a brush: one more pass of
// sweeping dirt off the whole specimen, not a dig down to a deeper stratum.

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
  const [settings, setSettings] = useState(loadSettings);
  const [showAbout, setShowAbout] = useState(() => !settings.seenIntro);
  const [dig, setDig] = useState(null); // { specimen, fineOrder, coverage, isPlaceholder, seed }
  const [mode, setMode] = useState('daily'); // 'daily' | 'practice'
  const [dailyGame, setDailyGame] = useState(() => loadGame(category, dateKey));
  const [practice, setPractice] = useState(() => loadPractice(category, dateKey));
  const [stats, setStats] = useState(() => loadStats(category, dateKey));
  const [message, setMessage] = useState('');
  const [hintJustShown, setHintJustShown] = useState(false);

  const daily = useMemo(() => dailyPuzzle(category, dateKey), [category, dateKey]);
  const isPractice = mode === 'practice' && practice;
  const puzzle = isPractice ? ALL_PUZZLES.find((p) => p.common_name === practice.name && p.category === category) : daily;
  const game = isPractice ? practice.game : dailyGame;
  // Practice digs a different pattern per specimen and per cycle through the library.
  const seed = isPractice ? `practice-${category}-${practice.name}-${practice.cycle}` : `${dateKey}-${category}`;
  const index = useMemo(() => buildIndex(guessPool(category)), [category]);
  const number = dailyNumber(category, dateKey);

  // Reload saved progress whenever the day or tab changes.
  useEffect(() => {
    setDailyGame(loadGame(category, dateKey));
    setPractice(loadPractice(category, dateKey));
    setStats(loadStats(category, dateKey));
    setMessage('');
  }, [category, dateKey]);

  const changeSettings = useCallback((patch) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      saveSettings(next);
      return next;
    });
  }, []);

  const closeAbout = useCallback(() => {
    setShowAbout(false);
    changeSettings({ seenIntro: true });
  }, [changeSettings]);

  const switchMode = (m) => {
    setMode(m);
    setMessage('');
  };

  const onNextPractice = () => {
    setMessage('');
    setPractice(nextPractice(category, dateKey, practice));
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  // Load the image and precompute every brush's mask for this seed.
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
      if (isPractice) {
        // Practice never touches the daily game, streak or stats.
        const state = { ...practice, game: next };
        setPractice(state);
        savePractice(category, state);
        return;
      }
      setDailyGame(next);
      saveGame(category, dateKey, next);
      setStats(loadStats(category, dateKey));
    },
    [category, dateKey, isPractice, practice],
  );

  const playing = game.status === 'playing';
  // Family-tree hints show if they're switched on, or were on for a guess in this game.
  const treeHints = settings.treeHints || !!game.treeHints;
  const missCount = game.guesses.length - (game.status === 'won' ? 1 : 0);

  // Switching hints on mid-game reveals closeness for guesses already made: note that.
  useEffect(() => {
    if (settings.treeHints && playing && missCount > 0 && !game.treeHints) update({ ...game, treeHints: true });
  }, [settings.treeHints, playing, missCount, game, update]);

  // Optional habitat hint: free (no brush cost) but recorded, and shown in the share result.
  const onHint = () => {
    if (!playing || game.hintUsed) return;
    update({ ...game, hintUsed: true });
    setHintJustShown(true);
    setTimeout(() => setHintJustShown(false), 1600);
  };

  const onBrush = () => {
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
    setMessage('');
    if (answer === puzzle.common_name) {
      update({ ...game, guesses, history: [...game.history, 'win'], status: 'won' });
      return;
    }
    const marked = settings.treeHints ? { treeHints: true } : {};
    if (game.layer >= LAYER_COUNT) {
      update({ ...game, ...marked, guesses, history: [...game.history, 'miss'], status: 'lost' });
    } else {
      update({ ...game, ...marked, guesses, layer: game.layer + 1, history: [...game.history, 'miss'] });
    }
  };

  if (!puzzle) {
    return <main className="app"><p>No specimens loaded for “{category}”.</p></main>;
  }

  const brush = playing ? game.layer : LAYER_COUNT;
  const share = shareText({
    game,
    puzzle,
    category: enabledCategories.length > 1 ? category : null,
    dateKey,
    number,
    streak: stats.streak,
    layerCount: LAYER_COUNT,
  });
  const pct = dig ? Math.round((playing ? dig.coverage[game.layer - 1] : 1) * 100) : null;
  const habitatShown = !playing || game.hintUsed;
  const pastMisses = game.guesses.length > (game.status === 'won' ? 1 : 0);

  return (
    <main className="app">
      <header className="top">
        <div>
          <h1>Skeletal</h1>
          <p className="kicker">
            {isPractice
              ? `PRACTICE · SPECIMEN ${practice.seen.length} OF ${practice.total}`
              : (
                <>
                  <span className="wide-only">FIELD JOURNAL · </span>
                  No. {String(number).padStart(3, '0')} · {shortDate(dateKey)}
                </>
              )}
          </p>
        </div>
        <div className="top-right">
          <span className="pill" title={`Current streak · best ${stats.maxStreak}`} aria-label={`Streak ${stats.streak}`}>
            <FlameIcon /> {stats.streak}
          </span>
          <button className="round-btn" onClick={() => setShowAbout(true)} aria-label="How to play, settings and credits">
            <InfoIcon />
          </button>
        </div>
      </header>

      <nav className="mode-tabs" aria-label="Mode">
        <button className={mode === 'daily' ? 'active' : ''} aria-pressed={mode === 'daily'} onClick={() => switchMode('daily')}>
          Today&apos;s dig
        </button>
        <button
          className={mode === 'practice' ? 'active' : ''}
          aria-pressed={mode === 'practice'}
          onClick={() => switchMode('practice')}
          disabled={!practice}
          title="Unlimited digs; doesn't affect your streak"
        >
          Practice
        </button>
      </nav>

      {enabledCategories.length > 1 && (
        <nav className="mode-tabs cat-tabs" aria-label="Category">
          {enabledCategories.map((c) => (
            <button key={c.id} className={c.id === category ? 'active' : ''} onClick={() => setCategory(c.id)}>
              {c.label}
            </button>
          ))}
        </nav>
      )}

      <div className="board">
        {dig ? (
          <DigCanvas
            seed={dig.seed}
            specimen={dig.specimen}
            fineOrder={dig.fineOrder}
            progress={brush}
            label={`Excavation site, brush ${brush} of ${LAYER_COUNT}`}
          />
        ) : (
          <div className="dig-canvas loading">Brushing away dust…</div>
        )}
        {habitatShown && (
          <span className={hintJustShown ? 'board-tag flash' : 'board-tag'}>
            <CompassIcon size={12} /> {puzzle.habitat_group}
          </span>
        )}
        {dig?.isPlaceholder && (
          <span className="placeholder-note">placeholder{playing ? '' : `: add public${puzzle.image_path}`}</span>
        )}
      </div>

      <div className="dig-meta">
        <ol className="brushes" aria-hidden="true">
          {Array.from({ length: LAYER_COUNT }, (_, i) => (
            <li key={i} className={i < brush ? (playing && i === brush - 1 ? 'used current' : 'used') : ''} />
          ))}
        </ol>
        <span>
          Brush {brush} of {LAYER_COUNT}
          {pct !== null && <> · {pct}% uncovered</>}
        </span>
      </div>

      {playing ? (
        <>
          <GuessInput index={index} onGuess={onGuess} onUnknown={onUnknown} disabled={!playing} />
          <div className="actions">
            {game.hintUsed ? (
              <span className={hintJustShown ? 'btn revealed flash' : 'btn revealed'} role="status">
                <CompassIcon /> <span className="wide-only">Habitat: </span>
                <strong>{puzzle.habitat_group}</strong>
              </span>
            ) : (
              <button className="btn" onClick={onHint} title="Free, but noted in your shared result">
                <CompassIcon /> Habitat hint
              </button>
            )}
            <button className="btn" onClick={onBrush} disabled={game.layer >= LAYER_COUNT}>
              <BrushIcon /> Brush away more
            </button>
          </div>
          {game.layer >= LAYER_COUNT && <p className="note-line">Fully uncovered. One last guess!</p>}
          {message && (
            <p className="note-line" role="status">
              {message}
            </p>
          )}
          <FieldNotes guesses={game.guesses} answer={puzzle.common_name} treeHints={treeHints} playing />
        </>
      ) : (
        <>
          <ResultPanel
            puzzle={puzzle}
            game={game}
            stats={isPractice ? null : stats}
            number={isPractice ? null : number}
            dateKey={dateKey}
            share={isPractice ? null : share}
            treeHints={!!game.treeHints}
            onNext={isPractice ? onNextPractice : null}
          />
          {pastMisses && <FieldNotes guesses={game.guesses} answer={puzzle.common_name} treeHints={treeHints} />}
        </>
      )}

      <footer>
        <button className="link" onClick={() => setShowAbout(true)}>
          How to play · Settings · Credits
        </button>
      </footer>

      {showAbout && (
        <CreditsModal
          puzzles={ALL_PUZZLES}
          dateKey={dateKey}
          settings={settings}
          onSettings={changeSettings}
          firstVisit={!settings.seenIntro}
          onClose={closeAbout}
        />
      )}
    </main>
  );
}
