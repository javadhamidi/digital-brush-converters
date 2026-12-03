// Generic Krita Pixel-brush ("paintbrush") preset building blocks, shared by every
// converter that writes Krita presets. lib/krita/mapping.js (CSP) and
// lib/krita/from-procreate.js (Procreate) put the source-specific logic on top.

import { base64, hex, md5 } from '../bytes.js';
import { masksToGih } from './gih.js';
import { slug } from '../format.js';

export { slug };

export const OPTIONS = ['Size', 'Opacity', 'Flow', 'Rotation', 'Ratio', 'Scatter', 'Spacing', 'Softness',
  'Sharpness', 'Mirror', 'Darken', 'Mix', 'h', 's', 'v', 'Rate'];
export const MASK_OPTIONS = ['Size', 'Opacity', 'Flow', 'Rotation', 'Ratio', 'Scatter', 'Mirror'];
// Opacity and Flow are always on in Krita; "<Option>UseCurve" decides whether their sensors
// apply. The other options are switched on by "Pressure<Option>".
export const ALWAYS_ON = ['Opacity', 'Flow'];
export const LINEAR = [[0, 0], [1, 1]];

/** Collects brush tips and patterns, de-duplicating identical files. */
export class ResourcePool {
  constructor() {
    this.resources = [];
    this.byMd5 = new Map();
    this.names = new Set();
  }

  add(kind, name, data) {
    const digest = hex(md5(data));
    if (this.byMd5.has(digest)) return this.byMd5.get(digest).filename;
    const s = slug(name), dot = s.lastIndexOf('.');
    const stem = s.slice(0, dot), ext = s.slice(dot + 1);
    let filename = `${stem}.${ext}`;
    for (let n = 2; this.names.has(`${kind}/${filename.toLowerCase()}`); n++) filename = `${stem}_${n}.${ext}`;
    this.names.add(`${kind}/${filename.toLowerCase()}`);
    const res = { kind, filename, data };
    this.resources.push(res);
    this.byMd5.set(digest, res);
    return filename;
  }
}


/** Exact decimal digits of a finite double: value = 0.DIGITS × 10^point. */
function exactDigits(v) {
  const dv = new DataView(new ArrayBuffer(8));
  dv.setFloat64(0, Math.abs(v));
  const bits = dv.getBigUint64(0);
  const expBits = Number((bits >> 52n) & 0x7FFn);
  let mant = bits & ((1n << 52n) - 1n);
  let e2 = expBits - 1075;
  if (expBits) mant |= 1n << 52n; else e2 = -1074;
  let digits, point;
  if (e2 >= 0) { digits = (mant << BigInt(e2)).toString(); point = digits.length; }
  else { digits = (mant * 5n ** BigInt(-e2)).toString(); point = digits.length + e2; }
  const lead = digits.length - digits.replace(/^0+/, '').length;
  return { digits: digits.slice(lead).replace(/0+$/, '') || '0', point: point - lead };
}

/** Python's "%.6g": 6 significant digits, round-half-even, trailing zeros stripped. */
export function fmt(v, precision = 6) {
  if (v === 0) return '0';
  let { digits, point } = exactDigits(v);
  if (digits.length > precision) {
    const head = digits.slice(0, precision), rest = digits.slice(precision);
    let n = BigInt(head);
    const tie = rest[0] === '5' && /^5$/.test(rest.replace(/0+$/, ''));
    if (rest[0] > '5' || (rest[0] === '5' && (!tie || n % 2n === 1n))) n += 1n;
    let s = n.toString();
    if (s.length > precision) { s = s.slice(0, precision); point += 1; }
    digits = s.replace(/0+$/, '') || '0';
  }
  const exp = point - 1;
  const sign = v < 0 ? '-' : '';
  if (exp < -4 || exp >= precision) {
    const m = digits.length > 1 ? `${digits[0]}.${digits.slice(1)}` : digits;
    return `${sign}${m}e${exp < 0 ? '-' : '+'}${String(Math.abs(exp)).padStart(2, '0')}`;
  }
  if (point <= 0) return `${sign}0.${'0'.repeat(-point)}${digits}`;
  if (point >= digits.length) return sign + digits + '0'.repeat(point - digits.length);
  return `${sign}${digits.slice(0, point)}.${digits.slice(point)}`;
}

