// Photoshop .abr -> one Krita .bundle. DOM-free; see common.js for the route contract.

import { plural } from '../format.js';
import { photoshopToKrita } from '../krita/from-photoshop.js';
import { readAbrFiles } from '../photoshop/abr.js';
import { defaultName } from './common.js';
import { mapPresets, toKrita } from './to-krita.js';

const TIP_KINDS = { computed: 'round tip', sampled: 'image tip', bristle: 'bristle tip', erodible: 'erodible tip' };

async function convert(files, { maxTip }, env) {
  const { report, JSZip } = env;

  // 1. Read
  report.stage(1, 'run');
  const { brushes, files: read, errors } = await readAbrFiles(JSZip, files, (i, n) => report.progress(1, i, n));
  for (const e of errors) report.log(1, `! ${e}`, 'error');
  for (const f of read) {
    report.log(1, `${f.name}: version ${f.version}, ${plural(f.count, 'brush')}`, 'accent');
    for (const w of f.warnings) report.log(1, `   - ${w}`, 'warn');
  }
  for (const b of brushes) {
    report.log(1, `${b.group ? `${b.group} / ` : ''}${b.name}  (${TIP_KINDS[b.tip.kind] || b.tip.kind}, ${Math.round(b.tip.size)} px)`, 'ok');
  }
  if (!brushes.length) throw new Error('no Photoshop brushes found in what was dropped');
  report.log(1, `\n${plural(brushes.length, 'brush')}`, 'accent');
  report.stage(1, 'ok');

  // 2. Tips and patterns, each shown once however many presets share it.
  report.stage(2, 'run');
  const tips = new Map(), patterns = new Map();
  for (const b of brushes) {
    for (const t of [b.tip, b.dual && b.dual.tip]) if (t && t.mask && !tips.has(t.mask)) tips.set(t.mask, b.name);
    if (b.texture && b.texture.image && !patterns.has(b.texture.image)) patterns.set(b.texture.image, b.texture.name);
  }
  for (const [mask, name] of tips) {
    report.log(2, `tip ${mask.width}×${mask.height}  (${name})`, 'ok');
    report.preview(2, { role: 'tip', label: name, kind: 'mask', image: mask });
  }
  for (const [image, name] of patterns) {
    report.log(2, `pattern '${name}' ${image.width}×${image.height}`, 'ok');
    report.preview(2, { role: 'pattern', label: name, kind: 'rgba', image });
  }
  if (!tips.size && !patterns.size) report.log(2, 'no tip images or patterns: every brush has a round tip', 'dim');
  report.stage(2, 'ok');

  // 3. Settings
  const mapped = await mapPresets(brushes, photoshopToKrita, { maxTip, sizeOf: (b) => b.tip.size }, env);
  return { ...mapped, failed: errors.length + mapped.failed, name: defaultName(files, /\.(abr|zip)$/i, 'Photoshop Brushes') };
}

export default {
  from: 'photoshop', to: 'krita', stages: 5,
  accept: ['.abr', '.zip'],
  convert,
  ...toKrita('Photoshop'),
};
