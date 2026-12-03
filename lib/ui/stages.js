// The Process list: a row per step (#s1 … with its badge #b1 … and log #o1 …), each opening onto
// the step's explanation, its log, and the optional image previews (.tex-row) and settings table
// (tbody). renderSteps() draws a route's rows; stageLog() returns the `report` a converter writes
// to (see lib/convert/common.js).

import { escapeHtml } from '../format.js';
import { imageToCanvas, maskToCanvas } from '../image.js';
import { setResult } from './result.js';

const $ = (id) => document.getElementById(id);

const LABELS = { wait: 'Pending', run: 'Running', ok: 'Done', err: 'Error' };
/** report.log levels -> the log's CSS classes. */
const LEVELS = { ok: 'g', accent: 'c', warn: 'w', error: 'r', dim: 'd', code: 'l' };
/** report.table fidelity -> [CSS class, label]. */
const FIDELITY = { dir: ['dir', 'direct'], apx: ['apx', 'approx'], non: ['non', 'none'], image: ['dir', 'image'] };
const MAX_PREVIEWS = 24;

/**
 * Draw the rows for a route's steps (from lib/ui/copy.js): [{name, sum, info, mats?, table?}].
 * `info` is trusted HTML; `table` is the settings table's column headings.
 */
export function renderSteps(steps, list = $('steps')) {
  list.classList.remove('started');
  list.replaceChildren(...steps.map((s, i) => {
    const n = i + 1;
    const li = document.createElement('li');
    li.innerHTML = `<details class="stg" id="s${n}">`
      + `<summary><span class="stg-n">${String(n).padStart(2, '0')}</span>`
      + `<span class="stg-text"><span class="stg-name">${escapeHtml(s.name)}</span><span class="stg-sum">${escapeHtml(s.sum)}</span></span>`
      + `<span class="stg-badge wait" id="b${n}">${LABELS.wait}</span></summary>`
      + `<div class="stg-body"><div class="stg-info">${s.info}</div>`
      + (s.mats ? '<div class="tex-row"></div>' : '')
      + (s.table ? `<div class="ptbl-wrap"><table class="ptbl"><thead><tr>${s.table.map((h) => `<th>${escapeHtml(h)}</th>`).join('')}</tr></thead><tbody></tbody></table></div>` : '')
      + `<div class="log" id="o${n}"></div></div></details>`;
    return li;
  }));
}

/** Preview card for a tip or texture: a canvas plus a caption ("<b>role</b> detail"). */
function imageCard(canvas, role, detail, light) {
  const card = document.createElement('div');
  card.className = 'tex-card';
  const shown = document.createElement('canvas');
  shown.width = canvas.width; shown.height = canvas.height;
  shown.getContext('2d').drawImage(canvas, 0, 0);
  shown.className = `${light ? 'light' : ''}${Math.max(canvas.width, canvas.height) < 160 ? ' px' : ''}`.trim();
  shown.setAttribute('role', 'img');
  shown.setAttribute('aria-label', `${role} ${detail}`);
  const lbl = document.createElement('div');
  lbl.className = 'tex-lbl';
  lbl.innerHTML = `<b>${escapeHtml(role)}</b> ${escapeHtml(detail)}`;
  card.append(shown, lbl);
  return card;
}

/**
 * count: how many steps the route has (its rows are already drawn).
 * Returns {report, reset(), clear(), fail(message) -> the failed step's element or null}.
 */
export function stageLog(count) {
  let running = 0;
  const previews = new Map(); // step -> {shown, offered}
  const block = (n) => $(`s${n}`);

  const badge = (n, state) => {
    const b = $(`b${n}`);
    b.className = `stg-badge ${state}`;
    b.textContent = LABELS[state];
    block(n).classList.remove('run', 'ok', 'err');
    if (state !== 'wait') block(n).classList.add(state);
  };

  const empty = (n) => {
    $(`o${n}`).replaceChildren();
    block(n).querySelector('.tex-row')?.replaceChildren();
    block(n).querySelector('tbody')?.replaceChildren();
    previews.delete(n);
  };

  const report = {
    stage(n, state) {
      badge(n, state);
      if (state === 'run') { running = n; empty(n); return; }
      if (running === n) running = 0;
      const p = previews.get(n);
      if (state === 'ok' && p && p.offered > p.shown) report.log(n, `(showing the first ${p.shown} of ${p.offered} images)`, 'dim');
    },

    /** Also mirrored in the result bar. */
    progress(n, done, total) {
      $(`b${n}`).textContent = `${LABELS.run} ${done}/${total}`;
      const name = block(n).querySelector('.stg-name');
      setResult({ state: 'run', title: `${name ? name.textContent : 'Working'}… ${done}/${total}` });
    },

    log(n, text, level = '') {
      const line = document.createElement('span');
      line.className = LEVELS[level] || '';
      line.textContent = `${text}\n`;
      // No auto-scroll: a finished log should open at its first line. fail() scrolls to an error.
      $(`o${n}`).appendChild(line);
    },

    preview(n, { role, label, kind = 'mask', image }) {
      const row = block(n).querySelector('.tex-row');
      if (!row) return;
      const p = previews.get(n) || { shown: 0, offered: 0 };
      previews.set(n, p);
      if (p.offered++ >= MAX_PREVIEWS) return;
      p.shown++;
      const img = typeof image === 'function' ? image() : image;
      const canvas = kind === 'rgba' ? imageToCanvas(img) : maskToCanvas(img, kind === 'gray' ? 'gray' : 'alpha');
      // Ink-on-transparent masks read best on paper; opaque images on the page's own dark.
      row.append(imageCard(canvas, role, label, kind === 'mask'));
    },

    table(n, rows) {
      const body = block(n).querySelector('tbody');
      if (!body) return;
      body.replaceChildren(...rows.map(([from, value, to, fidelity]) => {
        const tr = document.createElement('tr');
        for (const text of [from, value, to]) {
          const td = document.createElement('td');
          td.textContent = text;
          tr.append(td);
        }
        const [cls, label] = FIDELITY[fidelity] || ['unk', fidelity];
        const td = document.createElement('td');
        const tag = document.createElement('span');
        tag.className = cls;
        tag.textContent = label;
        td.append(tag);
        tr.append(td);
        return tr;
      }));
    },
  };

  const resetAll = () => {
    running = 0;
    for (let n = 1; n <= count; n++) { badge(n, 'wait'); empty(n); }
  };

  return {
    report,

    /** Every step back to pending and empty, for a new conversion. */
    reset() {
      resetAll();
      $('steps')?.classList.add('started');
    },

    /** Back to how the route first looked: pending, empty, nothing open. */
    clear() {
      resetAll();
      $('steps')?.classList.remove('started');
      for (let n = 1; n <= count; n++) block(n).open = false;
    },

    /** Mark whichever step is running as failed, with `message` at the end of its log, and open it. */
    fail(message) {
      if (!running) return null;
      const n = running;
      badge(n, 'err');
      report.log(n, `\n! ${message}`, 'error');
      running = 0;
      const el = block(n);
      el.open = true;
      const out = $(`o${n}`);
      requestAnimationFrame(() => { out.scrollTop = out.scrollHeight; });
      return el;
    },
  };
}
