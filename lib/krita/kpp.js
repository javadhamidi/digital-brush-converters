// Krita .kpp presets: a PNG thumbnail with the preset XML in a text chunk.

import { concat, crc32, enc } from '../bytes.js';
import { canvasToPng, makeCanvas, maskToCanvas } from '../image.js';

export const THUMB = 200;

/** Thumbnail colour schemes. Krita shows the preset PNG as is, so "dark" suits its dark themes.
 *  "krita" is the flat grey (RGB 206) behind the stroke on Krita's own default preset icons. */
export const THUMB_STYLES = {
  light: { background: '#ffffff', ink: '#141414' },
  dark: { background: '#2b2b2b', ink: '#e8e8e8' },
  krita: { background: '#cecece', ink: '#141414' },
};

const xmlAttr = (v) => `"${String(v).replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')}"`;

export function presetXml(preset) {
  const parts = [`<Preset paintopid="paintbrush" name=${xmlAttr(preset.name)}>`];
  for (const name of Object.keys(preset.params).sort()) {
    const v = preset.params[name];
    const [type, value] = Array.isArray(v) ? v : ['string', v];
    parts.push(`<param name=${xmlAttr(name)} type="${type}"><![CDATA[${value}]]></param>`);
  }
  parts.push('</Preset>');
  return parts.join(' ');
}

function chunk(type, data) {
  const head = new Uint8Array(8);
  new DataView(head.buffer).setUint32(0, data.length, false);
  head.set(enc.encode(type), 4);
  const crc = new Uint8Array(4);
  new DataView(crc.buffer).setUint32(0, crc32(concat([head.subarray(4), data])), false);
  return concat([head, data, crc]);
}

const isLatin1 = (s) => /^[\x00-\xff]*$/.test(s);
const latin1 = (s) => Uint8Array.from(s, (ch) => ch.charCodeAt(0));

/** Insert text chunks right after IHDR, before the image data, where readers that only
 *  parse the header (and Krita's own writer) put them. tEXt for Latin-1, else iTXt (UTF-8). */
export function pngWithText(png, entries) {
  const afterIhdr = 8 + 12 + 13; // signature + IHDR chunk
  const chunks = Object.entries(entries).map(([key, text]) => (isLatin1(text)
    ? chunk('tEXt', concat([latin1(key), new Uint8Array([0]), latin1(text)]))
    : chunk('iTXt', concat([latin1(key), new Uint8Array([0, 0, 0, 0, 0]), enc.encode(text)]))));
  return concat([png.subarray(0, afterIhdr), ...chunks, png.subarray(afterIhdr)]);
}

function curveAt(points, x) {
  if (!points) return 1;
  for (let i = 0; i + 1 < points.length; i++) {
    const [x0, y0] = points[i], [x1, y1] = points[i + 1];
    if (x0 <= x && x <= x1) return x1 === x0 ? y0 : y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
  }
  return points[points.length - 1][1];
}

function rng(seed) {
  let s = seed >>> 0;
  return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
}

const maskCanvases = new WeakMap();

/** Sample S-stroke with a pressure ramp, `ink` on `background` (dark on white by default). Returns a canvas.
 *  Used for the Procreate QuickLook thumbnails; .kpp presets use renderPreview below. */
