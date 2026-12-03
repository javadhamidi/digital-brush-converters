// "Your brushes": a card per converted brush (sample stroke, name, file, what carried over), with
// search, a roll-up of what didn't carry over, and per-brush tick boxes and renaming. The cards
// are keyed by their index in the route's items; brushChoices() reads back what the person chose.

import { escapeHtml } from '../format.js';

const $ = (id) => document.getElementById(id);

const WARN_SEP = '\u0001';
const ROLL_SHOWN = 6;
const CHANGED = 'brushes:selection';

/**
 * A warning with its quoted names blanked, so per-file variants group together in the roll-up:
 * "uses Procreate's built-in shape 'Hard.png', which…" -> "uses Procreate's built-in shape …, which…".
 * Only quotes after a space or bracket count, so the apostrophe in "Procreate's" is left alone.
 */
export const warnKind = (w) => w.replace(/(^|[\s(])'[^']+'/g, '$1…');

/** A brush name without decorative runs of dashes etc. ("——— DRAW ———-" -> "DRAW"). */
export function displayName(name) {
  const trimmed = String(name).replace(/^[\s\-–—_=~*#.·•|]+|[\s\-–—_=~*#.·•|]+$/g, '');
  return trimmed || String(name);
}

/** Keys of brushes the person unticked. Survives redrawing the cards, e.g. new thumbnail colours. */
const excluded = new Set();
/** Keys of brushes whose details are open, so they stay open when the cards are redrawn. */
const opened = new Set();
/** Key -> the new name the person typed on that brush's card. */
const renamed = new Map();
const filter = { q: '', onlyWarn: false, warning: null };

const changed = () => document.dispatchEvent(new CustomEvent(CHANGED));

/**
 * Runs fn when a brush is ticked, unticked or renamed, or a bulk select changes several at once.
 * Returns a function that stops it.
 */
export function onBrushesChange(fn) {
  document.addEventListener(CHANGED, fn);
  return () => document.removeEventListener(CHANGED, fn);
}

/** What the person chose for each of the first `count` brushes: [{include, rename}] (rename: null if not renamed). */
export const brushChoices = (count) => Array.from({ length: count }, (_, key) => ({
  include: !excluded.has(key), rename: renamed.get(key) ?? null,
}));

/** Draw a card per item ({name, filename, thumbnail, mapped, warnings}), keeping ticks, renames and open details. */
export function showBrushes(items) {
  $('cards')?.replaceChildren(...items.map((it, key) => brushCard({ ...it, key })));
}

/** Show the file name each brush will get (after renames), aligned with the items. */
export function setBrushFiles(files) {
  files.forEach((name, key) => {
    const file = document.querySelector(`.brush-card[data-key="${key}"] .bc-file`);
    if (file) file.textContent = name;
  });
}

/** Forget the last conversion's cards and choices. */
export function resetBrushes() {
  excluded.clear();
  opened.clear();
  renamed.clear();
  Object.assign(filter, { q: '', onlyWarn: false, warning: null });
  const q = document.querySelector('.bt-search'), only = document.querySelector('.bt-warn');
  if (q) q.value = '';
  if (only) only.checked = false;
  $('cards')?.replaceChildren();
}

function setPicked(cards, on) {
  for (const c of cards) {
    const key = Number(c.dataset.key);
    if (on) excluded.delete(key); else excluded.add(key);
    c.classList.toggle('off', !on);
    const box = c.querySelector('.bc-pick input');
    if (box) box.checked = on;
  }
  changed();
}

/**
 * Keeps the "Your brushes" section in step with #cards: hidden until there are cards, and with
 * more than one, a toolbar (search, warnings only, select shown / clear shown) and a roll-up of
 * what didn't carry over across all of them. False when the page has no such section.
 */
export function setupBrushList() {
  const section = $('brushes'), grid = $('cards');
  if (!section || !grid) return false;
  const tools = document.createElement('div');
  tools.className = 'brush-tools';
  tools.hidden = true;
  tools.innerHTML = '<div class="bt-row bt-find">'
    + '<input type="search" class="bt-search" placeholder="Search brushes" aria-label="Search brushes" autocomplete="off">'
    + '<label class="bt-check"><input type="checkbox" class="bt-warn"> Only with warnings</label></div>'
    + '<div class="bt-row"><span class="bt-count" aria-live="polite"></span>'
    + '<button type="button" class="link-btn bt-details">Show details</button>'
    + '<button type="button" class="link-btn" data-pick="1">Select shown</button>'
    + '<button type="button" class="link-btn" data-pick="0">Clear shown</button></div>'
    + '<div class="bt-roll" hidden></div>';
  grid.before(tools);
  const search = tools.querySelector('.bt-search'), only = tools.querySelector('.bt-warn');
  const count = tools.querySelector('.bt-count'), roll = tools.querySelector('.bt-roll');
  const details = tools.querySelector('.bt-details');
  const cardsNow = () => [...grid.children];
  let rollAll = false;
  const syncDetails = () => {
    const shown = cardsNow().filter((c) => !c.hidden);
    const allOpen = shown.length > 0 && shown.every((c) => c.querySelector('.bc-more')?.open);
    details.textContent = allOpen ? 'Hide details' : 'Show details';
  };

  const apply = () => {
    const needle = filter.q.trim().toLowerCase();
    const cards = cardsNow();
    let shown = 0;
    for (const c of cards) {
      const ok = (!needle || c.dataset.name.includes(needle))
        && (!filter.onlyWarn || c.dataset.warn === '1')
        && (!filter.warning || c.dataset.warns.split(WARN_SEP).includes(filter.warning));
      c.hidden = !ok;
      if (ok) shown++;
    }
    const total = cards.length;
    count.textContent = `${shown === total ? total : `${shown} of ${total}`} brush${total === 1 ? '' : 'es'}`
      + (excluded.size ? ` · ${excluded.size} left out` : '');
    for (const b of roll.querySelectorAll('.bt-w')) b.setAttribute('aria-pressed', String(b.dataset.w === filter.warning));
    syncDetails();
  };

  /** The roll-up: one row per kind of warning, most common first, each a filter for the cards. */
  const drawRoll = (counts, total) => {
    roll.hidden = !counts.size;
    roll.replaceChildren();
    if (!counts.size) return;
    const head = document.createElement('div');
    head.className = 'bt-roll-head';
    head.textContent = `What didn’t carry over, across ${total} brushes`;
    const hint = document.createElement('span');
    hint.textContent = ' · click a line to show just those brushes';
    head.append(hint);
    const list = document.createElement('ul');
    list.className = 'bt-list';
    const sorted = [...counts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]));
    for (const [i, [w, n]] of sorted.entries()) {
      // Collapsed, the list keeps the top rows plus whichever row is filtering the cards.
      if (!rollAll && i >= ROLL_SHOWN && w !== filter.warning) continue;
      const b = document.createElement('button');
      b.type = 'button';
      b.className = 'bt-w';
      b.dataset.w = w;
      const num = document.createElement('b');
      num.textContent = n;
      const text = document.createElement('span');
      text.textContent = w;
      b.append(num, text);
      b.addEventListener('click', () => { filter.warning = filter.warning === w ? null : w; apply(); });
      const li = document.createElement('li');
      li.append(b);
      list.append(li);
    }
    roll.append(head, list);
    if (sorted.length > ROLL_SHOWN) {
      const more = document.createElement('button');
      more.type = 'button';
      more.className = 'link-btn bt-all';
      more.textContent = rollAll ? 'Show fewer' : `Show all ${sorted.length}`;
      more.addEventListener('click', () => { rollAll = !rollAll; drawRoll(counts, total); apply(); });
      roll.append(more);
    }
  };

  const render = () => {
    const cards = cardsNow();
    section.hidden = !cards.length;
    grid.classList.toggle('single', cards.length < 2);
    tools.hidden = cards.length < 2;
    tools.querySelector('.bt-find').hidden = cards.length <= 8; // searching a handful is just scrolling
    // A lone brush has the room to show everything.
    if (cards.length === 1) cards[0].querySelector('.bc-more')?.setAttribute('open', '');
    const counts = new Map();
    for (const c of cards) {
      for (const w of c.dataset.warns ? c.dataset.warns.split(WARN_SEP) : []) counts.set(w, (counts.get(w) || 0) + 1);
    }
    if (filter.warning && !counts.has(filter.warning)) filter.warning = null;
    drawRoll(counts, cards.length);
    apply();
  };

  search.addEventListener('input', () => { filter.q = search.value; apply(); });
  only.addEventListener('change', () => { filter.onlyWarn = only.checked; apply(); });
  tools.addEventListener('click', (e) => {
    const pick = e.target.dataset?.pick;
    if (pick === undefined) return;
    setPicked(cardsNow().filter((c) => !c.hidden && c.dataset.key !== undefined), pick === '1');
  });
  details.addEventListener('click', () => {
    const shown = cardsNow().filter((c) => !c.hidden);
    const open = !shown.every((c) => c.querySelector('.bc-more')?.open);
    for (const c of shown) { const d = c.querySelector('.bc-more'); if (d) d.open = open; }
    syncDetails();
  });
  // 'toggle' doesn't bubble, so listen in the capture phase. Remembering which cards are open
  // keeps them open when the cards are redrawn (e.g. new thumbnail colours).
  grid.addEventListener('toggle', (e) => {
    const key = e.target.closest?.('.brush-card')?.dataset.key;
    if (key !== undefined) { if (e.target.open) opened.add(Number(key)); else opened.delete(Number(key)); }
    syncDetails();
  }, true);
  onBrushesChange(apply);
  new MutationObserver(render).observe(grid, { childList: true });
  render();
  return true;
}

const PENCIL = '<svg viewBox="0 0 16 16" width="13" height="13" aria-hidden="true"><path d="M11.3 1.7a1.5 1.5 0 0 1 2.1 0l.9.9a1.5 1.5 0 0 1 0 2.1L5.6 13.4 1.5 14.5l1.1-4.1z" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linejoin="round"/><path d="M9.8 3.2l3 3" stroke="currentColor" stroke-width="1.5"/></svg>';

/**
 * The card's title: the brush name (decorative dashes trimmed) and a pencil that swaps the title
 * for a text field. Enter or leaving the field keeps the new name, Escape drops it, and an empty
 * field goes back to the original.
 */
function cardTitle(card, name, key) {
  const title = document.createElement('div');
  title.className = 'bc-title';
  const current = () => renamed.get(key) ?? name;
  const draw = () => {
    const now = current();
    const isRenamed = now !== name;
    const label = document.createElement('span');
    label.className = `bc-name${isRenamed ? ' renamed' : ''}`;
    label.textContent = isRenamed ? now : displayName(name);
    label.title = isRenamed ? `${now} (renamed from “${name}”)` : name;
    title.replaceChildren(label);
    card.dataset.name = `${now} ${name} ${card.querySelector('.bc-file')?.textContent || ''}`.toLowerCase();
    const pen = document.createElement('button');
    pen.type = 'button';
    pen.className = 'bc-rename';
    pen.title = 'Rename';
    pen.setAttribute('aria-label', `Rename ${now}`);
    pen.innerHTML = PENCIL;
    pen.addEventListener('click', edit);
    label.addEventListener('click', edit);
    title.append(pen);
  };
  const edit = () => {
    const input = document.createElement('input');
    input.className = 'bc-name-input';
    input.value = current();
    input.placeholder = name;
    input.maxLength = 120;
    input.spellcheck = false;
    input.setAttribute('aria-label', `New name for ${name} (empty keeps the original)`);
    let done = false;
    const finish = (keep) => {
      if (done) return;
      done = true;
      const before = current();
      if (keep) {
        const v = input.value.trim();
        if (!v || v === name) renamed.delete(key); else renamed.set(key, v);
      }
      const hadFocus = document.activeElement === input;
      draw();
      if (hadFocus) title.querySelector('.bc-rename')?.focus();
      if (current() !== before) changed();
    };
    input.addEventListener('keydown', (e) => {
      if (e.key === 'Enter') { e.preventDefault(); finish(true); }
      if (e.key === 'Escape') { e.preventDefault(); finish(false); }
    });
    input.addEventListener('blur', () => finish(true));
    title.replaceChildren(input);
    input.focus();
    input.select();
  };
  draw();
  return title;
}

const ICON_OK = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
const ICON_LOST = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" aria-hidden="true"><path d="M5 12h14"/></svg>';

/**
 * One brush's row: tick box, sample stroke, name, file, and a disclosure whose summary says
 * whether everything carried over, opening onto what did and what didn't.
 */
function brushCard({ name, filename, thumbnail, mapped = [], warnings = [], key }) {
  const card = document.createElement('div');
  card.className = 'brush-card';
  card.dataset.key = key;
  const unique = [...new Set(warnings)];
  card.dataset.warn = unique.length ? '1' : '0';
  card.dataset.warns = [...new Set(unique.map(warnKind))].join(WARN_SEP);
  const cv = document.createElement('canvas');
  cv.className = 'bc-thumb';
  cv.width = thumbnail.width; cv.height = thumbnail.height;
  cv.getContext('2d').drawImage(thumbnail, 0, 0);
  cv.setAttribute('role', 'img');
  cv.setAttribute('aria-label', `Sample stroke for ${name}`);
  const body = document.createElement('div');
  body.className = 'bc-body';
  const file = document.createElement('div');
  file.className = 'bc-file';
  file.textContent = filename;
  file.title = filename;
  const more = document.createElement('details');
  more.className = 'bc-more';
  if (opened.has(key)) more.open = true;
  const ok = mapped.length, bad = unique.length;
  const sum = document.createElement('summary');
  sum.className = bad ? 'lost' : 'all';
  sum.setAttribute('aria-label', `${ok} carried over${bad ? `, ${bad} didn't` : ''}: details`);
  sum.innerHTML = bad ? `${ICON_LOST}<span>${bad} not carried over</span>` : `${ICON_OK}<span>Everything carried over</span>`;
  const list = document.createElement('ul');
  list.innerHTML = [...unique.map((w) => `<li class="x">${escapeHtml(w)}</li>`),
    ...mapped.map((m) => `<li class="m">${escapeHtml(m)}</li>`)].join('');
  more.append(sum, list);
  body.append(file, more);
  body.prepend(cardTitle(card, name, key));
  const pick = document.createElement('label');
  pick.className = 'bc-pick';
  pick.title = 'Include this brush in the download';
  const box = document.createElement('input');
  box.type = 'checkbox';
  box.checked = !excluded.has(key);
  box.setAttribute('aria-label', `Include ${name}`);
  card.classList.toggle('off', !box.checked);
  box.addEventListener('change', () => setPicked([card], box.checked));
  pick.append(box);
  card.append(pick, cv, body);
  return card;
}
