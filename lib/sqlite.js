// sql.js (SQLite compiled to WebAssembly), loaded once on first use: only the Clip Studio Paint
// routes need it (.sut files are SQLite databases). Uses initSqlJs if a page already loaded
// vendor/sql.js/1.8.0/sql-wasm.js, else adds that script itself.

const SQLJS = new URL('../vendor/sql.js/1.8.0/', import.meta.url).href;

let ready = null;

function script(src) {
  return new Promise((ok, no) => {
    const s = document.createElement('script');
    s.src = src;
    s.onload = ok;
    s.onerror = () => no(new Error(`Couldn't load ${src}`));
    document.head.append(s);
  });
}

export function loadSql() {
  ready ||= (async () => {
    if (!globalThis.initSqlJs) await script(`${SQLJS}sql-wasm.js`);
    return globalThis.initSqlJs({ locateFile: (f) => SQLJS + f });
  })();
  // A failed load can be retried (e.g. after going back online).
  ready.catch(() => { ready = null; });
  return ready;
}
