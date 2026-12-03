// Procreate .brush / .brushset -> one Krita .bundle. DOM-free; see common.js for the route contract.

import { decodeImage } from '../image.js';
import { grainStandIn, procreateToKrita } from '../krita/from-procreate.js';
import { builtinGrain, builtinShape } from '../procreate/builtins.js';
import { grainGray, shapeMask } from '../procreate/read.js';
import { defaultName } from './common.js';
import { readProcreateInput } from './inputs.js';
import { mapPresets, toKrita } from './to-krita.js';

async function convert(files, { maxTip }, env) {
  const { report, signal } = env;
  const { brushes, failed } = await readProcreateInput(files, env);

  // 2. Shape and Grain images, or a stand-in for Procreate's built-in ones (each shown once).
  report.stage(2, 'run');
  const standIns = new Set();
  for (const [i, b] of brushes.entries()) {
    signal?.throwIfAborted();
    report.progress(2, i + 1, brushes.length);
    const s = b.settings;
    b.shapeImage = b.shape ? await decodeImage(b.shape).catch(() => null) : null;
    b.grainImage = b.grain ? await decodeImage(b.grain).catch(() => null) : null;
    const what = [b.shapeImage && `Shape ${b.shapeImage.width}×${b.shapeImage.height}`,
      b.grainImage && `Grain ${b.grainImage.width}×${b.grainImage.height}`].filter(Boolean).join(', ');
    report.log(2, `${b.name}: ${what || 'no images in the file'}`, what ? 'ok' : 'dim');
    if (!b.shapeImage && s.bundledShape) report.log(2, `  built-in shape '${s.bundledShape}'`, 'warn');
    if (!b.grainImage && s.bundledGrain) report.log(2, `  built-in grain '${s.bundledGrain}'`, 'warn');
    if (b.shapeImage) report.preview(2, { role: 'shape', label: b.name, kind: 'mask', image: () => shapeMask(b.shapeImage, s.shapeInverted) });
    if (b.grainImage) report.preview(2, { role: 'grain', label: b.name, kind: 'gray', image: () => grainGray(b.grainImage) });
    if (!b.shapeImage && s.bundledShape && !standIns.has(s.bundledShape)) {
      standIns.add(s.bundledShape);
      const stand = builtinShape(s.bundledShape);
      if (stand && stand.mask) report.preview(2, { role: 'stand-in', label: `${stand.label} tip`, kind: 'mask', image: stand.mask });
    }
    if (!b.grainImage && grainStandIn(s) && !standIns.has(s.bundledGrain)) {
      standIns.add(s.bundledGrain);
      const g = builtinGrain(s.bundledGrain);
      report.preview(2, { role: 'stand-in', label: `${g.label} grain`, kind: 'gray', image: g.gray });
    }
  }
  report.stage(2, 'ok');

  // 3. Settings
  const mapped = await mapPresets(brushes, procreateToKrita, { maxTip, sizeOf: (b) => b.settings.size }, env);
  return { ...mapped, failed: failed + mapped.failed, name: defaultName(files, /\.(brush|brushset|zip)$/i, 'Procreate Brushes') };
}

export default {
  from: 'procreate', to: 'krita', stages: 5,
  accept: ['.brush', '.brushset', '.zip'],
  convert,
  ...toKrita('Procreate'),
};