export function renderStroke(dab, { width = THUMB, height = THUMB, background = THUMB_STYLES.light.background, ink: inkColor = THUMB_STYLES.light.ink } = {}) {
  const rand = rng(1);
  const ink = makeCanvas(width, height);
  const ctx = ink.getContext('2d');
  if (!maskCanvases.has(dab.mask)) maskCanvases.set(dab.mask, maskToCanvas(dab.mask));
  const tip = maskCanvases.get(dab.mask);
  const display = Math.min(Math.max(dab.size, 8), 46);
  const margin = display * 0.6 + 6;
  const length = width - 2 * margin;
  ctx.globalAlpha = dab.flow;
  ctx.imageSmoothingQuality = 'high';
  for (let t = 0; t <= 1;) {
    const x = margin + length * t;
    const y = height / 2 + Math.sin(t * 2 * Math.PI) * (height / 2 - margin);
    const pressure = Math.sin(t * Math.PI) ** 0.7;
    const d = Math.max(display * curveAt(dab.sizeCurve, pressure), 1);
    let angle = dab.angle;
    if (dab.followLine) angle += (Math.atan2(-Math.cos(t * 2 * Math.PI), 1) * 180 / Math.PI) * 0.9;
    if (dab.randomRotation) angle += rand() * 360;
    let cx = x, cy = y;
    if (dab.scatter) {
      cx += (rand() * 2 - 1) * dab.scatter * d;
      cy += (rand() * 2 - 1) * dab.scatter * d;
    }
    ctx.save();
    ctx.translate(cx, cy);
    ctx.rotate((-angle * Math.PI) / 180);
    ctx.drawImage(tip, -d / 2, (-d * dab.ratio) / 2, d, d * dab.ratio);
    ctx.restore();
    t += Math.max(d * dab.spacing, 0.6) / (length * 1.35);
  }
  if (dab.pattern) {
    // Multiply the ink by the texture (dark texture = paint), tiled at its CSP scale.
    const p = dab.pattern;
    const scale = dab.patternScale * Math.min(1, 46 / Math.max(dab.size, 1));
    const tw = Math.max(Math.floor(p.width * scale), 2), th = Math.max(Math.floor(p.height * scale), 2);
    const tex = makeCanvas(tw, th);
    const tctx = tex.getContext('2d');
    const src = new Uint8ClampedArray(p.data.length);
    for (let i = 0; i < p.data.length; i += 4) {
      const a = p.data[i + 3] / 255;
      const lum = (0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]) * a + 255 * (1 - a);
      src[i + 3] = 90 + ((255 - lum) * 165) / 255;
    }
    const full = makeCanvas(p.width, p.height);
    full.getContext('2d').putImageData(new ImageData(src, p.width, p.height), 0, 0);
    tctx.imageSmoothingEnabled = false;
    tctx.drawImage(full, 0, 0, tw, th);
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = ctx.createPattern(tex, 'repeat');
    ctx.fillRect(0, 0, width, height);
    ctx.globalCompositeOperation = 'source-over';
  }
  // Colour the ink and lay it on the background.
  ctx.globalAlpha = 1;
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = inkColor;
  ctx.fillRect(0, 0, width, height);
  const out = makeCanvas(width, height);
  const octx = out.getContext('2d');
  octx.fillStyle = background;
  octx.fillRect(0, 0, width, height);
  octx.globalAlpha = dab.opacity;
  octx.drawImage(ink, 0, 0);
  return out;
}

// ---------------------------------------------------------------------------------------------
// The .kpp preview: a "blunt ogee". Two circular arcs of equal radius, tangent where they meet,
// fitted as large as they go inside the circle Krita's pop-up palette crops preset icons to.
// Line weight is a log scale of brush size, so a 3 px liner still reads on the 32 px toolbar
// button and a 400 px airbrush doesn't swamp the icon. Pressure stays near full along the whole
// stroke, so round tips end in round caps and the preview shows the brush's real width.
// (renderStroke above is still used for the Procreate QuickLook thumbnails.)

const PREVIEW = {
  arc: 124, // degrees each arc turns
  tilt: 40, // angle of the line from the start to the end, degrees above horizontal
  weight: [17, 74], // full-pressure diameter in the 200 px icon for a 2 px and a 300 px brush
  radius: 94, // every dab stays inside this circle (the pop-up palette crops at 100)
  maxScatter: 26, // cap on scatter offsets, px
  cap: 0.16, // pressure eases down over the first and last 16% of the stroke...
  floor: 0.7, // ...but never below 70%
};

const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);

