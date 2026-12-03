// The single-screen app. The From / To chips pick a converter (the route, kept in the URL hash as
// #procreate-to-krita); the drop zone takes files, switching to the right source app when they come
// from another one; the panel shows the route's steps (Process) and the converted brushes (Output).

import { detectFiles } from '../detect.js';
import { formatSize, plural } from '../format.js';
import { APPS, DEFAULT_ROUTE, SOURCES, TARGETS, findRoute, parseRoute, routeFrom, routeId } from '../nav.js';
import { setupBrushList } from './brushes.js';
import { COPY, PILLS, STATUS } from './copy.js';
import { setAccept, setDropFile, setupDrop } from './drop.js';
import { mountConverter } from './page.js';

const $ = (id) => document.getElementById(id);

const ICONS = {
  check: '<path d="M20 6 9 17l-5-5"/>',
  flask: '<path d="M10 2v7.5a2 2 0 0 1-.2.9L4.7 20.5a1 1 0 0 0 .9 1.5h12.8a1 1 0 0 0 .9-1.5l-5.1-10.1a2 2 0 0 1-.2-.9V2"/><path d="M8.5 2h7"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5"/><path d="M12 8h.01"/>',
};
const icon = (name, size = 14) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONS[name]}</svg>`;
const STATUS_ICON = { tested: 'check', experimental: 'flask', untested: 'info' };

/** Route modules, imported on first use. */
const modules = new Map();
function loadModule(r) {
  const id = routeId(r);
  if (!modules.has(id)) {
    const p = import(`../convert/${id}.js`).then((m) => m.default);
    p.catch(() => modules.delete(id));
    modules.set(id, p);
  }
  return modules.get(id);
}

/** The route on screen: {route, module, controller, files, ready (resolves once mounted)}. */
let current = null;
let switching = 0;

// ---- Route picker -------------------------------------------------------------------------

function chip(app, onClick) {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `chip app-${app}`;
  b.textContent = APPS[app].name;
  b.addEventListener('click', onClick);
  return b;
}

function buildPicker() {
  $('fromChips').replaceChildren(...SOURCES.map((app) => chip(app, () => {
    const r = current.route;
    if (app !== r.from) selectRoute(routeFrom(app, r.to));
  })));
  $('toChips').replaceChildren(...TARGETS.map((app) => chip(app, () => {
    const r = findRoute(current.route.from, app);
    if (r && app !== current.route.to) selectRoute(r);
  })));
  $('swap').addEventListener('click', () => {
    const back = findRoute(current.route.to, current.route.from);
    if (back) selectRoute(back);
  });
}

function drawPicker(r) {
  for (const b of $('fromChips').children) {
    const app = b.className.match(/app-(\w+)/)[1];
    b.setAttribute('aria-pressed', String(app === r.from));
  }
  for (const b of $('toChips').children) {
    const app = b.className.match(/app-(\w+)/)[1];
    const valid = !!findRoute(r.from, app);
    b.setAttribute('aria-pressed', String(app === r.to));
    b.disabled = !valid;
    b.title = valid ? '' : `No converter from ${APPS[r.from].name} to ${APPS[app].name}`;
  }
  const back = findRoute(r.to, r.from);
  const swap = $('swap');
  swap.disabled = !back;
  swap.title = back ? `Swap: ${APPS[r.to].name} to ${APPS[r.from].name}` : `No converter from ${APPS[r.to].name} to ${APPS[r.from].name}`;
}

// ---- The route's own wording -----------------------------------------------------------------

function drawRoute(r) {
  const id = routeId(r), copy = COPY[id], from = APPS[r.from], to = APPS[r.to];
  document.body.dataset.from = r.from;
  document.body.dataset.to = r.to;
  document.title = `${from.name} to ${to.name} · Brush Converters`;
  if (location.hash !== `#${id}`) history.replaceState(null, '', `#${id}`);
  drawPicker(r);

  $('dropTitle').textContent = `Drop ${from.name} brushes`;
  $('dropHint').textContent = copy.dropHint;
  $('dropPills').replaceChildren(...PILLS[r.from].map((t) => {
    const s = document.createElement('span');
    s.className = 'pill';
    s.textContent = t;
    return s;
  }));
  const st = STATUS[copy.status];
  const note = $('dropNote');
  note.hidden = !st.note;
  note.className = `drop-note ${copy.status}`;
  note.innerHTML = st.note ? icon(STATUS_ICON[copy.status], 16) : '';
  note.append(st.note || '');

  const badge = $('routeStatus');
  badge.className = `status ${copy.status}`;
  badge.innerHTML = icon(STATUS_ICON[copy.status]);
  badge.append(st.badge);

  $('aboutFrom').textContent = from.name;
  $('aboutTo').textContent = to.name;
  $('aboutIntro').innerHTML = copy.intro;
  const extra = $('aboutNote');
  extra.hidden = !(copy.caution || copy.note);
  extra.className = `about-note${copy.caution ? ' caution' : ''}`;
  extra.innerHTML = copy.caution || copy.note || '';
}

/**
 * Show route `r`. Files: convert these straight away (note: why they ended up here). Without
 * files, the files already in keep going if the source app is the same (switching only the target
 * converts them again); otherwise the drop zone starts empty.
 */