export const xmlAttr = (v) => `"${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}"`;
const curveText = (points) => points.map(([x, y]) => `${fmt(x)},${fmt(y)};`).join('');

/** sensors: [[id, points | null, attrs | null]] */
export function sensorXml(sensors) {
  const element = (tag, [sid, points, attrs]) => {
    const extra = Object.entries(attrs || {}).map(([k, v]) => ` ${k}=${xmlAttr(v)}`).join('');
    if (points == null) return `<${tag} id="${sid}"${extra}/>`;
    return `<${tag} id="${sid}"${extra}> <curve>${curveText(points)}</curve> </${tag}>`;
  };
  if (!sensors.length) return '<!DOCTYPE params> <params id="pressure"/> ';
  if (sensors.length === 1) return `<!DOCTYPE params> ${element('params', sensors[0])} `;
  return `<!DOCTYPE params> <params id="sensorslist"> ${sensors.map((s) => element('ChildSensor', s)).join(' ')} </params> `;
}

export const flat = (v) => [[0, v], [1, v]];

export function defaultParams(prefix = '', options = OPTIONS) {
  const p = {};
  for (const opt of options) {
    p[`${prefix}${opt}Sensor`] = sensorXml([]);
    p[`${prefix}${opt}UseCurve`] = 'false';
    p[`${prefix}${opt}UseSameCurve`] = 'true';
    p[`${prefix}${opt}Value`] = '1';
    p[`${prefix}${opt}curveMode`] = '0';
    if (!ALWAYS_ON.includes(opt)) p[`${prefix}Pressure${opt}`] = 'false';
  }
  p[`${prefix}ScatterValue`] = '5';
  p[`${prefix}Scattering/AxisX`] = 'true';
  p[`${prefix}Scattering/AxisY`] = 'true';
  p[`${prefix}HorizontalMirrorEnabled`] = 'false';
  p[`${prefix}VerticalMirrorEnabled`] = 'false';
  return p;
}

export function baseParams() {
  return Object.assign(defaultParams(), {
    'ColorSource/Type': 'plain',
    CompositeOp: 'normal',
    EraserMode: 'false',
    'KisPrecisionOption/AutoPrecisionEnabled': 'true',
    'KisPrecisionOption/DeltaValue': '15',
    'KisPrecisionOption/SizeToStartFrom': '10',
    'KisPrecisionOption/precisionLevel': '5',
    'MaskingBrush/Enabled': 'false',
    'MaskingBrush/MaskingCompositeOp': 'multiply',
    'MaskingBrush/MasterSizeCoeff': '1',
    PaintOpAction: '2',
    'PaintOpSettings/ignoreSpacing': 'false',
    'PaintOpSettings/isAirbrushing': 'false',
    'PaintOpSettings/rate': '20',
    'PaintOpSettings/updateSpacingBetweenDabs': 'false',
    'PressureTexture/Strength/': 'false',
    'Sharpness/threshold': '4',
    'Spacing/Isotropic': 'false',
    'Texture/Pattern/Enabled': 'false',
    paintop: 'paintbrush',
  });
}

export function setOption(params, option, sensors, value = null, prefix = '') {
  if (!ALWAYS_ON.includes(option)) params[`${prefix}Pressure${option}`] = 'true';
  params[`${prefix}${option}Sensor`] = sensorXml(sensors);
  params[`${prefix}${option}UseCurve`] = 'true';
  // With "share curve" on, Krita gives every sensor in a list one common curve (linear unless
  // <Option>commonCurve says otherwise) and drops the per-sensor curves written here.
  params[`${prefix}${option}UseSameCurve`] = 'false';
  if (value != null) params[`${prefix}${option}Value`] = fmt(value);
}

export const radians = (deg) => (((deg % 360) + 360) % 360) * Math.PI / 180;

