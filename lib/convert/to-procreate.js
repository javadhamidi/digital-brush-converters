// The Procreate half of the CSP and Krita → Procreate routes: a brush's files (step 4) and the
// .brush or .brushset download (step 5). DOM-free.

import { formatSize, plural, slug } from '../format.js';
import { canvasToPng, fitMask } from '../image.js';
import { renderStroke } from '../krita/kpp.js';
import { grayPng } from '../png.js';
import { archiveFromSettings } from '../procreate/settings.js';
import { uuid, writeBrush, writeBrushset } from '../procreate/write.js';
import { choiceAt, warnedCount } from './common.js';

/** Sample stroke for the thumbnail. shape, grain: gray, 255 = paint. The renderer wants a texture with dark = paint. */
function thumbnail(s, shape, grain) {
  let pattern = null;
  if (grain) {
    const data = new Uint8ClampedArray(grain.width * grain.height * 4);
    for (let i = 0; i < grain.data.length; i++) { const v = 255 - grain.data[i]; data.set([v, v, v, 255], i * 4); }
    pattern = { width: grain.width, height: grain.height, data };
  }
  return renderStroke({
    mask: fitMask(shape, 256, 'gray'), size: s.size, spacing: Math.max(s.spacing, 0.02), angle: s.angle,
    sizeCurve: s.pressureSize ? [[0, 1 - s.pressureSize], [1, 1]] : null,
    opacity: s.opacity, flow: s.flow, followLine: s.followStroke, randomRotation: s.randomRotation || s.rotationJitter > 0.3,
    scatter: s.jitter, ratio: s.roundness, pattern, patternScale: s.grainScale,
  });
}

/**
 * One brush's files: Brush.archive settings, Shape.png, Grain.png and a thumbnail.
 * settings: as from lib/procreate/settings.js; shape, grain: gray masks (square shape), at most 2048 px.
 * stem: the file name for a lone brush that wasn't renamed.
 * Returns {params, shapePng, grainPng, thumbPng, stem, thumbnail}.
 */
export async function procreateBrush(settings, shape, grain, stem = slug(settings.name)) {
  const thumb = thumbnail(settings, shape, grain);
  return {
    params: archiveFromSettings(settings, uuid()),
    shapePng: await grayPng(shape),
    grainPng: grain ? await grayPng(grain) : null,
    thumbPng: await canvasToPng(thumb),
    stem,
    thumbnail: thumb,
  };
}

/** pack for a route whose convert() returns {brushes: [procreateBrush()], items, failed, name}. */
export async function packProcreate(ready, choices, { name: typed }, { report, JSZip }) {
  report.stage(5, 'run');
  const brushes = [];
  for (const [i, b] of ready.brushes.entries()) {
    const { include, rename } = choiceAt(choices, i);
    if (!include) continue;
    // The name typed on a card goes into that brush's Brush.archive.
    brushes.push(rename == null || rename === b.params.name ? b : { ...b, params: { ...b.params, name: rename }, stem: slug(rename) });
  }
  let blob, filename;
  if (brushes.length === 1) {
    blob = await writeBrush(JSZip, brushes[0]);
    filename = `${brushes[0].stem}.brush`;
  } else {
    const name = typed || ready.name;
    blob = await writeBrushset(JSZip, name, brushes);
    filename = `${slug(name)}.brushset`;
  }
  report.log(5, `${filename}: ${plural(brushes.length, 'brush')}, ${formatSize(blob.size)}`, 'accent');
  report.log(5, `  Brush.archive + Shape.png${brushes.some((b) => b.grainPng) ? ' (+ Grain.png where the brush has a texture)' : ''} + QuickLook/Thumbnail.png`, 'dim');
  report.stage(5, 'ok');
  return { blob, filename, count: brushes.length, warned: warnedCount(ready.items, choices), failed: ready.failed };
}
