// The converters in lib/convert/ turn dropped files into a download without touching the page.
// They don't use the DOM or read page globals: everything they need comes in through `env`, and
// everything they want shown goes out through `env.report`. lib/ui/page.js runs them on the
// converter pages, and a test harness can run them the same way with its own report.
// (They do use lib/image.js, which draws on canvases; OffscreenCanvas is enough.)
//
// A route, the default export of lib/convert/<from>-to-<to>.js:
//
//   from, to    app ids, as in lib/nav.js ('csp', 'procreate', 'krita', 'photoshop')
//   accept      file extensions the route reads, e.g. ['.brush', '.brushset', '.zip']
//   stages      how many numbered steps it reports on (the page has a block for each)
//   convert(files, options, env) -> converted
//               files: [{name, data: Uint8Array}]. The slow part: read, decode, map settings.
//   render?(converted, options, env) -> ready
//               Optional. Work that depends on options.style (the Krita thumbnails), redone on
//               its own when that changes. Without it, ready = converted.
//   pack(ready, choices, options, env) -> output
//               The download. Cheap, so it's redone whenever a brush is ticked, unticked or
//               renamed, or the set's name changes.
//   thumbStyles?  colour schemes for options.style, when the route has a render step
//
// converted / ready carry, besides the route's own data:
//   name      the default name for the set (options.name overrides it)
//   failed    how many inputs couldn't be read or converted
//   items?    one per brush, for the "Your brushes" cards: {name, filename, thumbnail, mapped, warnings}
//
// choices: null (keep everything), or one per item: {include: boolean, rename: string | null}
// output:  {blob, filename, count, warned, failed, files?}. files, if present, is the file name each
//          item got (aligned with items), for the cards to show.
//
// options: {name, author, maxTip, style}, each optional.
// env:     {report, signal, JSZip, loadSql}. signal is an AbortSignal: a converter stops between
//          brushes when it fires (a newer request superseded this one).
//
// report, what a converter says while it works. Steps are numbered from 1.
//   stage(n, state)            'run' (starts step n afresh: clears what it showed before), 'ok', 'wait'
//   progress(n, done, total)
//   log(n, text, level)        level: 'ok' | 'accent' | 'warn' | 'error' | 'dim' | 'code' | ''
//   preview(n, {role, label, kind, image})
//                              an image worth showing. kind: 'mask' (0..255 = paint coverage),
//                              'gray' (opaque grey) or 'rgba'. image may be a function, called
//                              only if the image is actually shown.
//   table(n, rows)             settings table: [[from, value, to, fidelity]], fidelity
//                              'dir' (direct) | 'apx' (approximate) | 'non' (none) | 'image'

/** A report that shows nothing. */
export const silentReport = { stage() {}, progress() {}, log() {}, preview() {}, table() {} };

/** File name without its folders and the extensions matched by `ext`. */
export const stemOf = (name, ext) => name.split('/').pop().replace(ext, '');

/** The set's default name: the file's own name when there's one file, else `fallback`. */
export const defaultName = (files, ext, fallback) => (files.length === 1 && stemOf(files[0].name, ext)) || fallback;

const KEEP = { include: true, rename: null };

/** Item i's choice: whether it goes in the download and what it was renamed to. */
export const choiceAt = (choices, i) => (choices && choices[i]) || KEEP;

/** How many of the chosen items have warnings. */
export const warnedCount = (items, choices) => (items || [])
  .filter((it, i) => choiceAt(choices, i).include && it.warnings && it.warnings.length).length;