export async function buildTip(materials, size, spacing, angleDeg, hardness, note, pool, label, randomOrder,
  maxTip, warnings, imaging) {
  const angle = fmt(radians(angleDeg));
  const masks = [];
  for (const mat of materials) {
    const tip = await imaging.tipMask(mat.image, maxTip);
    if (!tip) { warnings.push(`${note} image '${mat.name}' is empty`); continue; }
    masks.push({ mat, ...tip });
  }
  if (masks.length === 1) {
    const { mat, mask, png } = masks[0];
    const filename = pool.add('brushes', `${label} ${mat.name}.png`, png);
    const xml = `<Brush type="png_brush" filename=${xmlAttr(filename)} scale="${fmt(size / mask.width)}" `
      + `spacing="${fmt(spacing)}" angle="${angle}" useAutoSpacing="0" autoSpacingCoeff="1" BrushVersion="2"/>`;
    return { xml, files: [filename], mask };
  }
  if (masks.length > 1) {
    const { data, side } = masksToGih(masks.map((m) => m.mask), label, randomOrder, spacing * 100);
    const filename = pool.add('brushes', `${label}.gih`, data);
    const xml = `<Brush type="gbr_brush" filename=${xmlAttr(filename)} scale="${fmt(size / side)}" `
      + `spacing="${fmt(spacing)}" angle="${angle}" useAutoSpacing="0" autoSpacingCoeff="1" `
      + 'ColorAsMask="1" BrushVersion="2"/>';
    return { xml, files: [filename], mask: masks[0].mask };
  }
  const fade = fmt(Math.min(Math.max(hardness, 0.05), 1));
  const xml = `<Brush type="auto_brush" spacing="${fmt(spacing)}" angle="${angle}" randomness="0" density="1" `
    + 'useAutoSpacing="0" autoSpacingCoeff="1" BrushVersion="2"> <MaskGenerator '
    + `diameter="${fmt(size)}" ratio="1" hfade="${fade}" vfade="${fade}" spikes="2" `
    + 'antialiasEdges="1" type="circle" id="default"/> </Brush>';
  return { xml, files: [], mask: imaging.circleMask(hardness) };
}


/**
 * Texture settings for a texture the source applies to the stroke as a whole (Procreate
 * grain, CSP texture without "each tip"), where Krita can only texture each dab.
 *
 * Krita's Multiply mode loses such textures at tight spacing: the overlapping dabs build
 * the paint back up to solid. Subtract thins every dab in the same places, so the texture
 * survives, though more on/off than the source. Krita turns each pattern pixel g (0..1)
 * into v = clamp((g - brightness - 0.5) × contrast + 0.5), optionally inverted, and
 * subtracts it from every dab, which leaves v (or 1 - v) of a full dab. Measured in Krita
 * 5.3, the overlapping dabs build that up to about 1 - (1 - left)^N. N grows as spacing
 * shrinks but also depends on the brush: at 2% spacing it measured about 2 for a small
 * elliptical tip with size dynamics, and 15 for a plain round one. 0.6/√spacing sits
 * between, so coverage lands within roughly ±0.2 of the target. Brightness is solved so
 * the paint left on average matches what the source lets through.
 *
 * gray: the pattern as saved ({data: Uint8Array}, 0..255); through(g): share of the paint
 * the source keeps where the pattern is g (0..1), rising or falling; spacing: Krita spacing.
 */
export function strokeTexture(gray, through, spacing) {
  const hist = new Float64Array(256);
  for (const v of gray.data) hist[v]++;
  const n = gray.data.length || 1;
  const average = (f) => { let t = 0; for (let v = 0; v < 256; v++) if (hist[v]) t += f(v / 255) * hist[v] / n; return t; };
  const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
  const target = average((g) => clamp01(through(g)));
  const rising = through(1) >= through(0); // paint stays where the pattern is light
  const contrast = 2;
  const buildup = Math.min(Math.max(0.6 / Math.sqrt(Math.max(spacing, 0.01)), 1), 6);
  const left = (g, b) => { const v = clamp01((g - b - 0.5) * contrast + 0.5); return rising ? v : 1 - v; };
  const coverage = (b) => average((g) => 1 - (1 - left(g, b)) ** buildup);
  // Raising brightness darkens the pattern: less paint left if it stays on the light parts.
  const solve = (goal) => {
    let lo = -1, hi = 1;
    for (let i = 0; i < 30; i++) {
      const mid = (lo + hi) / 2;
      if ((coverage(mid) > goal) === rising) lo = mid; else hi = mid;
    }
    return (lo + hi) / 2;
  };
  // Patterns with few tones (a black/white check) hit the target over a whole range of
  // brightness; take its middle, away from the edges where one tone starts to flip.
  const brightness = (solve(target + 0.01) + solve(target - 0.01)) / 2;
  return { brightness, contrast, strength: 1, invert: rising, mode: 1 };
}

