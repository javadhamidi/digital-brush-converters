// Stand-ins for Procreate's built-in shapes and grains. Brushes made from Procreate's own
// library store only the image's file name (bundledShapePath / bundledGrainPath), not the
// image, and those images are Procreate's, so they can't be shipped here. Instead the name
// picks a look-alike: a Krita round tip where that is what the image is (hard, soft, oval),
// or a tip / grain generated from seeded noise ("Brush-Preset-Ink-Sponge2.jpg" -> a porous
// sponge tip). The same name always generates the same pixels, so brushes sharing a
// built-in share one file in the bundle. DOM-free.

const TIP = 256;
const GRAIN = 512;
/** Texture scale for a generated grain, on top of the brush's own grain scale. Its features
 *  are a few pixels across, like the fine detail of Procreate's own (larger) grain images. */
export const GRAIN_SCALE = 1;

const clamp01 = (v) => Math.min(Math.max(v, 0), 1);
const smooth = (a, b, v) => { const t = clamp01((v - a) / (b - a)); return t * t * (3 - 2 * t); };

/** Seeded PRNG (mulberry32) from a string. */
function rng(seed) {
  let h = 2166136261;
  for (const c of String(seed)) h = Math.imul(h ^ c.charCodeAt(0), 16777619);
  return () => {
    h = (h + 0x6D2B79F5) | 0;
    let t = Math.imul(h ^ (h >>> 15), 1 | h);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Tileable gradient (Perlin) noise over cx × cy cells, wrapping around; about 0..1. */
function noiseLayer(rand, cx, cy) {
  const gx = new Float32Array(cx * cy), gy = new Float32Array(cx * cy);
  for (let i = 0; i < gx.length; i++) { const a = rand() * 2 * Math.PI; gx[i] = Math.cos(a); gy[i] = Math.sin(a); }
  const fade = (t) => t * t * t * (t * (t * 6 - 15) + 10);
  return (u, v) => { // u, v in 0..1 across the tile
    const x = u * cx, y = v * cy;
    const x0 = Math.floor(x), y0 = Math.floor(y), fx = x - x0, fy = y - y0;
    const xa = ((x0 % cx) + cx) % cx, xb = (xa + 1) % cx;
    const ya = ((y0 % cy) + cy) % cy, yb = (ya + 1) % cy;
    const dot = (ix, iy, dx, dy) => gx[iy * cx + ix] * dx + gy[iy * cx + ix] * dy;
    const sx = fade(fx), sy = fade(fy);
    const top = dot(xa, ya, fx, fy) + (dot(xb, ya, fx - 1, fy) - dot(xa, ya, fx, fy)) * sx;
    const bottom = dot(xa, yb, fx, fy - 1) + (dot(xb, yb, fx - 1, fy - 1) - dot(xa, yb, fx, fy - 1)) * sx;
    return 0.5 + (top + (bottom - top) * sy);
  };
}

/** Fractal noise, roughly 0..1: `octaves` layers from cx × cy cells, each twice as fine. */
function fbm(rand, cx, cy = cx, octaves = 4, gain = 0.5) {
  const layers = [];
  let amp = 1, total = 0;
  for (let o = 0; o < octaves; o++) {
    layers.push([noiseLayer(rand, cx << o, cy << o), amp]);
    total += amp;
    amp *= gain;
  }
  return (u, v) => { let s = 0; for (const [f, a] of layers) s += f(u, v) * a; return s / total; };
}

/** Stretch a field so its 2nd..98th percentiles land on 0..1. */
function normalise(data) {
  const sorted = Float32Array.from(data).sort();
  const lo = sorted[Math.floor(sorted.length * 0.02)], hi = sorted[Math.floor(sorted.length * 0.98)];
  const k = hi > lo ? 1 / (hi - lo) : 1;
  for (let i = 0; i < data.length; i++) data[i] = clamp01((data[i] - lo) * k);
  return data;
}

function field(side, f) {
  const out = new Float32Array(side * side);
  for (let y = 0; y < side; y++) for (let x = 0; x < side; x++) out[y * side + x] = f((x + 0.5) / side, (y + 0.5) / side);
  return out;
}

const toGray = (side, values) => ({ width: side, height: side, data: Uint8Array.from(values, (v) => Math.round(clamp01(v) * 255)) });

// ---------------------------------------------------------------- grains (255 = paint shows)

/** Value below which the darkest `share` of a field lies. */
function quantile(data, share) {
  const sorted = Float32Array.from(data).sort();
  return sorted[Math.min(Math.floor(sorted.length * share), sorted.length - 1)];
}

/** Tone a field so about `dark` of it holds the paint back (dark) and the rest lets it through,
 *  with a soft step `soft` (share of pixels) wide. Stand-ins err light: a stroke that comes out
 *  a little smoother is a smaller surprise than one broken into blotches. */
function tone(data, dark, soft = 0.2) {
  const lo = quantile(data, Math.max(dark - soft / 2, 0)), hi = quantile(data, Math.min(dark + soft / 2, 1));
  return data.map((v) => smooth(lo, hi, v));
}

const GRAINS = {
  paper: (r) => {
    const tooth = field(GRAIN, fbm(r, 128, 128, 3, 0.55));
    const drift = field(GRAIN, fbm(r, 8, 8, 2, 0.5));
    return tone(tooth.map((v, i) => v * 0.85 + drift[i] * 0.15), 0.28, 0.3);
  },
  charcoal: (r) => {
    const tooth = field(GRAIN, fbm(r, 128, 128, 2, 0.5));
    const fine = field(GRAIN, fbm(r, 256, 256, 1));
    return tone(tooth.map((v, i) => v * 0.75 + fine[i] * 0.25), 0.35, 0.18);
  },
  noise: (r) => tone(field(GRAIN, fbm(r, 256, 256, 1)), 0.3, 0.5),
  bark: (r) => {
    const streaks = field(GRAIN, fbm(r, 96, 6, 3, 0.55));
    const fine = field(GRAIN, fbm(r, 256, 32, 1));
    return tone(streaks.map((v, i) => v * 0.75 + fine[i] * 0.25), 0.3, 0.25);
  },
  grunge: (r) => {
    // Mostly clean, with specks that gather in patches.
    const patches = normalise(field(GRAIN, fbm(r, 6, 6, 3, 0.55)));
    const specks = field(GRAIN, fbm(r, 160, 160, 2, 0.5));
    return tone(specks.map((v, i) => v + (patches[i] - 0.5) * 0.25), 0.22, 0.15);
  },
  canvas: (r) => {
    const n = field(GRAIN, fbm(r, 128, 128, 1));
    const k = 96 * Math.PI; // 48 threads each way
    return tone(field(GRAIN, (u, v) => {
      const warp = Math.sin(u * k), weft = Math.sin(v * k);
      return (Math.abs(warp) > Math.abs(weft) ? warp * warp : weft * weft) - 0.4 * Math.abs(warp * weft);
    }).map((v, i) => v + (n[i] - 0.5) * 0.5), 0.3, 0.3);
  },
};

const GRAIN_RULES = [
  [/canvas|linen|weave|fabric|burlap|cloth/i, 'canvas', 'canvas weave'],
  [/bark|wood|streak|fibre|fiber|hair/i, 'bark', 'streaky bark'],
  [/charcoal|chalk|co[au]?rse|rough|6b|vine|conte|graphite|crayon/i, 'charcoal', 'charcoal tooth'],
  [/noise|static|grit|sand|salt|speck/i, 'noise', 'fine noise'],
  [/dirt|grunge|bonobo|splat|spatter|stain|blot|munch|crump|rust|concrete|stone/i, 'grunge', 'grungy'],
  [/./, 'paper', 'paper'],
];

/**
 * A generated grain for one of Procreate's built-in grain names.
 * Returns {gray: {width, height, data: 0..255, 255 = paint shows}, label, scale}.
 */
export function builtinGrain(name) {
  const [, kind, label] = GRAIN_RULES.find(([re]) => re.test(name));
  return { gray: toGray(GRAIN, GRAINS[kind](rng(name))), label, scale: GRAIN_SCALE };
}

// ---------------------------------------------------------------- shapes (255 = paint)

/** Radius field of an irregular outline: r0 ± wobble, smooth around the circle. */
function wobble(r, cells, r0, amount) {
  const f = fbm(r, cells, 1, 3, 0.5);
  return (theta) => r0 + (f((theta / (2 * Math.PI) + 1) % 1, 0.5) - 0.5) * 2 * amount;
}

const polar = (u, v) => { const x = u - 0.5, y = v - 0.5; return [Math.hypot(x, y), Math.atan2(y, x)]; };
const edge = (d, r, soft = 1.5 / TIP) => 1 - smooth(r - soft, r + soft, d);

const SHAPES = {
  sponge: (r) => {
    const pores = normalise(field(TIP, fbm(r, 20, 20, 3, 0.6)));
    return field(TIP, (u, v) => { const [d] = polar(u, v); return edge(d, 0.44, 0.04); })
      .map((a, i) => a * smooth(0.36, 0.46, pores[i]));
  },
  dry: (r) => {
    const outline = wobble(r, 10, 0.42, 0.035);
    const holes = normalise(field(TIP, fbm(r, 24, 24, 3, 0.5)));
    return field(TIP, (u, v) => {
      const [d, t] = polar(u, v);
      const r0 = outline(t), rim = smooth(0.55, 1, d / r0); // 0 in the core, 1 at the edge
      return edge(d, r0) * smooth(0.3, 0.42, holes[Math.floor(v * TIP) * TIP + Math.floor(u * TIP)] + 0.5 * (1 - rim));
    });
  },
  blotch: (r) => {
    const outline = wobble(r, 6, 0.36, 0.1);
    return field(TIP, (u, v) => { const [d, t] = polar(u, v); return edge(d, outline(t)); });
  },
  gritty: (r) => {
    const grit = normalise(field(TIP, fbm(r, 32, 32, 3, 0.5)));
    return field(TIP, (u, v) => { const [d] = polar(u, v); return edge(d, 0.44, 0.06); })
      .map((a, i) => a * smooth(0.05, 0.3, grit[i]));
  },
  block: (r, { ratio = 1, rough = false }) => {
    const hw = 0.44, hh = 0.44 * ratio;
    const grit = rough ? normalise(field(TIP, fbm(r, 24, 24, 3, 0.5))) : null;
    return field(TIP, (u, v) => {
      const d = Math.max(Math.abs(u - 0.5) / hw, Math.abs(v - 0.5) / hh); // 1 on the edge
      const i = Math.floor(v * TIP) * TIP + Math.floor(u * TIP);
      return rough ? edge(d + (grit[i] - 0.5) * 0.12, 1, 0.02) * smooth(0.02, 0.15, grit[i]) : edge(d, 1, 1.5 / TIP / hh);
    });
  },
  // Bristles and lines spread across the tip's height: Krita lays a tip's width along the
  // stroke when it follows the stroke, so they paint parallel streaks.
  bristles: (r, { count = 9, flat = false }) => {
    const hairs = Array.from({ length: count }, (_, i) => ({
      y: 0.08 + (0.84 * (i + 0.5)) / count + (r() - 0.5) * (0.4 / count),
      h: (0.5 + r() * 0.5) * (0.42 / count),
      w: flat ? 0.12 + r() * 0.03 : 0.04 + r() * 0.04,
      a: 0.75 + r() * 0.25,
    }));
    return field(TIP, (u, v) => {
      let a = 0;
      for (const b of hairs) a = Math.max(a, b.a * edge(Math.hypot((u - 0.5) / b.w, (v - b.y) / b.h), 1, 0.15));
      return a;
    });
  },
  lines: (r, { count = 6 }) => {
    const lines = Array.from({ length: count }, (_, i) => ({
      y: 0.12 + (0.76 * (i + 0.5)) / count + (r() - 0.5) * (0.3 / count),
      h: 0.012 + r() * 0.012,
      len: 0.3 + r() * 0.12,
      a: 0.8 + r() * 0.2,
    }));
    return field(TIP, (u, v) => {
      let a = 0;
      for (const l of lines) {
        const dx = Math.max(Math.abs(u - 0.5) - l.len + l.h, 0); // a capsule: flat sides, round ends
        a = Math.max(a, l.a * edge(Math.hypot(dx, v - l.y) / l.h, 1, 0.3));
      }
      return a;
    });
  },
};

// [name test, Krita tip]. 'round' tips are Krita's own round (auto) brush: {hardness, ratio, exact}.
const SHAPE_RULES = [
  [/sponge|foam|porous/i, { kind: 'sponge', label: 'porous sponge' }],
  [/dry/i, { kind: 'dry', label: 'dry-edged round' }],
  [/blotch|splat|blob|stain|puddle/i, { kind: 'blotch', label: 'irregular blotch' }],
  [/charcoal.*block|block.*charcoal|chalk.*block|pastel.*block/i, { kind: 'block', ratio: 0.55, rough: true, label: 'rough block' }],
  [/flat|filbert|bright/i, { kind: 'bristles', count: 11, flat: true, label: 'flat bristle' }],
  [/lines|stack|stripe|hatch/i, { kind: 'lines', count: 6, label: 'parallel lines' }],
  [/rake|bristle|comb|fan|hair/i, { kind: 'bristles', count: 9, label: 'bristle rake' }],
  [/acrylic|square|rough.*rect/i, { kind: 'block', ratio: 1, rough: /acrylic|rough/i, label: 'rough square' }],
  [/brick|rect|block|box|bar/i, { kind: 'block', ratio: 0.5, label: 'brick' }],
  [/charcoal|chalk|pastel|crayon|grain|rough|grit|texture|noise/i, { kind: 'gritty', label: 'gritty round' }],
  [/oval|ellip/i, { kind: 'round', hardness: 1, ratio: 0.5, label: 'oval' }],
  [/soft|glow|air|blur|fuzz|feather|mist|cloud|haze/i, { kind: 'round', hardness: 0.3, ratio: 1, label: 'soft round' }],
  [/medium/i, { kind: 'round', hardness: 0.65, ratio: 1, label: 'medium round' }],
  [/hard|round|circle|disc|disk|point|dot/i, { kind: 'round', hardness: 1, ratio: 1, label: 'hard round', exact: true }],
  [/ink|pen|marker|liner/i, { kind: 'round', hardness: 1, ratio: 1, label: 'hard round' }],
];

/**
 * A stand-in for one of Procreate's built-in shape names, or null when the name gives no clue.
 * Round ones: {kind: 'round', hardness, ratio, label, exact}. Others also carry
 * mask: {width, height, data: 0..255, 255 = paint}.
 */
export function builtinShape(name) {
  if (!name) return null;
  const rule = SHAPE_RULES.find(([re]) => re.test(name));
  if (!rule) return null;
  const spec = { ...rule[1], rough: typeof rule[1].rough === 'object' ? rule[1].rough.test(name) : rule[1].rough };
  if (spec.kind === 'round') return { exact: false, ...spec };
  return { ...spec, mask: toGray(TIP, SHAPES[spec.kind](rng(name), spec)) };
}
