import { closeness } from '../lib/taxonomy.js';

const a = (name) => (/^[aeiou]/i.test(name) ? 'an' : 'a');

/**
 * The journal's running notes: one line per wrong guess, newest first. With family-tree
 * hints on, each line says how closely the guess is related to the specimen.
 */
export default function FieldNotes({ guesses, answer, treeHints, playing = false }) {
  const misses = guesses.filter((g) => g !== answer);

  if (!misses.length) {
    if (!playing) return null;
    return (
      <section className="notes" aria-label="Field notes">
        <p className="notes-empty">
          {treeHints
            ? 'No notes yet. Each wrong guess brushes away more dirt and tells you how close you were.'
            : 'No notes yet. Each wrong guess brushes away more dirt.'}
        </p>
      </section>
    );
  }

  return (
    <section className="notes" aria-label="Field notes">
      <h2 className="notes-title">Field notes</h2>
      <ol aria-live="polite">
        {misses
          .map((name, i) => {
            const hint = treeHints ? closeness(name, answer) : null;
            return (
              <li key={name} className="note in">
                <span className="note-mark" aria-hidden="true">
                  ✕
                </span>
                <span>
                  <strong>
                    Not {a(name)} {name}.
                  </strong>{' '}
                  {hint ? hint.text : i === misses.length - 1 && playing ? 'More dirt brushed away.' : ''}
                </span>
              </li>
            );
          })
          .reverse()}
      </ol>
    </section>
  );
}
