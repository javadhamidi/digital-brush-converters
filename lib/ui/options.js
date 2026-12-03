// The options card under the drop zone: a labelled field per option. renderOptions() draws a
// route's fields from lib/ui/copy.js; thumbStyleControl() adds the to-Krita thumbnail colours.

import { escapeHtml } from '../format.js';

const THUMB_STYLE_KEY = 'brush-converters:krita-thumbs';

function field(label, control, id) {
  const f = document.createElement('div');
  f.className = 'field';
  f.innerHTML = `<label class="lb" for="${id}">${escapeHtml(label)}</label>${control}`;
  return f;
}

/**
 * Fill the options card for a route. spec: null (no options: the card hides) or
 * {title, name, placeholder, author?, tip?}. Field ids: optName, optAuthor, optTip.
 */
export function renderOptions(spec, card = document.getElementById('optsCard')) {
  const grid = card.querySelector('.opts');
  grid.replaceChildren();
  card.hidden = !spec;
  if (!spec) return null;
  card.querySelector('h2').textContent = spec.title;
  grid.append(field(spec.name, `<input class="ctl" id="optName" placeholder="${escapeHtml(spec.placeholder)}" autocomplete="off">`, 'optName'));
  if (spec.author) grid.append(field('Author', '<input class="ctl" id="optAuthor" placeholder="optional" autocomplete="off">', 'optAuthor'));
  if (spec.tip) {
    grid.append(field('Max tip size', '<select class="ctl" id="optTip" title="Larger keeps more detail in big brushes; smaller makes the bundle lighter">'
      + '<option value="512">512 px</option><option value="1024" selected>1024 px</option><option value="2048">2048 px</option></select>', 'optTip'));
  }
  return grid;
}

/**
 * "Thumbnails" option for the to-Krita routes: dark (the default), Krita grey, light or custom colours
 * for the sample strokes in each .kpp and the bundle preview. Appends its fields to the options grid,
 * remembers the choice in this browser, and calls onChange(style) when it changes.
 * presets: THUMB_STYLES ({dark, krita, light: {background, ink}}). Returns () => {background, ink}.
 */
export function thumbStyleControl(grid, presets, onChange) {
  let saved = {};
  try { saved = JSON.parse(localStorage.getItem(THUMB_STYLE_KEY)) || {}; } catch { /* private mode etc. */ }
  const hex = /^#[0-9a-f]{6}$/i;
  const look = field('Thumbnails', '<select class="ctl" id="optThumb" title="Colours of the sample stroke Krita shows for each preset">'
    + '<option value="dark">Light brush on dark</option><option value="krita">Dark brush on Krita grey</option>'
    + '<option value="light">Dark brush on light</option>'
    + '<option value="custom">Custom colours</option></select>', 'optThumb');
  const bgField = field('Background', '<input class="ctl" type="color" id="optBg">', 'optBg');
  const inkField = field('Brush', '<input class="ctl" type="color" id="optInk">', 'optInk');
  const select = look.querySelector('select');
  const bg = bgField.querySelector('input'), ink = inkField.querySelector('input');
  select.value = (presets[saved.look] || saved.look === 'custom') ? saved.look : 'dark';
  const start = select.value === 'custom' ? saved : presets[select.value];
  bg.value = hex.test(start.background) ? start.background : presets.dark.background;
  ink.value = hex.test(start.ink) ? start.ink : presets.dark.ink;
  const showColors = () => { bgField.hidden = inkField.hidden = select.value !== 'custom'; };
  showColors();
  grid.append(look, bgField, inkField);

  const style = () => (select.value === 'custom' ? { background: bg.value, ink: ink.value } : presets[select.value]);
  const changed = () => {
    try { localStorage.setItem(THUMB_STYLE_KEY, JSON.stringify({ look: select.value, ...style() })); } catch { /* not saved */ }
    onChange(style());
  };
  let last = select.value;
  select.addEventListener('change', () => {
    // Custom starts from the scheme that was showing, so it's a tweak rather than a blank slate.
    if (select.value === 'custom' && presets[last]) { bg.value = presets[last].background; ink.value = presets[last].ink; }
    last = select.value;
    showColors();
    changed();
  });
  // 'change' fires when the picker closes, not on every drag step: re-rendering is per brush.
  for (const input of [bg, ink]) input.addEventListener('change', changed);
  return style;
}
