const a = (name) => (/^[aeiou]/i.test(name) ? 'an' : 'a');

/** The journal's running notes: one line per wrong guess, newest first. */
export default function FieldNotes({ guesses, answer, playing = false }) {
  const misses = guesses.filter((g) => g !== answer);

  if (!misses.length) {
    if (!playing) return null;
    return (
      <section className="notes" aria-label="Field notes">
        <p className="notes-empty">No notes yet. Each wrong guess brushes away more dirt.</p>
      </section>
    );
  }

  return (
    <section className="notes" aria-label="Field notes">
      <h2 className="notes-title">Field notes</h2>
      <ol aria-live="polite">
        {misses
          .map((name, i) => (
            <li key={name} className="note in">
              <span className="note-mark" aria-hidden="true">
                ✕
              </span>
              <span>
                <strong>
                  Not {a(name)} {name}.
                </strong>{' '}
                {i === misses.length - 1 && playing ? 'More dirt brushed away.' : ''}
              </span>
            </li>
          ))
          .reverse()}
      </ol>
    </section>
  );
}