/** Largest side (px) the dab model below works at; bigger tips are averaged down to it. */
const MODEL_SIDE = 64;

/**
 * The dab Krita textures, as alpha (0..1) on a side × side grid at the size it's painted
 * (capped at MODEL_SIDE). Krita textures the tip itself, before flow and opacity, so a big,
 * speckled tip image shrunk to a few pixels averages out to a faint dab.
 * mask: the tip image ({width, height, data}, 255 = paint), or null for Krita's round tip,
 * which is solid out to `hardness` of its radius, then falls as (1 - r²) / (1 - hardness²)
 * (KisCircleMaskGenerator).
 */
export function dabProfile(mask, size, hardness = 1) {
  const side = Math.max(2, Math.min(Math.round(size), MODEL_SIDE));
  const a = new Float64Array(side * side);
  if (mask) {
    const span = (i, n) => [Math.floor(i * n / side), Math.max(Math.floor(i * n / side) + 1, Math.floor((i + 1) * n / side))];
    for (let y = 0; y < side; y++) {
      const [y0, y1] = span(y, mask.height);
      for (let x = 0; x < side; x++) {
        const [x0, x1] = span(x, mask.width);
        let t = 0;
        for (let yy = y0; yy < y1; yy++) for (let xx = x0; xx < x1; xx++) t += mask.data[yy * mask.width + xx];
        a[y * side + x] = t / ((x1 - x0) * (y1 - y0) * 255);
      }
    }
  } else {
    const f = Math.min(Math.max(hardness, 0.05), 1);
    for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) {
      const dx = (2 * x + 1) / side - 1, dy = (2 * y + 1) / side - 1, r2 = dx * dx + dy * dy;
      a[y * side + x] = r2 >= 1 ? 0 : r2 <= f * f ? 1 : (1 - r2) / (1 - f * f);
    }
  }
  return { side, a };
}

const LEVELS = 64, ROWS = 24;
const MULTIPLY = 0, SUBTRACT = 1;
// What one dab keeps of alpha a where the pattern leaves `left` (0..1) of a full dab.
const KEEP = {
  [MULTIPLY]: (a, left) => a * left,
  [SUBTRACT]: (a, left) => Math.max(a - (1 - left), 0),
};

/** Krita never puts dabs closer than this (px; MIN_DISTANCE_SPACING in kis_distance_information.cpp). */
const MIN_STEP = 0.5;

/**
 * How a straight stroke of this dab builds up, by texture mode, across its width: for each
 * of ROWS bands and each pattern level left = i / LEVELS, the band's average alpha, plus the
 * untextured stroke's (plain). The middle of a stroke stacks more dabs than its edges, so
 * per-dab texture fills in there first. A pixel sees a dab every spacing × size px (at least MIN_STEP) as the stroke passes, and
 * the dabs there stack as 1 - Π(1 - flow × kept) (Krita's default "creamy" wash). Scatter
 * moves each dab up to ±scatter × size both ways, spin turns it up to ±spin × 180°, and
 * ratio squashes it, as Krita's Scatter, Rotation and Ratio options do. angles: the tip's
 * turns (radians) against the stroke to average over, as it's only known for a tip that
 * follows the stroke; an oval across the stroke stacks fewer dabs than one along it.
 * dab: {spacing, flow, size, scatter, spin, ratio, angles}.
 */
