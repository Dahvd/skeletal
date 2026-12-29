import { useRef, useState } from 'react';
import { resolveGuess } from '../lib/match.js';

/**
 * Free-text guess box. No browsable list: exact names submit straight away, likely typos
 * get a "Did you mean …?" prompt, and unknown names are reported without costing a layer.
 *   onGuess(commonName)  a resolved guess
 *   onUnknown(text)      nothing close to a known animal
 */
export default function GuessInput({ index, onGuess, onUnknown, onFocus, disabled }) {
  const [text, setText] = useState('');
  const [suggestions, setSuggestions] = useState(null);
  const inputRef = useRef(null);

  const finish = (answer) => {
    onGuess(answer);
    setText('');
    setSuggestions(null);
    inputRef.current?.focus();
  };

  const submit = () => {
    const v = text.trim();
    if (!v) return;
    // Enter again on an open prompt accepts the top suggestion.
    if (suggestions?.length) {
      finish(suggestions[0]);
      return;
    }
    const r = resolveGuess(v, index);
    if (!r) {
      onUnknown(v);
      inputRef.current?.select();
    } else if (r.answer) {
      finish(r.answer);
    } else {
      setSuggestions(r.suggestions);
    }
  };

  return (
    <div className="guess-wrap">
      <form
        className="guess"
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
      >
        <input
          ref={inputRef}
          type="text"
          value={text}
          disabled={disabled}
          placeholder="Name the animal…"
          aria-label="Your guess"
          autoComplete="off"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck="false"
          enterKeyHint="go"
          onChange={(e) => {
            setText(e.target.value);
            setSuggestions(null);
          }}
          onKeyDown={(e) => e.key === 'Escape' && setSuggestions(null)}
          onFocus={onFocus}
        />
        <button type="submit" className="btn primary" disabled={disabled || !text.trim()}>
          Guess
        </button>
      </form>
      {suggestions && (
        <div className="did-you-mean" role="status">
          <span>Did you mean:</span>
          {suggestions.map((s, i) => (
            <button key={s} type="button" className={i === 0 ? 'chip primary' : 'chip'} onClick={() => finish(s)}>
              {s}
            </button>
          ))}
          <button
            type="button"
            className="link"
            onClick={() => {
              setSuggestions(null);
              inputRef.current?.focus();
            }}
          >
            No
          </button>
        </div>
      )}
    </div>
  );
}