async function selectRoute(r, { files = null, note = '' } = {}) {
  const token = ++switching;
  const carry = files || (current && current.route.from === r.from ? current.files : null);
  current?.controller?.destroy();
  let mounted;
  current = { route: r, module: null, controller: null, files: null, ready: new Promise((ok) => { mounted = ok; }) };
  drawRoute(r);
  setDropFile('');
  $('dropMsg').textContent = '';
  setView('process');
  let module;
  try {
    module = await loadModule(r);
  } catch (e) {
    console.error(e);
    if (token === switching) setDropFile("This converter didn't load. Reload the page to try again.", 'err');
    return;
  }
  if (token !== switching) return;
  current.module = module;
  setAccept(module.accept);
  current.controller = mountConverter(module, COPY[routeId(r)], {
    result: (out, first) => {
      if (!first) return;
      if ($('cards').children.length) setView('output');
      else $('outEmptyText').textContent = "This converter doesn't draw previews. The download is ready above, and the steps under Process log what each brush kept.";
    },
    error: (step) => {
      setView('process');
      step?.scrollIntoView({ block: 'nearest' });
    },
    clear: () => {
      current.files = null;
      setDropFile('');
      $('dropMsg').textContent = '';
      setView('process');
    },
  });
  mounted();
  if (carry) run(carry, note);
}

// ---- Files ----------------------------------------------------------------------------------

/** Files dropped or chosen: convert them here, or switch to the converter for the app they came from. */
async function onFiles(list) {
  await current.ready;
  const token = switching;
  const r = current.route;
  setDropFile('Looking at what you dropped…');
  const { groups } = await detectFiles(list, window.JSZip).catch(() => ({ groups: [] }));
  if (token !== switching) return;
  // Loose tip images never switch the route: a lone PNG could be anything.
  const real = groups.filter((g) => !g.loose);
  if (real.length && !real.some((g) => g.app === r.from)) {
    const g = real[0];
    const next = routeFrom(g.app, r.to);
    const left = list.length - g.files.length;
    const note = `These look like ${APPS[g.app].name} brushes, so the converter switched to ${APPS[next.from].name} → ${APPS[next.to].name}.`
      + (left ? ` ${plural(left, 'other file')} left out.` : '');
    await selectRoute(next, { files: g.files, note });
    return;
  }
  run(list);
}

/** Convert `list` (File objects) with the route on screen, keeping only the files it reads. */
function run(list, note = '') {
  const { module, route } = current;
  const fits = list.filter((f) => module.accept.some((ext) => f.name.toLowerCase().endsWith(ext)));
  const left = list.length - fits.length;
  $('dropMsg').textContent = note || (fits.length && left ? `${plural(left, 'other file')} left out.` : '');
  if (!fits.length) {
    setDropFile(`That doesn't look like ${APPS[route.from].name} brushes. ${COPY[routeId(route)].hint}`, 'err');
    return;
  }
  current.files = fits;
  const size = formatSize(fits.reduce((s, f) => s + f.size, 0));
  setDropFile(`${fits.length === 1 ? fits[0].name : plural(fits.length, 'file')} (${size})`, 'ok');
  $('outEmptyText').textContent = 'Converted brushes appear here';
  setView('process');
  current.controller.convert(fits);
}

// ---- Process / Output ---------------------------------------------------------------------------

const scrolls = { process: 0, output: 0 };
let view = 'process';

function setView(next) {
  const body = $('panelBody');
  if (next !== view) { scrolls[view] = body.scrollTop; }
  for (const v of ['process', 'output']) {
    const on = v === next;
    const tab = $(`tab-${v}`);
    tab.setAttribute('aria-selected', String(on));
    tab.tabIndex = on ? 0 : -1;
    $(`view-${v}`).hidden = !on;
  }
  if (next !== view) body.scrollTop = scrolls[next];
  view = next;
}

function wireTabs() {
  const tabs = ['process', 'output'];
  for (const v of tabs) {
    const tab = $(`tab-${v}`);
    tab.addEventListener('click', () => setView(v));
    tab.addEventListener('keydown', (e) => {
      const i = tabs.indexOf(v);
      const to = { ArrowRight: tabs[(i + 1) % 2], ArrowLeft: tabs[(i + 1) % 2], Home: tabs[0], End: tabs[1] }[e.key];
      if (!to) return;
      e.preventDefault();
      setView(to);
      $(`tab-${to}`).focus();
    });
  }
  // The Output tab counts the brushes; its empty state shows until there are some.
  const cards = $('cards');
  new MutationObserver(() => {
    const n = cards.children.length;
    $('outCount').textContent = n ? String(n) : '';
    $('outEmpty').hidden = n > 0;
  }).observe(cards, { childList: true });
}

export function startApp() {
  setupBrushList();
  buildPicker();
  wireTabs();
  setupDrop({ onFiles: (list) => onFiles(list) });
  window.addEventListener('hashchange', () => {
    const r = parseRoute(location.hash);
    if (r && routeId(r) !== routeId(current.route)) selectRoute(r);
  });
  selectRoute(parseRoute(location.hash) || DEFAULT_ROUTE);
}
