// Specimen review page. Data comes from review_server.py:
//   animals  - candidates.json for every searched animal
//   picks    - suggested picks {slug: {pick, reason, unsure, notes: {candidateId: text}}}
//   choices  - your overrides {slug: {pick} | {skip: true}}
// The effective pick is: your skip > your pick > suggested pick > best automatic score.

let data = { animals: [], picks: {}, choices: {} };
let choices = {};
let filter = new URLSearchParams(location.search).get('filter') || 'all';
let dirty = false;

const $ = (sel) => document.querySelector(sel);
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

function suggested(a) {
  const p = data.picks[a.slug];
  if (p?.pick) return p.pick;
  return a.candidates.find((c) => c.cutout)?.id ?? a.candidates[0]?.id ?? null;
}

function effective(a) {
  const ch = choices[a.slug];
  if (ch?.skip) return null;
  return ch?.pick ?? suggested(a);
}

function status(a) {
  const ch = choices[a.slug];
  if (ch?.skip) return 'skipped';
  if (ch?.pick && ch.pick !== suggested(a)) return 'changed';
  if (ch?.pick) return 'picked';
  if (!ch && a.candidates.length) return 'todo';
  if (!a.candidates.length) return 'none';
  if (data.picks[a.slug]?.unsure) return 'unsure';
  if (!data.picks[a.slug]) return 'auto';
  return 'ok';
}

const FILTERS = [
  ['all', 'All'],
  ['todo', 'Not picked yet'],
  ['unsure', 'Unsure'],
  ['changed', 'Changed by me'],
  ['skipped', 'Skipped'],
  ['none', 'No candidates'],
];

function renderFilters() {
  const counts = {};
  for (const a of data.animals) counts[status(a)] = (counts[status(a)] || 0) + 1;
  $('#filters').innerHTML = FILTERS.map(([k, label]) => {
    const n = k === 'all' ? data.animals.length : counts[k] || 0;
    return `<button data-f="${k}" class="${filter === k ? 'active' : ''}">${label} (${n})</button>`;
  }).join('');
  const picked = data.animals.filter((a) => effective(a)).length;
  $('#summary').textContent = `${data.animals.length} animals searched · ${picked} with a pick`;
}

function candCard(a, c, eff) {
  const pick = data.picks[a.slug];
  const isSuggested = suggested(a) === c.id;
  const isMine = choices[a.slug]?.pick === c.id;
  const lic = c.license_info || {};
  const note = pick?.notes?.[c.id] || (isSuggested && pick?.reason) || '';
  // Cutouts are made only after you pick, so most cards show just the photo.
  const cut = c.cutout
    ? `<img loading="lazy" src="/raw_images/candidates/${a.slug}/${c.cutout}" alt="cutout">`
    : c.error ? `<div class="nocut">cutout failed</div>` : '';
  const m = c.metrics;
  return `
    <div class="cand ${eff === c.id ? 'chosen' : ''} ${choices[a.slug]?.skip ? 'skipped' : ''}" data-slug="${a.slug}" data-id="${c.id}">
      <div class="badges">
        ${isSuggested ? '<span class="badge star">★ suggested</span>' : ''}
        ${isMine ? '<span class="badge mine">✓ yours</span>' : ''}
      </div>
      <div class="imgs ${cut ? '' : 'single'}">
        <img loading="lazy" src="/raw_images/candidates/${a.slug}/${c.id}_raw.jpg" alt="original">
        ${cut}
      </div>
      <div class="meta">
        <span class="lic ${lic.trust === 'low' ? 'low' : ''}">${esc(lic.license)}</span>${c.drawing ? ' · <span class="drawn">drawing</span>' : ''}${c.in_game ? ' · <span class="ingame">in game now</span>' : ''}
        · ${esc((c.creator || 'unknown').slice(0, 60))}
        · <a href="${esc(c.page_url)}" target="_blank" rel="noopener" onclick="event.stopPropagation()">Commons ↗</a><br>
        score ${c.score}${m ? ` · ${m.pieces} piece${m.pieces === 1 ? '' : 's'}${m.touches_edge > 0.01 ? ' · touches edge' : ''}` : ''}
        ${note ? `<br><span class="note">${esc(note)}</span>` : ''}
      </div>
    </div>`;
}

function render() {
  renderFilters();
  const shown = data.animals.filter((a) => filter === 'all' || status(a) === filter);
  if (!shown.length) {
    $('#list').innerHTML = `<div class="empty">${data.animals.length ? 'Nothing in this filter.' : 'No candidates yet. Run find_candidates.py first.'}</div>`;
    return;
  }
  $('#list').innerHTML = shown.map((a) => {
    const st = status(a);
    const eff = effective(a);
    const pick = data.picks[a.slug];
    const pills = {
      unsure: '<span class="pill unsure">unsure</span>',
      changed: '<span class="pill changed">changed by you</span>',
      skipped: '<span class="pill skipped">skipped</span>',
      none: '<span class="pill skipped">no usable images</span>',
      auto: '<span class="pill">automatic suggestion only</span>',
    }[st] || '';
    return `
      <section class="animal">
        <header>
          <h2>${esc(a.animal)}</h2>
          <span class="muted"><em>${esc(a.scientific_name || '')}</em></span>
          ${pills}
          <span class="spacer"></span>
          ${choices[a.slug] ? `<button class="btn" data-reset="${a.slug}">Undo my change</button>` : ''}
          <button class="btn" data-skip="${a.slug}">${choices[a.slug]?.skip ? 'Un-skip' : 'Skip animal'}</button>
        </header>
        ${pick?.reason ? `<p class="reason">★ ${esc(pick.reason)}</p>` : ''}
        <div class="grid">${a.candidates.map((c) => candCard(a, c, eff)).join('')}</div>
        <details><summary class="muted">${a.rejected.length} rejected before download</summary>
          <ul>${a.rejected.map((r) => `<li><a href="${esc(r.page_url)}" target="_blank" rel="noopener">${esc(r.title.replace(/^File:/, ''))}</a>: ${esc(r.reason)}</li>`).join('')}</ul>
        </details>
      </section>`;
  }).join('');
}

function markDirty() {
  dirty = true;
  $('#dirty').textContent = 'Unsaved changes';
}

document.addEventListener('click', (e) => {
  const f = e.target.closest('[data-f]');
  if (f) { filter = f.dataset.f; render(); return; }
  const skip = e.target.closest('[data-skip]');
  if (skip) {
    const s = skip.dataset.skip;
    choices[s] = choices[s]?.skip ? undefined : { skip: true };
    if (!choices[s]) delete choices[s];
    markDirty(); render(); return;
  }
  const reset = e.target.closest('[data-reset]');
  if (reset) { delete choices[reset.dataset.reset]; markDirty(); render(); return; }
  const card = e.target.closest('.cand');
  if (card) {
    const a = data.animals.find((x) => x.slug === card.dataset.slug);
    choices[a.slug] = { pick: card.dataset.id }; // always explicit, even when it matches the ★
    markDirty(); render();
  }
});

$('#save').addEventListener('click', async () => {
  const r = await fetch('/api/choices', { method: 'POST', body: JSON.stringify(choices) });
  const j = await r.json();
  dirty = false;
  $('#dirty').textContent = j.ok ? `Saved ✓ (${j.saved} change${j.saved === 1 ? '' : 's'})` : 'Save failed';
});

window.addEventListener('beforeunload', (e) => { if (dirty) e.preventDefault(); });

fetch('/api/data').then((r) => r.json()).then((d) => {
  data = d;
  choices = { ...d.choices };
  render();
});