/** Brush size in px -> full-pressure diameter in the icon. */
function displaySize(size) {
  const [lo, hi] = PREVIEW.weight;
  return lo + (hi - lo) * clamp(Math.log(Math.max(size, 1) / 2) / Math.log(300 / 2), 0, 1);
}

/** Pen pressure at arc-length fraction u. */
function pressureAt(u) {
  const t = clamp(Math.min(u, 1 - u) / PREVIEW.cap, 0, 1);
  return PREVIEW.floor + (1 - PREVIEW.floor) * t * t * (3 - 2 * t);
}

/** The ogee as dense points (y down) with arc lengths, radius 1, centred on the origin. */
const OGEE = (() => {
  const n = 700, a = (PREVIEW.arc * Math.PI) / 180;
  // The chord between the ends sits at arc/2 above horizontal; turn it to PREVIEW.tilt.
  const turn = ((PREVIEW.tilt - PREVIEW.arc / 2) * Math.PI) / 180, c = Math.cos(turn), s = Math.sin(turn);
  const pts = [];
  for (let i = 0; i <= n; i++) {
    const t = i / n, th = a * Math.abs(1 - 2 * t);
    // The first arc curves into the centre; the second is the first turned half a circle about it.
    const [x, y] = t < 0.5 ? [-Math.sin(th), 1 - Math.cos(th)] : [Math.sin(th), Math.cos(th) - 1];
    const p = [x * c + y * s, -x * s + y * c];
    p.push(i ? pts[i - 1][2] + Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0);
    pts.push(p);
  }
  return { pts, len: pts[n][2] };
})();

/** Scale the ogee up as far as it fits in the circle, allowing for the stroke's half-width at each point. */
function fitOgee(display, dab) {
  const spread = Math.min((dab.scatter || 0) * display, PREVIEW.maxScatter);
  let scale = Infinity;
  for (const [x, y, l] of OGEE.pts) {
    const half = (display * curveAt(dab.sizeCurve, pressureAt(l / OGEE.len))) / 2 + spread;
    const dist = Math.hypot(x, y);
    if (dist > 1e-6) scale = Math.min(scale, (PREVIEW.radius - half) / dist);
  }
  if (!Number.isFinite(scale) || scale <= 0) scale = 1;
  const mid = THUMB / 2;
  return { pts: OGEE.pts.map(([x, y, l]) => [mid + x * scale, mid + y * scale, l * scale]), len: OGEE.len * scale };
}

/** Position, direction (degrees, y up like Krita's angles) and arc-length fraction at distance d along the path. */
function pointAt({ pts, len }, d) {
  let lo = 0, hi = pts.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (pts[m][2] < d) lo = m; else hi = m; }
  const [x0, y0, l0] = pts[lo], [x1, y1, l1] = pts[hi];
  const f = l1 > l0 ? (d - l0) / (l1 - l0) : 0;
  return { x: x0 + (x1 - x0) * f, y: y0 + (y1 - y0) * f, dir: (Math.atan2(-(y1 - y0), x1 - x0) * 180) / Math.PI, u: len ? d / len : 0 };
}

/** Texture as an alpha canvas (dark = paint), contrast stretched between its 2nd and 98th percentiles. */
const previewTextures = new WeakMap();
function textureCanvas(p) {
  if (!previewTextures.has(p)) {
    const lum = new Float32Array(p.width * p.height);
    for (let i = 0, j = 0; i < p.data.length; i += 4, j++) {
      const a = p.data[i + 3] / 255;
      lum[j] = (0.299 * p.data[i] + 0.587 * p.data[i + 1] + 0.114 * p.data[i + 2]) * a + 255 * (1 - a);
    }
    const sorted = Float32Array.from(lum).sort();
    const lo = sorted[Math.floor(sorted.length * 0.02)], span = Math.max(sorted[Math.floor(sorted.length * 0.98)] - lo, 1);
    const px = new Uint8ClampedArray(p.data.length);
    for (let j = 0; j < lum.length; j++) px[j * 4 + 3] = 40 + (1 - clamp((lum[j] - lo) / span, 0, 1)) * 215;
    const c = makeCanvas(p.width, p.height);
    c.getContext('2d').putImageData(new ImageData(px, p.width, p.height), 0, 0);
    previewTextures.set(p, c);
  }
  return previewTextures.get(p);
}

