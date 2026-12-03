// Plain text helpers shared by the converters and the pages: file names, sizes, counts. DOM-free.

/** A name made safe for a file name: "Soft / Round*" -> "Soft___Round". Never empty. */
export function slug(name) {
  const s = name.replace(/[^\p{L}\p{N}_.\- ]+/gu, '_').replace(/^[ ._]+|[ ._]+$/g, '');
  return s.replace(/\s+/g, '_') || 'brush';
}

/** Name a set of output files uniquely (case-insensitively), e.g. "Pencil.kpp", "Pencil_2.kpp". */
export function uniqueNamer() {
  const used = new Set();
  return (stem, ext) => {
    let name = `${stem}${ext}`;
    for (let n = 2; used.has(name.toLowerCase()); n++) name = `${stem}_${n}${ext}`;
    used.add(name.toLowerCase());
    return name;
  };
}

export function formatSize(bytes) {
  return bytes > 1048576 ? `${(bytes / 1048576).toFixed(1)} MB` : `${(bytes / 1024).toFixed(1)} KB`;
}

/** "1 brush", "3 brushes", "2 files". */
export function plural(n, word) {
  return `${n} ${n === 1 ? word : `${word}${/(s|sh|ch|x)$/.test(word) ? 'es' : 's'}`}`;
}

export function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}