function buildup(profile, { spacing, flow, size, scatter = 0, spin = 0, ratio = 1, angles = [0] }) {
  const { side, a } = profile;
  const unit = side / Math.max(size, 1); // model px per canvas px
  const step = Math.max(spacing * size, MIN_STEP) * unit;
  const spread = Math.min(scatter, 4) * side, half = side / 2;
  const px = (x, y) => (x >= 0 && y >= 0 && x < side && y < side ? a[y * side + x] : 0);
  const at = (x, y) => { // the tip at (x, y) from its centre, bilinear; 0 outside
    const fx = x + half - 0.5, fy = y + half - 0.5;
    if (fx <= -1 || fy <= -1 || fx >= side || fy >= side) return 0;
    const x0 = Math.floor(fx), y0 = Math.floor(fy), tx = fx - x0, ty = fy - y0;
    return (px(x0, y0) * (1 - tx) + px(x0 + 1, y0) * tx) * (1 - ty) + (px(x0, y0 + 1) * (1 - tx) + px(x0 + 1, y0 + 1) * tx) * ty;
  };
  const random = (() => { let t = 0x9e3779b9; return () => { t = (t + 0x6d2b79f5) | 0; let r = Math.imul(t ^ (t >>> 15), 1 | t); r ^= r + Math.imul(r ^ (r >>> 7), 61 | r); return ((r ^ (r >>> 14)) >>> 0) / 4294967296; }; })();
  const reach = half * Math.SQRT2 + spread; // how far from a pixel a dab centre can be and still touch it
  const PHASES = spread > 0 || spin > 0 ? 8 : 4;
  const rows = Array.from({ length: ROWS }, () => []);
  for (const angle of angles) {
    for (let r = 0; r < ROWS; r++) {
      const y = ((r + 0.5) / ROWS * 2 - 1) * reach;
      for (let p = 0; p < PHASES; p++) {
        const hits = [];
        for (let x = -reach + (p + 0.5) / PHASES * step; x < reach; x += step) {
          const dx = spread * (2 * random() - 1), dy = spread * (2 * random() - 1);
          const turn = angle + spin * Math.PI * (2 * random() - 1), cos = Math.cos(turn), sin = Math.sin(turn);
          const ux = -(x + dx), uy = y - dy; // pixel relative to the dab centre
          const h = at(ux * cos + uy * sin, (uy * cos - ux * sin) / Math.max(ratio, 0.05));
          if (h > 0.001) hits.push(h);
        }
        if (hits.length) rows[r].push(hits);
      }
    }
  }
  const band = (r, keep) => {
    let total = 0;
    for (const hits of rows[r]) { let clear = 1; for (const h of hits) clear *= 1 - flow * keep(h); total += 1 - clear; }
    return total / (PHASES * angles.length);
  };
  const plain = rows.map((_, r) => band(r, (h) => h));
  const table = {};
  for (const mode of [MULTIPLY, SUBTRACT]) {
    table[mode] = rows.map((_, r) => Float64Array.from({ length: LEVELS + 1 }, (_, i) => band(r, (h) => KEEP[mode](h, i / LEVELS))));
  }
  return { plain, table };
}

/**
 * Texture settings for a texture the source applies to the stroke as a whole (Procreate
 * grain, CSP texture without "each tip"), worked out from the dab Krita will texture rather than a rule of thumb (see
 * strokeTexture for why that's hard). For each contrast Krita's slider allows and each of
 * Multiply and Subtract, brightness is solved so the modelled stroke keeps as much paint
 * on average as the source; of those that get there, the pick is the one closest to the
 * source pixel by pixel: across the pattern's tones, and across the stroke, whose middle
 * fills in before its edges. Faint dabs (a big tip image shrunk to a few pixels) tend to get Multiply:
 * Subtract takes a fixed amount off each dab and can leave nothing.
 *
 * gray, through: as strokeTexture; profile: dabProfile(); dab: as buildup().
 */