/** The preset preview: `ink` on `background`, light on dark by default. Returns a THUMB-square canvas. */
export function renderPreview(dab, { background = THUMB_STYLES.dark.background, ink = THUMB_STYLES.dark.ink } = {}) {
  const cover = makeCanvas(THUMB, THUMB);
  const ctx = cover.getContext('2d');
  if (!maskCanvases.has(dab.mask)) maskCanvases.set(dab.mask, maskToCanvas(dab.mask));
  const tip = maskCanvases.get(dab.mask);
  const display = displaySize(dab.size);
  const path = fitOgee(display, dab);

  // Stamp the tip along the path (coverage only; colour comes last).
  const rand = rng(1);
  const ratio = dab.ratio || 1;
  ctx.globalAlpha = dab.flow;
  ctx.imageSmoothingQuality = 'high';
  for (let d = 0; d <= path.len;) {
    const p = pointAt(path, d);
    const size = Math.max(display * curveAt(dab.sizeCurve, pressureAt(p.u)), 1);
    let angle = dab.angle;
    if (dab.followLine) angle += p.dir;
    if (dab.randomRotation) angle += rand() * 360;
    let { x, y } = p;
    if (dab.scatter) {
      const r = Math.min(dab.scatter * size, PREVIEW.maxScatter);
      x += (rand() * 2 - 1) * r;
      y += (rand() * 2 - 1) * r;
    }
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate((-angle * Math.PI) / 180);
    ctx.drawImage(tip, -size / 2, (-size * ratio) / 2, size, size * ratio);
    ctx.restore();
    d += Math.max(size * dab.spacing, 0.5);
  }
  ctx.globalAlpha = 1;

  if (dab.pattern) {
    // Multiply by the texture, scaled by the same factor as the tip (within limits) and smoothed.
    const p = dab.pattern;
    const scale = clamp(dab.patternScale * clamp(display / Math.max(dab.size, 1), 0.3, 1.25), 0.08, 2.5);
    const tex = makeCanvas(Math.max(Math.round(p.width * scale), 2), Math.max(Math.round(p.height * scale), 2));
    const tctx = tex.getContext('2d');
    tctx.imageSmoothingQuality = 'high';
    tctx.drawImage(textureCanvas(p), 0, 0, tex.width, tex.height);
    ctx.globalCompositeOperation = 'destination-in';
    ctx.fillStyle = ctx.createPattern(tex, 'repeat');
    ctx.fillRect(0, 0, THUMB, THUMB);
  }

  // Colour the ink and lay it on the background. Very low opacity is lifted so it still shows.
  ctx.globalCompositeOperation = 'source-in';
  ctx.fillStyle = ink;
  ctx.fillRect(0, 0, THUMB, THUMB);
  const out = makeCanvas(THUMB, THUMB);
  const o = out.getContext('2d');
  o.fillStyle = background;
  o.fillRect(0, 0, THUMB, THUMB);
  o.globalAlpha = Math.max(dab.opacity, 0.12);
  o.drawImage(cover, 0, 0);
  return out;
}

/** A .kpp from an already encoded thumbnail PNG, e.g. to give a preset a new name without redrawing it. */
export const kppFromPng = (png, preset) => pngWithText(png, { version: '2.2', preset: presetXml(preset) });

/** style: {background, ink} for the thumbnail. -> {data: .kpp bytes, thumbnail: canvas, png: thumbnail bytes} */
export async function kppBytes(preset, style = THUMB_STYLES.dark) {
  const thumbnail = renderPreview(preset.dab, style);
  const png = await canvasToPng(thumbnail);
  return { data: kppFromPng(png, preset), thumbnail, png };
}
