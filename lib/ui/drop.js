// The drop zone (#drop): "Choose files", "Choose a folder", a click anywhere on the zone, or files
// and folders dropped anywhere on the page. It hands over File objects; the app decides which
// converter takes them (lib/ui/app.js).

const $ = (id) => document.getElementById(id);

function readEntries(reader) {
  return new Promise((ok, no) => reader.readEntries(ok, no));
}

async function filesFromEntry(entry, out) {
  if (entry.isFile) {
    out.push(await new Promise((ok, no) => entry.file(ok, no)));
  } else if (entry.isDirectory) {
    const reader = entry.createReader();
    for (let batch = await readEntries(reader); batch.length; batch = await readEntries(reader)) {
      for (const e of batch) await filesFromEntry(e, out);
    }
  }
}

/**
 * Files from a drop, folders included. Call it synchronously inside the drop handler: the
 * DataTransfer is only readable until the handler first yields.
 */
export async function filesFromDrop(dt) {
  const entries = [...dt.items].map((it) => it.webkitGetAsEntry?.()).filter(Boolean);
  if (!entries.some((en) => en.isDirectory)) return [...dt.files];
  const out = [];
  for (const en of entries) await filesFromEntry(en, out);
  return out;
}

/** File objects -> [{name, data: Uint8Array}], what the converters read. */
export function readFiles(files) {
  return Promise.all([...files].map(async (f) => ({ name: f.name, data: new Uint8Array(await f.arrayBuffer()) })));
}

/** The line under the zone's buttons: what's loaded ('ok'), what went wrong ('err'), or nothing. */
export function setDropFile(text = '', state = '') {
  const dz = $('drop');
  $('dropFile').textContent = text;
  dz.classList.toggle('loaded', state === 'ok');
  dz.classList.toggle('failed', state === 'err');
}

/** Show the zone as failed (red) or clear that, keeping its text. */
export function markDropFailed(failed) {
  const dz = $('drop');
  dz.classList.toggle('failed', failed);
  if (failed) dz.classList.remove('loaded');
}

/** The file picker offers these extensions (the current converter's). */
export function setAccept(accept) {
  $('fi').accept = accept ? accept.join(',') : '';
}

const hasFiles = (e) => [...(e.dataTransfer?.types || [])].includes('Files');

/** Wire up the zone once; onFiles receives an array of File. */
export function setupDrop({ onFiles }) {
  const dz = $('drop'), fi = $('fi'), dir = $('fiDir');
  const go = (files) => { if (files.length) onFiles([...files]); };

  $('chooseFiles').addEventListener('click', () => fi.click());
  // The zone is a big target for the mouse; keyboard users have the buttons inside it.
  dz.addEventListener('click', (e) => { if (!e.target.closest('button, a, input, label')) fi.click(); });
  fi.addEventListener('change', () => { go(fi.files); fi.value = ''; });

  // Folders: hidden where the browser can't pick them (iOS).
  const folders = $('chooseFolder');
  if ('webkitdirectory' in HTMLInputElement.prototype) {
    folders.addEventListener('click', () => dir.click());
    dir.addEventListener('change', () => { go(dir.files); dir.value = ''; });
  } else folders.hidden = true;

  // A drop anywhere on the page counts: a near miss would otherwise make the browser open the file.
  // While a file is dragged over the page, body gets .dragging.
  const body = document.body;
  window.addEventListener('dragover', (e) => {
    if (!hasFiles(e)) return;
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    body.classList.add('dragging');
  });
  window.addEventListener('dragleave', (e) => { if (!e.relatedTarget) body.classList.remove('dragging'); });
  window.addEventListener('drop', async (e) => {
    body.classList.remove('dragging');
    if (!hasFiles(e)) return;
    e.preventDefault();
    go(await filesFromDrop(e.dataTransfer));
  });
}
