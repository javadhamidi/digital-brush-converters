// Procreate .brush / .brushset -> Clip Studio Paint .sut files (zipped when several). Experimental.
// DOM-free; see common.js for the route contract.

import { browserImaging, decodeImage, fitMask } from '../image.js';
import { padSquare } from '../pixels.js';
import { bundledShapeGuess, shapeMask } from '../procreate/read.js';
import { settingsWarnings } from '../procreate/settings.js';
import { defaultName, warnedCount } from './common.js';
import { readProcreateInput } from './inputs.js';
import { writeSutFiles } from './to-csp.js';

const MAX_TIP = 1024;

const f3 = (v) => (typeof v === 'number' ? (Number.isInteger(v) ? String(v) : v.toFixed(3)) : String(v));

// [Procreate keys, settings -> the CSP column it fills, fidelity]
const TABLE = [
  [['paintSize', 'maxSize', 'minSize'], (s) => `BrushSize ← ${Math.round(s.size)} px`, 'apx'],
  [['paintOpacity'], (s) => `Opacity ← ${f3(s.opacity * 100)}`, 'dir'],
  [['dynamicsGlazedFlow'], (s) => `BrushFlow ← ${f3(s.flow * 100)}`, 'apx'],
  [['plotSpacing'], (s) => `BrushInterval ← ${f3(s.spacing * 100)}`, 'dir'],
  [['plotJitter'], (s) => `SprayDeviation ← ${f3(s.jitter * 100)}`, 'apx'],
  [['plotSmoothing'], (s) => `BrushRevision ← ${Math.min(20, Math.round(s.streamline * 20))}`, 'apx'],
  [['dynamicsPressureSize'], (s) => `BrushSizeMin ← ${f3(s.size * (1 - s.pressureSize))}`, 'dir'],
  [['dynamicsPressureOpacity'], (s) => `PaintOpacityMin ← ${f3((1 - s.pressureOpacity) * 100)}`, 'dir'],
  [['dynamicsSpeedSize'], (s) => `DynSpeedSize ← ${f3(s.speedSize)}`, 'apx'],
  [['shapeAngle'], (s) => `BrushRotation ← ${f3(s.angle)}°`, 'dir'],
  [['shapeRoundness'], (s) => `BrushThickness ← ${f3(s.roundness * 100)}`, 'dir'],
  [['shapeRotation'], (s) => `Oriented ← ${s.followStroke ? 1 : 0}`, 'apx'],
  [['shapeScatter', 'shapeRandomise'], (s) => `DirectionRange ← ${s.randomRotation || s.rotationJitter > 0.01 ? 360 : 0}`, 'apx'],
  [['grainDepth'], (s) => `TextureDensity ← ${f3(s.hasGrain ? s.grainDepth * 100 : 0)}`, 'apx'],
  [['textureScale'], (s) => `TextureScale ← ${f3(s.grainScale * 100)}`, 'apx'],
  [['taperStartLength', 'taperEndLength'], (s) => `BrushInLength / BrushOutLength ← ${f3(s.taperStart * 100)} / ${f3(s.taperEnd * 100)}`, 'apx'],
];

/** The settings table for one brush: [Procreate keys, their values, CSP column, fidelity]. */
function tableRows(b) {
  const rows = [];
  for (const [keys, to, f] of TABLE) {
    const present = keys.filter((k) => b.raw[k] !== undefined);
    if (present.length) rows.push([present.join(', '), present.map((k) => f3(b.raw[k])).join(', '), to(b.settings), f]);
  }
  return rows;
}

async function convert(files, options, env) {
  const { report, signal } = env;
  const { brushes, failed } = await readProcreateInput(files, env);

  // 2. Shape (the tip CSP gets) and Grain (which a .sut can't hold)
  report.stage(2, 'run');
  for (const [i, b] of brushes.entries()) {
    signal?.throwIfAborted();
    report.progress(2, i + 1, brushes.length);
    const img = b.shape ? await decodeImage(b.shape).catch(() => null) : null;
    b.warnings = settingsWarnings({ ...b.settings, hasGrain: !!b.grain }, { taper: 'touch' });
    let tip;
    if (img) {
      tip = shapeMask(img, b.settings.shapeInverted);
      report.log(2, `${b.name}: Shape.png ${img.width}×${img.height}`, 'ok');
    } else {
      const guess = bundledShapeGuess(b.settings.bundledShape);
      tip = browserImaging.circleMask(guess ? guess.hardness : 1);
      if (guess && guess.ratio < 1) b.settings.roundness *= guess.ratio;
      const why = b.settings.bundledShape ? `built-in shape '${b.settings.bundledShape}' isn't in the file` : 'no Shape.png';
      b.warnings.push(`${why}; ${guess ? 'approximated' : 'using a round tip'}`);
      report.log(2, `${b.name}: ${why}; ${guess ? 'approximated' : 'round tip'}`, 'warn');
    }
    b.settings.hasGrain = !!b.grain;
    if (b.grain) {
      b.warnings.push('Grain.png not carried over: only the tip image can be stored');
      report.log(2, '  Grain.png not carried over: only the tip image can be stored', 'warn');
    }
    b.tip = fitMask(padSquare(tip), MAX_TIP, 'gray');
    report.preview(2, { role: 'Shape', label: b.name, kind: 'gray', image: b.tip });
    report.preview(2, { role: 'CSP tip', label: b.name, kind: 'mask', image: b.tip });
  }
  report.stage(2, 'ok');

  // 3. Settings
  report.stage(3, 'run');
  report.table(3, tableRows(brushes[0]));
  for (const b of brushes) {
    const s = b.settings;
    report.log(3, `${b.name}: ${Math.round(s.size)} px, spacing ${f3(s.spacing)}, pressure size ${f3(s.pressureSize)}, pressure opacity ${f3(s.pressureOpacity)}`, 'ok');
    for (const w of b.warnings) report.log(3, `   - ${w}`, 'warn');
  }
  report.stage(3, 'ok');

  // 4. .sut files
  const name = defaultName(files, /\.(brush|brushset|zip)$/i, 'Procreate Brushes');
  const out = await writeSutFiles(brushes, name, env);
  return { output: { ...out, warned: warnedCount(brushes, null), failed: failed + out.failed }, failed, name };
}

export default {
  from: 'procreate', to: 'csp', stages: 4,
  accept: ['.brush', '.brushset', '.zip'],
  convert,
  pack: (ready) => ready.output,
};
