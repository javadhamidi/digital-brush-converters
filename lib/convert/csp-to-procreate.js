// Clip Studio Paint .sut -> a Procreate .brush or .brushset. DOM-free; see common.js for the route contract.

import { buildBrushArchive } from '../bplist.js';
import { isBytes } from '../bytes.js';
import { browserImaging, resizeMask } from '../image.js';
import { coverage, flattenGray, isEmpty, padSquare } from '../pixels.js';
import { cspToSettings } from '../procreate/from-csp.js';
import { defaultName, stemOf } from './common.js';
import { eachSutBrush, readSutInput } from './inputs.js';
import { packProcreate, procreateBrush } from './to-procreate.js';

const MAX_SHAPE = 2048;

/** Tip shape for Procreate: white = paint on black, square, at most MAX_SHAPE px. */
function shapeFrom(brush, warn) {
  let mask = null;
  for (const tip of brush.tips) {
    const cov = coverage(tip.image);
    if (!isEmpty(cov)) { mask = padSquare(cov); break; }
  }
  if (brush.tips.length > 1) warn(`brush has ${brush.tips.length} tips; Procreate gets the first`);
  if (!mask) {
    mask = browserImaging.circleMask((brush.params.BrushHardness ?? 100) / 100);
    warn(brush.tips.length ? 'tip image is empty; using a round tip' : 'round tip (no image): generated from hardness');
  }
  if (mask.width > MAX_SHAPE) mask = resizeMask(mask, MAX_SHAPE);
  return mask;
}

/** Grain for Procreate from a CSP paper texture: grey, white = paint shows, at most MAX_SHAPE px. */
function grainFrom(texture) {
  const flat = flattenGray(texture.image);
  const inv = { ...flat, data: flat.data.map((v) => 255 - v) };
  const k = MAX_SHAPE / Math.max(inv.width, inv.height);
  return k < 1 ? resizeMask(inv, Math.round(inv.width * k), Math.round(inv.height * k), 'gray') : inv;
}

async function convert(files, options, env) {
  const { report, signal } = env;
  const input = await readSutInput(files, env);
  let failed = input.failed;

  // 2. Materials, shapes and grains
  report.stage(2, 'run');
  const prepared = [];
  failed += await eachSutBrush(input.SQL, input.files, env, (brush, file) => {
    const cols = Object.keys(brush.params);
    report.log(2, `${brush.name}  (${file.name})`, 'accent');
    report.log(2, `  Variant: ${cols.length} columns, ${cols.filter((c) => isBytes(brush.params[c])).length} binary`, 'dim');
    const extra = [];
    const warn = (w) => { extra.push(w); report.log(2, `  ! ${w}`, 'warn'); };
    for (const w of brush.warnings) report.log(2, `  ! ${w}`, 'warn');
    for (const t of brush.tips) report.log(2, `  tip "${t.name}": ${t.image.width}×${t.image.height} from ${t.source}`, t.source === 'layer' ? 'ok' : 'warn');
    const shape = shapeFrom(brush, warn);
    report.log(2, `  Shape.png: ${shape.width}×${shape.height}`, 'ok');
    const grain = brush.texture ? grainFrom(brush.texture) : null;
    if (grain) report.log(2, `  Grain.png from texture "${brush.texture.name}": ${grain.width}×${grain.height}`, 'ok');
    else report.log(2, '  No paper texture', 'dim');
    if (brush.tips[0]) report.preview(2, { role: 'CSP tip', label: brush.name, kind: 'mask', image: () => coverage(brush.tips[0].image) });
    report.preview(2, { role: 'Shape.png', label: brush.name, kind: 'gray', image: shape });
    if (grain) report.preview(2, { role: 'Grain.png', label: brush.name, kind: 'gray', image: grain });
    prepared.push({ file, brush, shape, grain, extra });
  });
  if (!prepared.length) throw new Error('no brushes could be read');
  report.stage(2, 'ok');

  // 3. Parameters
  report.stage(3, 'run');
  const mapped = [];
  for (const [i, p] of prepared.entries()) {
    signal?.throwIfAborted();
    report.progress(3, i + 1, prepared.length);
    try {
      const { settings, warnings, rows, counts } = cspToSettings(p.brush);
      settings.hasGrain = !!p.grain;
      if (!mapped.length) {
        report.table(3, rows);
        report.log(3, `(table shows "${p.brush.name}", the first brush)`, 'dim');
      }
      const unmapped = rows.filter((r) => r[3] === 'non').map((r) => `${r[0]} has no Procreate equivalent`);
      const carried = [
        `${counts.dir} setting${counts.dir === 1 ? '' : 's'} carried over directly`,
        ...(counts.apx ? [`${counts.apx} approximated`] : []),
        ...(p.grain ? ['paper texture as Grain'] : []),
      ];
      mapped.push({ ...p, settings, carried, warnings: [...new Set([...warnings, ...p.extra, ...unmapped])] });
      report.log(3, `ok ${p.brush.name}: direct=${counts.dir} approx=${counts.apx} none=${counts.non} unmapped=${counts.unmapped}`, 'ok');
      for (const w of warnings.slice(p.brush.warnings.length)) report.log(3, `   - ${w}`, 'warn');
    } catch (e) {
      console.error(e);
      report.log(3, `! ${p.brush.name}: ${e.message}`, 'error');
      failed++;
    }
  }
  if (!mapped.length) throw new Error('nothing could be converted');
  report.stage(3, 'ok');

  // 4. Binary plists and thumbnails
  report.stage(4, 'run');
  const brushes = [], items = [];
  for (const [i, m] of mapped.entries()) {
    signal?.throwIfAborted();
    report.progress(4, i + 1, mapped.length);
    // A lone brush keeps its .sut file's name unless it's renamed.
    const brush = await procreateBrush(m.settings, m.shape, m.grain, stemOf(m.file.name, /\.sut$/i));
    if (i === 0) {
      report.log(4, 'Building NSKeyedArchive object graph…', 'code');
      report.log(4, `  $objects[1] = SilicaBrush (${Object.keys(brush.params).length} keys + $class)`, 'dim');
      const archive = buildBrushArchive(brush.params);
      const t = archive.length - 32;
      report.log(4, `  offsetIntSize ${archive[t + 6]}, objectRefSize ${archive[t + 7]}`, 'dim');
      report.log(4, `  Brush.archive: ${archive.length} bytes (first brush)`, 'ok');
    }
    brushes.push(brush);
    items.push({ name: m.brush.name, filename: m.file.name, thumbnail: brush.thumbnail, mapped: m.carried, warnings: m.warnings });
    report.log(4, `${m.brush.name}: Shape ${m.shape.width}×${m.shape.height}${m.grain ? `, Grain ${m.grain.width}×${m.grain.height}` : ''}`, 'dim');
  }
  report.stage(4, 'ok');
  return { brushes, items, failed, name: defaultName(files, /\.(sut|zip)$/i, 'CSP Brushes') };
}

export default {
  from: 'csp', to: 'procreate', stages: 5,
  accept: ['.sut', '.zip'],
  convert,
  pack: packProcreate,
};
