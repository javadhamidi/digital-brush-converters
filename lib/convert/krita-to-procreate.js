// Krita .bundle / .kpp -> a Procreate .brush or .brushset. DOM-free; see common.js for the route contract.

import { fitMask } from '../image.js';
import { padSquare } from '../pixels.js';
import { kritaToSettings } from '../procreate/from-krita.js';
import { readKritaInput } from './inputs.js';
import { packProcreate, procreateBrush } from './to-procreate.js';

const MAX_SHAPE = 2048;

async function convert(files, options, env) {
  const { report, signal } = env;
  const { read, failed: unread } = await readKritaInput(files, env);
  let failed = unread;

  // 3. Settings
  report.stage(3, 'run');
  const mapped = [];
  for (const [i, p] of read.presets.entries()) {
    signal?.throwIfAborted();
    report.progress(3, i + 1, read.presets.length);
    try {
      const r = kritaToSettings(p);
      mapped.push({ preset: p, ...r });
      report.log(3, `ok ${p.name}: ${Math.round(r.settings.size)} px, ${r.mapped.join(', ')}`, 'ok');
      if (read.presets.length <= 8) for (const [k, v, to] of r.rows) report.log(3, `   ${k} ${v} → ${to}`, 'dim');
      for (const w of r.warnings) report.log(3, `   - ${w}`, 'warn');
    } catch (e) {
      console.error(e);
      report.log(3, `! ${p.name}: ${e.message}`, 'error');
      failed++;
    }
  }
  if (!mapped.length) throw new Error('nothing could be converted');
  report.stage(3, 'ok');

  // 4. Brushes
  report.stage(4, 'run');
  const brushes = [], items = [];
  for (const [i, m] of mapped.entries()) {
    signal?.throwIfAborted();
    report.progress(4, i + 1, mapped.length);
    const shape = fitMask(padSquare(m.shape), MAX_SHAPE, 'gray');
    const grain = m.grain ? fitMask(m.grain, MAX_SHAPE, 'gray') : null;
    const brush = await procreateBrush(m.settings, shape, grain);
    brushes.push(brush);
    items.push({
      name: m.settings.name, filename: `${m.preset.engine} · about ${Math.round(m.settings.size)} px`,
      thumbnail: brush.thumbnail, mapped: m.mapped, warnings: m.warnings,
    });
    report.log(4, `${m.settings.name}: Shape ${shape.width}×${shape.height}${grain ? `, Grain ${grain.width}×${grain.height}` : ''}`, 'dim');
  }
  report.stage(4, 'ok');
  return { brushes, items, failed, name: read.name || 'Krita Brushes' };
}

export default {
  from: 'krita', to: 'procreate', stages: 5,
  accept: ['.bundle', '.kpp', '.zip', '.png', '.gbr', '.gih', '.svg', '.pat'],
  convert,
  pack: packProcreate,
};
