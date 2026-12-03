// The painting apps and the converters between them. A route's id is "<from>-to-<to>", which is
// also its module's name in lib/convert/ and the page's URL hash (#procreate-to-krita).

export const APPS = {
  csp: { name: 'Clip Studio Paint', short: 'CSP' },
  procreate: { name: 'Procreate', short: 'Procreate' },
  krita: { name: 'Krita', short: 'Krita' },
  photoshop: { name: 'Photoshop', short: 'Photoshop' },
};

export const ROUTES = [
  { from: 'csp', to: 'krita' },
  { from: 'csp', to: 'procreate' },
  { from: 'procreate', to: 'krita' },
  { from: 'procreate', to: 'csp' },
  { from: 'krita', to: 'procreate' },
  { from: 'krita', to: 'csp' },
  { from: 'photoshop', to: 'krita' },
];

/** The apps converters read from, and the ones they write for, in the picker's order. */
export const SOURCES = ['csp', 'procreate', 'krita', 'photoshop'];
export const TARGETS = ['csp', 'procreate', 'krita'];

export const DEFAULT_ROUTE = { from: 'procreate', to: 'krita' };

export const routeId = (r) => `${r.from}-to-${r.to}`;

/** The route from `from` to `to`, or undefined when there's no such converter. */
export const findRoute = (from, to) => ROUTES.find((r) => r.from === from && r.to === to);

/** Targets by how well their converters are proven: Krita is tested, Clip Studio is experimental. */
const BEST_TARGETS = ['krita', 'procreate', 'csp'];

/** A route from `from`: to `to` if there is one, else to its best-proven target. */
export function routeFrom(from, to) {
  return findRoute(from, to) || BEST_TARGETS.map((t) => findRoute(from, t)).find(Boolean);
}

/** "#csp-to-krita" (or "csp-to-krita") -> its route, or undefined. */
export function parseRoute(text) {
  const m = /^#?([a-z]+)-to-([a-z]+)$/.exec(String(text || '').trim());
  return m ? findRoute(m[1], m[2]) : undefined;
}
