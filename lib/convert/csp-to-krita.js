// Clip Studio Paint .sut -> one Krita .bundle. DOM-free; see common.js for the route contract.

import { convertBrush } from '../krita/mapping.js';
import { coverage, flattenGray } from '../pixels.js';
import { defaultName } from './common.js';
import { eachSutBrush, readSutInput } from './inputs.js';
import { mapPresets, toKrita } from './to-krita.js';

async function convert(files, { maxTip }, env) {
  const { report } = env;
  const input = await readSutInput(files, env);

  // 2. Materials: the tip, texture and dual-tip images each brush uses.
  report.stage(2, 'run');
  const brushes = [];
  const unread = await eachSutBrush(input.SQL, input.files, env, (b, file) => {
    const roles = [['tip', b.tips], ['texture', b.texture ? [b.texture] : []], ['dual tip', b.dualTips]];
    const desc = roles.filter(([, m]) => m.length).map(([r, m]) => `${m.length} ${r}${m.length > 1 ? 's' : ''}`).join(', ');
    report.log(2, `${b.name}  (${file.name})`, 'accent');
    report.log(2, `  ${desc || 'round tip, no images'}`, 'dim');
    for (const [role, mats] of roles) {
      for (const m of mats) {
        report.log(2, `  ${role} "${m.name}" ${m.image.width}×${m.image.height} from ${m.source}`, m.source === 'layer' ? 'ok' : 'warn');
        // What the converter uses: the tip's coverage as ink, the texture as flat grey.
        report.preview(2, role === 'texture'
          ? { role, label: `${m.name} · ${m.image.width}×${m.image.height}`, kind: 'gray', image: () => flattenGray(m.image) }
          : { role, label: `${m.name} · ${m.image.width}×${m.image.height}`, kind: 'mask', image: () => coverage(m.image) });
      }
    }
    brushes.push(b);
  });
  if (!brushes.length) throw new Error('no brushes could be read');
  report.stage(2, 'ok');

  // 3. Settings
  const mapped = await mapPresets(brushes, convertBrush, { maxTip }, env);
  return { ...mapped, failed: input.failed + unread + mapped.failed, name: defaultName(files, /\.(sut|zip)$/i, 'CSP Brushes') };
}

export default {
  from: 'csp', to: 'krita', stages: 5,
  accept: ['.sut', '.zip'],
  convert,
  ...toKrita('Clip Studio Paint'),
};
