// Runs one route from lib/convert/ in the app: draws its steps (Process) and options, converts the
// files it's given, and fills the result bar and the brush list (Output). lib/ui/app.js mounts a
// controller per route and destroys it when the person picks another route.

import { formatSize, plural } from '../format.js';
import { loadSql } from '../sqlite.js';
import { brushChoices, onBrushesChange, resetBrushes, setBrushFiles, showBrushes } from './brushes.js';
import { markDropFailed, readFiles } from './drop.js';
import { renderOptions, thumbStyleControl } from './options.js';
import { clearResult, download, focusDownload, setDownloadsBusy, setResult } from './result.js';
import { renderSteps, stageLog } from './stages.js';

const $ = (id) => document.getElementById(id);

/** How to import the download, and how to describe what didn't carry over, per target app. */
const TARGETS = {
  krita: {
    lost: "settings Krita can't reproduce",
    howTo: () => 'In Krita: Settings → Manage Resources → Import Resources. The presets are tagged with the bundle name.',
  },
  procreate: {
    lost: "settings Procreate can't reproduce",
    howTo: () => 'Open it on your iPad (AirDrop or the Files app) to import it into Procreate.',
  },
  csp: {
    lost: "settings that couldn't be carried over",
    howTo: (out) => `Import in CSP: File → Import Sub Tool${out.count > 1 ? ', one .sut at a time (unzip first)' : ''}.`
      + ' Experimental: the tip is stored as an image, and CSP may not accept the file.',
  },
};

const LEVEL = { pack: 1, render: 2, convert: 3 };

/**
 * One job at a time. A request made while a job runs waits, merged with any other waiting request:
 * the bigger job wins, as it ends by doing the smaller ones (convert -> render -> pack). A request
 * at least as big as the running job also cancels it (its signal fires), e.g. new files dropped
 * mid-conversion. onError(err, kind) gets failures of jobs that weren't cancelled.
 * request.cancel() drops the waiting job and cancels the running one; cancel(true) also stops
 * the scheduler for good.
 */
function scheduler(steps, onError) {
  let running = null, waiting = null, stopped = false;
  const drain = async () => {
    while (waiting && !stopped) {
      const job = waiting;
      waiting = null;
      running = { ...job, ctrl: new AbortController() };
      setDownloadsBusy(true);
      try {
        await steps[job.kind](running.ctrl.signal, ...job.args);
      } catch (e) {
        if (!running.ctrl.signal.aborted) onError(e, job.kind);
      }
    }
    running = null;
    if (!stopped) setDownloadsBusy(false);
  };
  const request = (kind, ...args) => {
    if (stopped) return;
    if (!waiting || LEVEL[kind] >= LEVEL[waiting.kind]) waiting = { kind, args };
    if (running) {
      if (LEVEL[kind] >= LEVEL[running.kind]) running.ctrl.abort();
    } else drain();
  };
  request.cancel = (stop = false) => {
    waiting = null;
    running?.ctrl.abort();
    if (stop) stopped = true;
  };
  return request;
}

/** A report that goes quiet once `signal` fires, so a cancelled job can't write over a newer one. */
function guarded(report, signal) {
  const out = {};
  for (const [k, fn] of Object.entries(report)) out[k] = (...args) => { if (!signal.aborted) fn(...args); };
  return out;
}

/**
 * route: a lib/convert module. copy: its entry in lib/ui/copy.js (steps, options, hint).
 * on: optional callbacks for the app:
 *   result(out, first)  a download is ready (first: the first one for these files)
 *   error(step)         a conversion failed; step is the failed step's element, or null
 *   clear()             the person pressed Clear
 * Returns {convert(files), clear(), destroy()}.
 */
