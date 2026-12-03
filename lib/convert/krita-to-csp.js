// Krita .bundle / .kpp -> Clip Studio Paint .sut files (zipped when several). Experimental.
// DOM-free; see common.js for the route contract.

import { fitMask } from '../image.js';
import { padSquare } from '../pixels.js';
import { kritaToSettings } from '../procreate/from-krita.js';
import { warnedCount } from './common.js';
import { readKritaInput } from './inputs.js';
import { writeSutFiles } from './to-csp.js';

const MAX_TIP = 1024;

async function convert(files, options, env) {
  const { report, signal } = env;
  const { read, failed: unread } = await readKritaInput(files, env);
  let failed = unread;

  // 3. Settings (CSP's columns are written from the same settings as Procreate's).
  report.stage(3, 'run');
  const mapped = [];
  for (const [i, p] of read.presets.entries()) {
    signal?.throwIfAborted();
    report.progress(3, i + 1, read.presets.length);
    try {
      const r = kritaToSettings(p);
      if (r.grain) r.warnings.push('texture not carried over: only the tip image can be stored');
      mapped.push(r);
      report.log(3, `ok ${p.name}: ${Math.round(r.settings.size)} px, ${r.mapped.join(', ')}`, 'ok');
      for (const w of r.warnings) report.log(3, `   - ${w}`, 'warn');
    } catch (e) {
      console.error(e);
      report.log(3, `! ${p.name}: ${e.message}`, 'error');
      failed++;
    }
  }
  if (!mapped.length) throw new Error('nothing could be converted');
  report.stage(3, 'ok');

  // 4. .sut files
  const name = read.name || 'Krita Brushes';
  const out = await writeSutFiles(mapped.map((m) => ({
    name: m.settings.name, settings: m.settings, tip: () => fitMask(padSquare(m.shape), MAX_TIP, 'gray'),
  })), name, env);
  return { output: { ...out, warned: warnedCount(mapped, null), failed: failed + out.failed }, failed, name };
}

export default {
  from: 'krita', to: 'csp', stages: 4,
  accept: ['.bundle', '.kpp', '.zip', '.png', '.gbr', '.gih', '.svg', '.pat'],
  convert,
  pack: (ready) => ready.output,
};