export function dabTexture(gray, through, profile, dab) {
  const hist = new Float64Array(256);
  for (const v of gray.data) hist[v]++;
  const n = gray.data.length || 1;
  const levels = [];
  for (let v = 0; v < 256; v++) if (hist[v]) levels.push([v / 255, hist[v] / n, Math.min(Math.max(through(v / 255), 0), 1)]);
  const rising = through(1) >= through(0);
  const { plain, table } = buildup(profile, { ...dab, flow: Math.min(Math.max(dab.flow, 0.01), 1) });
  const plainTotal = plain.reduce((sum, p) => sum + p, 0), plainSquares = plain.reduce((sum, p) => sum + p * p, 0);
  if (plainTotal < 1e-6) return strokeTexture(gray, through, dab.spacing);
  const lookup = (t, left) => { const x = left * LEVELS, i = Math.min(Math.floor(x), LEVELS - 1); return t[i] + (t[i + 1] - t[i]) * (x - i); };
  const left = (g, b, c) => { const v = Math.min(Math.max((g - b - 0.5) * c + 0.5, 0), 1); return rising ? v : 1 - v; };
  const target = levels.reduce((sum, [, w, keep]) => sum + w * keep, 0);
  let best = null;
  for (const mode of [MULTIPLY, SUBTRACT]) {
    const bands = table[mode];
    const mean = Float64Array.from({ length: LEVELS + 1 }, (_, i) => bands.reduce((sum, t) => sum + t[i], 0));
    const kept = (b, c) => levels.reduce((sum, [g, w]) => sum + w * lookup(mean, left(g, b, c)), 0) / plainTotal;
    for (let c = 0.25; c <= 2.001; c += 0.25) {
      // Raising brightness darkens the pattern: less paint left if it stays on the light parts.
      let lo = -1, hi = 1;
      for (let i = 0; i < 30; i++) { const mid = (lo + hi) / 2; if ((kept(mid, c) > target) === rising) lo = mid; else hi = mid; }
      const b = (lo + hi) / 2;
      let error = 0;
      for (const [g, w, keep] of levels) {
        const l = left(g, b, c);
        for (let r = 0; r < ROWS; r++) error += w * (lookup(bands[r], l) - plain[r] * keep) ** 2;
      }
      error /= plainSquares;
      // Settings that can't reach the source's overall paint within Krita's brightness range
      // only win if none can: a stroke that's too dark or light shows more than its grain.
      const reached = Math.abs(kept(b, c) - target) < 0.02;
      if (!best || (reached && !best.reached) || (reached === best.reached && error < best.error - 1e-9)) {
        best = { error, reached, mode, brightness: b, contrast: c };
      }
    }
  }
  return {
    brightness: best.brightness, contrast: best.contrast, strength: 1, mode: best.mode,
    // Multiply keeps what the mask lets through; Subtract takes the mask away.
    invert: best.mode === MULTIPLY ? !rising : rising,
  };
}

/** Krita's Texture option, for a pattern already added to the pool as `filename`. */
export function textureOption(params, { filename, png, width, height, scale, brightness = 0, contrast = 1,
  strength = 1, invert = false, mode = 0 }) {
  const digest = md5(png);
  const b64twice = (bytes) => btoa(base64(bytes));
  Object.assign(params, {
    'Texture/Pattern/Enabled': 'true',
    'Texture/Pattern/Name': filename,
    'Texture/Pattern/PatternFileName': filename,
    'Texture/Pattern/Pattern': ['bytearray', b64twice(png)],
    'Texture/Pattern/PatternMD5': ['bytearray', b64twice(digest)],
    'Texture/Pattern/PatternMD5Sum': hex(digest),
    'Texture/Pattern/Scale': fmt(scale),
    'Texture/Pattern/Brightness': fmt(brightness),
    'Texture/Pattern/Contrast': fmt(contrast),
    'Texture/Pattern/Strength': fmt(strength),
    'Texture/Pattern/Invert': invert ? 'true' : 'false',
    'Texture/Pattern/TexturingMode': String(mode),
    'Texture/Pattern/CutoffLeft': '0',
    'Texture/Pattern/CutoffRight': '255',
    'Texture/Pattern/CutoffPolicy': '0',
    'Texture/Pattern/MaximumOffsetX': String(width),
    'Texture/Pattern/MaximumOffsetY': String(height),
    'Texture/Pattern/OffsetX': '0',
    'Texture/Pattern/OffsetY': '0',
    'Texture/Pattern/isRandomOffsetX': 'false',
    'Texture/Pattern/isRandomOffsetY': 'false',
    'Texture/Strength/Sensor': sensorXml([]),
    'Texture/Strength/StrengthVersion': '2',
    'Texture/Strength/UseCurve': 'true',
    'Texture/Strength/UseSameCurve': 'false',
    'Texture/Strength/Value': '1',
    'Texture/Strength/curveMode': '0',
  });
}
