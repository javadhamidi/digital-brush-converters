// The result bar (#result, under the panel's Process / Output tabs): what's happening, then the
// download. It stays in view while the panel scrolls (and sticks to the top of the window on
// narrow screens, where the page scrolls instead), so it doubles as the download dock.

const $ = (id) => document.getElementById(id);

const button = (a) => {
  const b = document.createElement('button');
  b.type = 'button';
  b.className = a.primary ? 'dl-btn' : 'ghost-btn';
  if (a.primary) b.innerHTML = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 4v12"/><path d="m6 10 6 6 6-6"/><path d="M4 20h16"/></svg>';
  b.append(a.label);
  b.addEventListener('click', a.onClick);
  return b;
};

/** state: 'run' | 'ok' | 'err'; actions: [{label, onClick, primary}]. */
export function setResult({ state, title, detail = '', actions = [] }) {
  const el = $('result');
  el.hidden = false;
  el.className = `result ${state}`;
  el.querySelector('.result-title').textContent = title;
  const d = el.querySelector('.result-detail');
  d.textContent = detail;
  d.hidden = !detail;
  el.querySelector('.result-actions').replaceChildren(...actions.map(button));
}

export function clearResult() {
  const el = $('result');
  el.hidden = true;
  el.className = 'result';
  el.querySelector('.result-actions').replaceChildren();
}

/** Put focus on the download button without scrolling the page. */
export function focusDownload() {
  $('result')?.querySelector('.dl-btn')?.focus({ preventScroll: true });
}

/**
 * While a new file is being made, the download button still holds the one made before it. Locking
 * it means a click in the meantime (e.g. straight after typing a new bundle name) can't save a
 * stale file. A finished result draws a fresh button.
 */
export function setDownloadsBusy(busy) {
  for (const b of document.querySelectorAll('#result .dl-btn')) b.disabled = busy;
}

export function download(blob, filename) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
