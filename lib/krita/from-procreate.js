// Map a Procreate brush (lib/procreate/read.js + decoded images) onto a Krita Pixel-brush
// preset, using the shared builders in ./preset.js. Returns the same shape as
// lib/krita/mapping.js convertBrush, so kppBytes / writeBundle work unchanged. DOM-free.

import { builtinGrain, builtinShape } from '../procreate/builtins.js';
import { grainGray, shapeMask } from '../procreate/read.js';
import { settingsWarnings, taperOf } from '../procreate/settings.js';
import { baseParams, buildTip, dabProfile, dabTexture, flat, fmt, LINEAR, radians, setOption, slug, textureOption } from './preset.js';

/** Gray mask (255 = paint) -> RGBA image whose coverage() is that mask. */
function maskImage(mask) {
  const data = new Uint8ClampedArray(mask.width * mask.height * 4);
  for (let i = 0; i < mask.data.length; i++) data[i * 4 + 3] = mask.data[i];
  return { width: mask.width, height: mask.height, data };
}

/** Gray (255 = white) -> opaque RGBA. */
function grayImage(gray) {
  const data = new Uint8ClampedArray(gray.width * gray.height * 4);
  for (let i = 0; i < gray.data.length; i++) data.set([gray.data[i], gray.data[i], gray.data[i], 255], i * 4);
  return { width: gray.width, height: gray.height, data };
}

/** Procreate's amount-style dynamics as a Krita sensor curve: 1 - amount + amount × curve. */
const amountCurve = (amount, curve) => (curve || LINEAR).map(([x, y]) => [x, 1 - amount + amount * y]);
const speedCurve = (s) => (s < 0 ? [[0, 1], [1, 1 + s]] : [[0, 1 - s], [1, 1]]);
/** Krita's colour (HSV) curves leave the colour alone at 0.5. */
const around = (lo, hi) => [[0, 0.5 + lo / 2], [1, 0.5 + hi / 2]];
// Procreate colour jitter -> Krita option, and the shift a jitter of 1 can make, both ways.
const COLOR_OPTIONS = [['hue', 'h', -1, 1], ['saturation', 's', -1, 0], ['lightness', 'v', 0, 1], ['darkness', 'v', -1, 0]];
/** Built-in image name without folders and extension ("Brush-Preset-Bark.png" -> "Brush-Preset-Bark"). */
const builtinStem = (name) => name.split('/').pop().replace(/\.[a-z0-9]+$/i, '');

/** Smallest brush (px) that gets a generated stand-in for a built-in grain. Tested in Krita
 *  5.3: on thinner strokes the texture breaks the line into specks and dashes, and a guessed
 *  grain isn't worth that. */
const STAND_IN_GRAIN_MIN_SIZE = 20;

/** Whether a brush with no Grain image gets a generated stand-in for its built-in grain. */
export const grainStandIn = (s) => !!s.bundledGrain && s.grainDepth > 0.005 && s.size >= STAND_IN_GRAIN_MIN_SIZE;

/**
 * brush: {name, settings, shapeImage: RGBA | null, grainImage: RGBA | null}
 * Returns {name, params, dab, warnings, mapped}.
 */
