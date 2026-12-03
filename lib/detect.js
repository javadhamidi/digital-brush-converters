// Work out which painting app dropped brush files came from, so the app can switch to the
// right converter. By file name, and by the names inside a .zip pack; nothing is decoded.

/** Extension -> source app. Matches what each converter's drop zone accepts. */
const BY_EXT = { sut: 'csp', brush: 'procreate', brushset: 'procreate', bundle: 'krita', kpp: 'krita', abr: 'photoshop' };

/** Loose tip and pattern files. Only the Krita converters take these (beside their .kpp presets). */
const KRITA_RESOURCES = new Set(['png', 'gbr', 'gih', 'svg', 'pat']);

const extOf = (name) => (name.includes('.') ? name.toLowerCase().split('.').pop() : '');

/**
 * What one file is: {app, count} (count = brush files it holds: 1, or the entries of a .zip),
 * {app: 'krita', loose: true} for a lone tip or pattern file, or null when it isn't a brush file.
 * A .zip is judged by what's inside, whichever app has the most entries.
 */
export async function detectFile(file, JSZip = globalThis.JSZip) {
  const ext = extOf(file.name);
  if (BY_EXT[ext]) return { app: BY_EXT[ext], count: 1 };
  if (ext === 'zip' && JSZip) {
    let zip;
    try { zip = await JSZip.loadAsync(file); } catch { return null; }
    const tally = {};
    for (const entry of Object.values(zip.files)) {
      if (entry.dir || entry.name.includes('__MACOSX')) continue;
      const app = BY_EXT[extOf(entry.name)];
      if (app) tally[app] = (tally[app] || 0) + 1;
    }
    const [best] = Object.entries(tally).sort((a, b) => b[1] - a[1]);
    return best ? { app: best[0], count: best[1] } : null;
  }
  if (KRITA_RESOURCES.has(ext)) return { app: 'krita', count: 1, loose: true };
  return null;
}

/**
 * Sort dropped files into one group per source app.
 * Returns {groups: [{app, files, count}], unknown}, biggest group first. Loose tip files only
 * form a Krita group when nothing else in the drop is Krita (they would be noise next to
 * presets, and are picked up by the Krita converters anyway when sent along with them).
 */
export async function detectFiles(files, JSZip = globalThis.JSZip) {
  const groups = new Map();
  const loose = [];
  let unknown = 0;
  for (const file of files) {
    const hit = await detectFile(file, JSZip);
    if (!hit) { unknown++; continue; }
    if (hit.loose) { loose.push(file); continue; }
    const g = groups.get(hit.app) || { app: hit.app, files: [], count: 0 };
    g.files.push(file);
    g.count += hit.count;
    groups.set(hit.app, g);
  }
  if (loose.length) {
    const g = groups.get('krita');
    if (g) g.files.push(...loose);
    else groups.set('krita', { app: 'krita', files: loose, count: loose.length, loose: true });
  }
  return { groups: [...groups.values()].sort((a, b) => b.count - a.count), unknown };
}
