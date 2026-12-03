// The Clip Studio Paint half of the Procreate and Krita → CSP routes: one .sut per brush, zipped
// when there are several (step 4). DOM-free.

import { writeSut } from '../csp/write.js';
import { formatSize, slug, uniqueNamer } from '../format.js';

/**
 * Step 4. brushes: [{name, settings, tip}], settings as from lib/procreate/settings.js, tip a
 * square gray mask, or a function making one (called when that brush is written).
 * name: the set's name, for the .zip. Returns {blob, filename, count, failed}.
 */
export async function writeSutFiles(brushes, name, { report, signal, JSZip, loadSql }) {
  report.stage(4, 'run');
  report.log(4, 'Loading sql.js (WebAssembly)…', 'dim');
  const SQL = await loadSql();
  const unique = uniqueNamer();
  const suts = [];
  let failed = 0;
  for (const [i, b] of brushes.entries()) {
    signal?.throwIfAborted();
    report.progress(4, i + 1, brushes.length);
    try {
      const data = await writeSut(SQL, b.settings, typeof b.tip === 'function' ? b.tip() : b.tip);
      const filename = unique(slug(b.name), '.sut');
      suts.push({ filename, data });
      report.log(4, `${filename}  ${formatSize(data.length)}`, 'dim');
    } catch (e) {
      console.error(e);
      report.log(4, `! ${b.name}: ${e.message}`, 'error');
      failed++;
    }
  }
  if (!suts.length) throw new Error('no .sut could be written');
  let out;
  if (suts.length === 1) out = { blob: new Blob([suts[0].data], { type: 'application/octet-stream' }), filename: suts[0].filename };
  else {
    const zip = new JSZip();
    for (const s of suts) zip.file(s.filename, s.data);
    out = { blob: await zip.generateAsync({ type: 'blob', compression: 'DEFLATE' }), filename: `${slug(name)} (CSP).zip` };
  }
  report.log(4, `\n${out.filename}: ${formatSize(out.blob.size)}`, 'accent');
  report.stage(4, 'ok');
  return { ...out, count: suts.length, failed };
}
