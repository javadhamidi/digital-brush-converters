// The first steps that routes from the same app share: reading the dropped files. DOM-free.

import { readSut } from '../csp/sut.js';
import { plural } from '../format.js';
import { decodeImage, decodeSvg, fitMask } from '../image.js';
import { readKritaFiles } from '../krita/read.js';
import { readProcreateFiles } from '../procreate/read.js';

/** Step 1 from Procreate: .brush, .brushset, or .zip packs of them. Returns {brushes, failed}. */
export async function readProcreateInput(files, { report, JSZip }) {
  report.stage(1, 'run');
  const { brushes, errors } = await readProcreateFiles(JSZip, files, (i, n) => report.progress(1, i, n));
  for (const e of errors) report.log(1, `! ${e}`, 'error');
  for (const b of brushes) report.log(1, `${b.name}  (${b.file}${b.path && b.path.includes('/') ? `: ${b.path}` : ''})`, 'ok');
  // The reasons are in the log above; the headline stays readable.
  if (!brushes.length) throw new Error('no Procreate brushes found in what was dropped');
  report.log(1, `\n${plural(brushes.length, 'brush')}`, 'accent');
  report.stage(1, 'ok');
  return { brushes, failed: errors.length };
}

/**
 * Steps 1 and 2 from Krita: presets from a .bundle, .kpp files or a .zip, then their tips
 * (the reader loads both). Returns {read: {name, presets, …}, failed}.
 */
export async function readKritaInput(files, { report, JSZip }) {
  report.stage(1, 'run');
  const read = await readKritaFiles(JSZip, files, { decodeImage, decodeSvg }, (i, n) => report.progress(1, i, n));
  if (read.name) report.log(1, `Bundle: ${read.name}`, 'accent');
  for (const e of read.errors) report.log(1, `! ${e}`, 'error');
  for (const s of read.skipped) report.log(1, `skipped ${s.name}: ${s.reason}`, 'warn');
  const engines = {};
  for (const p of read.presets) engines[p.engine] = (engines[p.engine] || 0) + 1;
  report.log(1, `${plural(read.presets.length, 'preset')}: ${Object.entries(engines).map(([e, n]) => `${n} ${e}`).join(', ')}`,
    read.presets.length ? 'ok' : 'error');
  if (!read.presets.length) throw new Error(read.errors[0] || 'no Krita presets found in what was dropped');
  report.stage(1, 'ok');

  report.stage(2, 'run');
  for (const p of read.presets) {
    report.log(2, `${p.name}: ${p.tipLabel}${p.texture ? `, texture '${p.texture.name}'` : ''}`, p.tips ? 'ok' : 'dim');
    if (p.tips) report.preview(2, { role: 'tip', label: p.name, kind: 'mask', image: () => fitMask(p.tips.masks[0], 256) });
  }
  report.stage(2, 'ok');
  return { read, failed: read.errors.length + read.skipped.length };
}

/**
 * Step 1 from Clip Studio Paint: .sut files (SQLite databases), loose or in .zip packs.
 * Returns {SQL, files: [{name, data}], failed}.
 */
export async function readSutInput(files, { report, JSZip, loadSql }) {
  report.stage(1, 'run');
  report.log(1, 'Loading sql.js (WebAssembly)…', 'dim');
  const SQL = await loadSql();
  const sources = [];
  let failed = 0;
  for (const f of files) {
    if (!/\.zip$/i.test(f.name)) { sources.push(f); continue; }
    let zip;
    try { zip = await JSZip.loadAsync(f.data); } catch (e) { report.log(1, `! ${f.name}: not a ZIP (${e.message})`, 'error'); failed++; continue; }
    const suts = Object.values(zip.files).filter((e) => !e.dir && /\.sut$/i.test(e.name) && !e.name.includes('__MACOSX'));
    report.log(1, `${f.name}: ${suts.length} .sut file(s) inside`, suts.length ? 'dim' : 'warn');
    for (const e of suts) sources.push({ name: e.name.split('/').pop(), data: await e.async('uint8array') });
  }
  const readable = [];
  for (const f of sources) {
    if (new TextDecoder().decode(f.data.subarray(0, 15)) === 'SQLite format 3') readable.push(f);
    else { report.log(1, `! ${f.name}: not a SQLite database`, 'error'); failed++; }
  }
  report.log(1, `${readable.length} file(s) readable${failed ? `, ${failed} skipped` : ''}`, readable.length ? 'ok' : 'error');
  if (!readable.length) throw new Error(sources.length ? 'none of the files is a CSP .sut (SQLite) file' : 'no .sut files found');
  report.stage(1, 'ok');
  return { SQL, files: readable, failed };
}

/**
 * Step 2 from Clip Studio Paint: calls onBrush(brush, file) for every brush in every .sut, in
 * order. Files that can't be read are logged. Returns how many failed.
 */
export async function eachSutBrush(SQL, files, { report, signal }, onBrush) {
  let failed = 0;
  for (const [i, file] of files.entries()) {
    signal?.throwIfAborted();
    report.progress(2, i + 1, files.length);
    let found;
    try {
      found = await readSut(SQL, file.data, { fileName: file.name, decodePng: decodeImage });
    } catch (e) {
      report.log(2, `! ${file.name}: ${e.message}`, 'error');
      failed++;
      continue;
    }
    if (!found.length) { report.log(2, `! ${file.name}: no brushes found`, 'warn'); continue; }
    for (const brush of found) await onBrush(brush, file);
  }
  return failed;
}
