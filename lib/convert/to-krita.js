// The Krita half of the CSP, Procreate and Photoshop → Krita routes: map each brush to a Pixel-brush
// preset (step 3), write the .kpp files with sample-stroke thumbnails (step 4) and bundle them
// (step 5). DOM-free.

import { formatSize, plural, slug, uniqueNamer } from '../format.js';
import { browserImaging } from '../image.js';
import { neededResources, writeBundle } from '../krita/bundle.js';
import { kppBytes, kppFromPng, THUMB_STYLES } from '../krita/kpp.js';
import { ResourcePool } from '../krita/preset.js';
import { choiceAt, warnedCount } from './common.js';

/**
 * Step 3: each source brush -> a Krita preset, the presets sharing one pool of tip and texture files.
 * toPreset(brush, pool, imaging, maxTip) is the source's mapper; sizeOf(brush), if given, is shown
 * in the log. Returns {presets, resources, failed}.
 */
export async function mapPresets(brushes, toPreset, { maxTip = 1024, sizeOf = null }, { report, signal }) {
  report.stage(3, 'run');
  const pool = new ResourcePool();
  const presets = [];
  let failed = 0;
  for (const [i, b] of brushes.entries()) {
    signal?.throwIfAborted();
    report.progress(3, i + 1, brushes.length);
    try {
      const preset = await toPreset(b, pool, browserImaging, maxTip);
      presets.push(preset);
      report.log(3, `ok ${preset.name}: ${sizeOf ? `${Math.round(sizeOf(b))} px, ` : ''}${preset.mapped.join(', ')}`, 'ok');
      for (const w of new Set(preset.warnings)) report.log(3, `   - ${w}`, 'warn');
    } catch (e) {
      console.error(e);
      report.log(3, `! ${b.name}: ${e.message}`, 'error');
      failed++;
    }
  }
  if (!presets.length) throw new Error('nothing could be converted');
  report.log(3, `\n${presets.length} preset(s), ${pool.resources.length} tip/texture file(s)`, 'accent');
  report.stage(3, 'ok');
  return { presets, resources: pool.resources, failed };
}

/**
 * render and pack for a route whose convert() returns {presets, resources, failed, name}.
 * source: the app's name, for the bundle's description.
 */
export function toKrita(source) {
  return {
    thumbStyles: THUMB_STYLES,

    /** Step 4: a .kpp per preset, its thumbnail drawn in options.style. */
    async render(converted, { style = THUMB_STYLES.dark }, { report, signal }) {
      report.stage(4, 'run');
      const name = uniqueNamer();
      const kpps = [], items = [];
      for (const [i, preset] of converted.presets.entries()) {
        signal?.throwIfAborted();
        report.progress(4, i + 1, converted.presets.length);
        const filename = name(slug(preset.name), '.kpp');
        const { data, thumbnail, png } = await kppBytes(preset, style);
        kpps.push({ filename, data, png, thumbnail, tags: preset.tags });
        items.push({ name: preset.name, filename, thumbnail, mapped: preset.mapped, warnings: preset.warnings });
        report.log(4, `paintoppresets/${filename}  ${formatSize(data.length)}`, 'dim');
      }
      report.stage(4, 'ok');
      return { ...converted, kpps, items, style };
    },

    /**
     * Step 5: the .bundle. Unticked presets stay out, along with the tips and textures only they
     * use. A renamed preset gets the new name inside it and a file name to match; file names stay
     * unique across every preset, ticked or not, so they don't shift as brushes are ticked.
     */
    async pack(ready, choices, { name: typed, author = '' }, { report, JSZip }) {
      const name = typed || ready.name;
      const unique = uniqueNamer();
      const named = ready.presets.map((p, i) => choiceAt(choices, i).rename ?? p.name);
      const files = named.map((n) => unique(slug(n), '.kpp'));
      const presets = [], kept = [];
      for (const [i, p] of ready.presets.entries()) {
        if (!choiceAt(choices, i).include) continue;
        const kpp = ready.kpps[i];
        presets.push({ ...kpp, filename: files[i], data: named[i] === p.name ? kpp.data : kppFromPng(kpp.png, { ...p, name: named[i] }) });
        kept.push(p);
      }
      const resources = kept.length === ready.presets.length ? ready.resources : neededResources(ready.resources, kept);
      report.stage(5, 'run');
      for (const r of resources) report.log(5, `${r.kind}/${r.filename}  ${formatSize(r.data.length)}`, 'dim');
      const folders = new Set(presets.flatMap((p) => p.tags || []));
      if (folders.size) report.log(5, `tags: ${[name, ...folders].join(', ')}`, 'code');
      const blob = await writeBundle(JSZip, presets, resources, {
        name, author, tag: name, background: ready.style.background,
        description: `Converted from ${source} with brush-converters (${plural(presets.length, 'brush')})`,
      });
      const filename = `${slug(name)}.bundle`;
      report.log(5, `\n${filename}: ${presets.length} presets, ${resources.length} resources, ${formatSize(blob.size)}`, 'accent');
      report.stage(5, 'ok');
      return { blob, filename, count: presets.length, warned: warnedCount(ready.items, choices), failed: ready.failed, files };
    },
  };
}