export async function procreateToKrita(brush, pool, imaging, maxTip = 1024) {
  const s = brush.settings;
  const startTaper = [taperOf(s, true), taperOf(s, false)].find((t) => t && t.start) || null;
  const builtinGrainUsed = !brush.grainImage && grainStandIn(s);
  const warnings = [...settingsWarnings({ ...s, hasGrain: !!brush.grainImage || builtinGrainUsed }, {
    azimuthMapped: true, taper: 'start', colorJitterMapped: true, tiltOpacityMapped: true,
  })];
  const mapped = [];
  const params = baseParams();
  const label = slug(brush.name);

  const size = Math.max(s.size, 1);
  const spacing = Math.min(Math.max(s.spacing, 0.02), 10);

  // Tip: Shape.png (white = paint), or a stand-in for Procreate's built-in shapes.
  const materials = [];
  let hardness = 1, roundness = s.roundness;
  if (brush.shapeImage) {
    materials.push({ name: 'shape', image: maskImage(shapeMask(brush.shapeImage, s.shapeInverted)) });
  } else if (!s.bundledShape) {
    warnings.push('no Shape.png; using a round tip');
  } else {
    const missing = `uses Procreate's built-in shape '${s.bundledShape}', which isn't in the file`;
    const stand = builtinShape(s.bundledShape);
    if (!stand) warnings.push(`${missing}; using a round tip`);
    else if (stand.mask) {
      const mask = s.shapeInverted ? { ...stand.mask, data: stand.mask.data.map((v) => 255 - v) } : stand.mask;
      materials.push({ name: `${builtinStem(s.bundledShape)} stand-in`, image: maskImage(mask) });
      warnings.push(`${missing}; using a generated ${stand.label} tip instead`);
    } else {
      hardness = stand.hardness;
      roundness *= stand.ratio;
      // Procreate's hard round is Krita's round tip: nothing to warn about.
      if (!stand.exact) warnings.push(`${missing}; using Krita's ${stand.label} tip instead`);
    }
  }
  const tip = await buildTip(materials, size, spacing, s.angle, hardness, 'shape', pool, label, false, maxTip, warnings, imaging);
  const files = tip.files;
  params.brush_definition = tip.xml;
  mapped.push(files.length ? 'tip image' : 'round tip');

  params.OpacityValue = fmt(s.opacity);
  params.FlowValue = fmt(s.flow);

  // Start taper: Krita can't see where a stroke will end, but it knows how far it has come
  // (the Distance sensor). Procreate doesn't say what its taper length is measured in; it's
  // taken here as up to ten brush widths.
  const taperLength = startTaper ? Math.round(Math.max(startTaper.start * 10 * size, 10)) : 0;
  const taperSensor = (amount) => ['distance', [[0, 1 - amount], [1, 1]], { periodic: '0', length: String(taperLength) }];

  // Size dynamics.
  const sizeSensors = [];
  if (s.pressureSize > 0) sizeSensors.push(['pressure', amountCurve(s.pressureSize, s.pressureSizeCurve), null]);
  if (Math.abs(s.speedSize) > 0.01) sizeSensors.push(['speed', speedCurve(s.speedSize), null]);
  if (s.sizeJitter > 0.01) sizeSensors.push(['fuzzy', [[0, 1 - s.sizeJitter], [1, 1]], null]);
  if (startTaper && startTaper.size > 0.01) sizeSensors.push(taperSensor(startTaper.size));
  if (sizeSensors.length) { setOption(params, 'Size', sizeSensors); mapped.push('size dynamics'); }

  // Opacity dynamics. Tilting the pencil fades the stroke; Krita's Tilt elevation sensor is 1
  // with the pen upright (and for a mouse) and 0 tilted over by 60° or more.
  const opSensors = [];
  if (s.pressureOpacity > 0) opSensors.push(['pressure', amountCurve(s.pressureOpacity, s.pressureOpacityCurve), null]);
  if (Math.abs(s.speedOpacity) > 0.01) opSensors.push(['speed', speedCurve(s.speedOpacity), null]);
  if (s.opacityJitter > 0.01) opSensors.push(['fuzzy', [[0, 1 - s.opacityJitter], [1, 1]], null]);
  if (startTaper && startTaper.opacity > 0.01) opSensors.push(taperSensor(startTaper.opacity));
  const tiltOpacity = Math.min(Math.max(s.tiltOpacity, 0), 1);
  if (tiltOpacity > 0.01) opSensors.push(['declination', [[0, 1 - tiltOpacity], [1, 1]], null]);
  if (opSensors.length) { setOption(params, 'Opacity', opSensors); mapped.push('opacity dynamics'); }
  if (startTaper) mapped.push('start taper');
  if (tiltOpacity > 0.01) mapped.push('fades with pen tilt');

  // Rotation. Azimuth (the pen's tilt direction; Krita's Tilt direction sensor, "ascension")
  // overrides Procreate's Rotation (follow the stroke) for Apple Pencil strokes, but not
  // Scatter (random rotation per stamp) or Randomized (random per stroke), which add on top.
  // Krita adds the random sensors to the angle; Rotation's strength would scale the pen or
  // stroke angle too (measured in Krita 5.3), so it stays at 1 and curves narrow the jitter:
  // Fuzzy Dab through 0.5 ± j/2 turns each dab up to ±j × 180°.
  const jitter = [];
  if (s.randomRotation) jitter.push(['fuzzystroke', null, null]);
  if (s.rotationJitter > 0.01) jitter.push(['fuzzy', [[0, 0.5 - s.rotationJitter / 2], [1, 0.5 + s.rotationJitter / 2]], null]);
  let randomRotation = false;
  if (s.azimuth) {
    setOption(params, 'Rotation', [['ascension', LINEAR, null], ...jitter]);
    mapped.push('rotation follows pen tilt direction (azimuth)');
    if (s.followStroke) warnings.push('follow-stroke rotation dropped: azimuth takes over, as with an Apple Pencil');
  } else if (s.followStroke) {
    setOption(params, 'Rotation', [['drawingangle', LINEAR, {
      fanCornersStep: '90', fanCornersEnabled: '0', lockedAngleMode: '0', angleOffset: '0',
    }], ...jitter]);
    mapped.push('rotation follows stroke');
  } else if (jitter.length) {
    randomRotation = true;
    setOption(params, 'Rotation', jitter);
  }
  if (jitter.length) mapped.push('random rotation');

  // Colour jitter -> Krita's HSV options: per stamp with Fuzzy Dab, once per stroke with
  // Fuzzy Stroke. Krita takes one curve per colour channel here, so the bigger of the two wins.
  const colour = {};
  for (const [name, option, lo, hi] of COLOR_OPTIONS) {
    const stamp = s[`${name}Jitter`] || 0, stroke = s[`${name}StrokeJitter`] || 0;
    const amount = Math.max(stamp, stroke);
    if (amount < 0.001) continue;
    const c = (colour[option] ||= { lo: 0, hi: 0, stroke: 0, stamp: 0 });
    c.lo += lo * amount; c.hi += hi * amount;
    c[stroke > stamp ? 'stroke' : 'stamp'] += amount;
  }
  for (const [option, c] of Object.entries(colour)) {
    setOption(params, option, [[c.stroke > c.stamp ? 'fuzzystroke' : 'fuzzy',
      around(Math.max(c.lo, -1), Math.min(c.hi, 1)), null]]);
  }
  if (Object.keys(colour).length) mapped.push('colour jitter');

  // Roundness -> ratio; jitter -> scatter; flips -> mirror.
  if (roundness < 0.999) {
    setOption(params, 'Ratio', [['pressure', flat(roundness), null]]);
    mapped.push(`roundness ${Math.round(roundness * 100)}%`);
  }
  if (s.jitter > 0.001) {
    setOption(params, 'Scatter', [['pressure', flat(1), null]], s.jitter);
    mapped.push('jitter (as scatter)');
  }
  if (s.flipX || s.flipY) {
    setOption(params, 'Mirror', [['fuzzy', null, null]]);
    params.HorizontalMirrorEnabled = s.flipX ? 'true' : 'false';
    params.VerticalMirrorEnabled = s.flipY ? 'true' : 'false';
    mapped.push('random flip');
  }

  // Grain -> texture. Procreate grain shows paint where it's white, and grains the stroke as
  // a whole (see strokeTexture, dabTexture). Its brightness/contrast are approximated. Built-in grains
  // aren't in the file, so a generated one of the same kind stands in.
  let pattern = null, gray = null, grainScale = s.grainScale, grainName = `${label} grain.png`;
  if (brush.grainImage) gray = grainGray(brush.grainImage, s.grainInverted);
  else if (builtinGrainUsed) {
    const stand = builtinGrain(s.bundledGrain);
    gray = s.grainInverted ? { ...stand.gray, data: stand.gray.data.map((v) => 255 - v) } : stand.gray;
    // Keep its specks well under the brush width (a tile feature is about 4 px at scale 1).
    grainScale = Math.min(grainScale, size / 16) * stand.scale;
    grainName = `${builtinStem(s.bundledGrain)} stand-in.png`;
    warnings.push(`uses Procreate's built-in grain '${s.bundledGrain}', which isn't in the file; using a generated ${stand.label} grain instead`);
  } else if (!brush.grainImage && s.bundledGrain && s.grainDepth > 0.005) {
    warnings.push(`uses Procreate's built-in grain '${s.bundledGrain}', which isn't in the file; no texture (too thin a brush for a generated stand-in)`);
  }
  if (gray) {
    const rgba = grayImage(gray);
    const { png, width, height } = await imaging.pattern(rgba);
    const filename = pool.add('patterns', grainName, png);
    textureOption(params, {
      filename, png, width, height,
      scale: grainScale * rgba.width / width,
      ...dabTexture(gray, (g) => 1 - s.grainDepth
        * (1 - Math.min(Math.max((g + s.grainBrightness - 0.5) * (1 + s.grainContrast) + 0.5, 0), 1)),
      dabProfile(files.length ? tip.mask : null, size, hardness), {
        spacing, flow: s.flow, size, scatter: s.jitter, ratio: roundness,
        spin: s.randomRotation ? 1 : Math.min(s.rotationJitter, 1),
        angles: s.followStroke && !s.azimuth ? [radians(s.angle)] : [0, 0.25, 0.5, 0.75].map((t) => t * Math.PI),
      }),
    });
    mapped.push(brush.grainImage ? 'grain (as texture)' : 'grain stand-in (as texture)');
    // The thumbnail renderer expects dark = paint.
    pattern = grayImage({ ...gray, data: gray.data.map((v) => 255 - v) });
  }

  params.requiredBrushFile = files[0] || '';
  params.requiredBrushFilesList = files.join(';');

  const dab = {
    mask: tip.mask, size, spacing, angle: s.angle,
    sizeCurve: (sizeSensors.find(([id]) => id === 'pressure') || [])[1] || null,
    opacity: s.opacity, flow: s.flow, followLine: s.followStroke && !s.azimuth, randomRotation,
    scatter: s.jitter, ratio: roundness, pattern, patternScale: grainScale,
  };
  return { name: brush.name, params, dab, warnings: [...new Set(warnings)], mapped };
}