export function mountConverter(route, copy, on = {}) {
  renderSteps(copy.steps);
  const grid = renderOptions(copy.options);
  const stages = stageLog(route.stages);
  const target = TARGETS[route.to];
  let files = null, converted = null, ready = null, style = null, announced = false;

  const options = () => ({
    name: $('optName')?.value.trim() || '',
    author: $('optAuthor')?.value.trim() || '',
    maxTip: Number($('optTip')?.value) || undefined,
    style: style ? style() : undefined,
  });
  const env = (signal) => ({ report: guarded(stages.report, signal), signal, JSZip: window.JSZip, loadSql });

  const showOutput = (out) => {
    const ext = out.filename.slice(out.filename.lastIndexOf('.'));
    const where = ready && ready.items ? 'see Output' : 'see Process';
    setResult({
      state: 'ok',
      title: `${plural(out.count, 'brush')} → ${out.filename} (${formatSize(out.blob.size)})`,
      detail: target.howTo(out)
        + (out.warned ? ` ${out.warned} ${out.warned === 1 ? 'brush has' : 'brushes have'} ${target.lost}: ${where}.` : '')
        + (out.failed ? ` ${plural(out.failed, 'item')} failed or ${out.failed === 1 ? 'was' : 'were'} skipped: see Process.` : ''),
      actions: [
        { label: 'Clear', onClick: () => clear() },
        { label: `Download ${ext}`, primary: true, onClick: () => download(out.blob, out.filename) },
      ],
    });
    const first = !announced;
    announced = true;
    on.result?.(out, first);
    if (first) focusDownload();
  };

  const steps = {
    async convert(signal, list) {
      files = list;
      converted = ready = null;
      announced = false;
      resetBrushes();
      stages.reset();
      markDropFailed(false);
      setResult({ state: 'run', title: `Converting ${plural(list.length, 'file')}…` });
      const result = await route.convert(await readFiles(list), options(), env(signal));
      signal.throwIfAborted();
      converted = result;
      await steps.render(signal);
    },
    async render(signal) {
      if (!converted) return;
      const result = route.render ? await route.render(converted, options(), env(signal)) : converted;
      signal.throwIfAborted();
      ready = result;
      if (ready.items) showBrushes(ready.items);
      await steps.pack(signal);
    },
    async pack(signal) {
      if (!ready) return;
      const choices = ready.items ? brushChoices(ready.items.length) : null;
      if (choices && !choices.some((c) => c.include)) {
        stages.report.stage(route.stages, 'wait');
        setResult({ state: 'err', title: 'No brushes selected', detail: 'Tick at least one brush under Output to get a download.' });
        return;
      }
      const out = await route.pack(ready, choices, options(), env(signal));
      signal.throwIfAborted();
      if (out.files) setBrushFiles(out.files);
      showOutput(out);
    },
  };

  const request = scheduler(steps, (err, kind) => {
    console.error(err);
    const msg = err && err.message ? err.message : String(err);
    if (kind === 'convert') converted = ready = null;
    const step = stages.fail(msg);
    markDropFailed(true);
    setResult({
      state: 'err',
      title: `Couldn't convert: ${msg}`,
      detail: (kind === 'convert' && copy.hint) || 'The step that failed is marked under Process.',
      actions: [{ label: 'Clear', onClick: () => clear() }],
    });
    on.error?.(step);
  });

  if (route.thumbStyles && grid) style = thumbStyleControl(grid, route.thumbStyles, () => request('render'));
  // Ticking, unticking or renaming brushes, or a new set name or author, only changes the download.
  const off = onBrushesChange(() => request('pack'));
  for (const id of ['optName', 'optAuthor']) $(id)?.addEventListener('change', () => request('pack'));
  // A new tip size means converting again.
  $('optTip')?.addEventListener('change', () => { if (files) request('convert', files); });

  /** Forget these files and everything made from them. */
  const reset = () => {
    request.cancel();
    files = converted = ready = null;
    announced = false;
    resetBrushes();
    stages.clear();
    clearResult();
    markDropFailed(false);
  };
  const clear = () => { reset(); on.clear?.(); };

  return {
    convert: (list) => request('convert', list),
    clear,
    destroy() {
      reset();
      request.cancel(true);
      off();
    },
  };
}
