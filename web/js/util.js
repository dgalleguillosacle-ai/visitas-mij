// Funciones puras (sin DOM). Se usan en la app y se prueban con Node (tests/run.mjs).
(function (root, factory) {
  const m = factory();
  if (typeof module === 'object' && module.exports) module.exports = m; else root.MIJU = m;
})(typeof self !== 'undefined' ? self : this, function () {
  const MES = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];

  // Minúsculas y sin tildes: "Colegio Ñuñoa" -> "colegio nunoa"
  const norm = t => String(t == null ? '' : t).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase();

  // Escapa texto para meterlo en HTML (también dentro de atributos).
  const esc = t => String(t == null ? '' : t).replace(/[&<>"'`]/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' })[c]);

  // ¿El nombre contiene TODAS las palabras de la búsqueda, en cualquier orden, sin tildes?
  function matchWords(query, text) {
    const q = norm(query).split(/\s+/).filter(Boolean);
    if (!q.length) return false;
    const n = norm(text);
    return q.every(w => n.includes(w));
  }

  // Devuelve HTML escapado con <b> en las palabras encontradas.
  function highlight(text, query) {
    const q = norm(query).split(/\s+/).filter(Boolean);
    const v = String(text == null ? '' : text), n = norm(v);
    const marks = [];
    q.forEach(w => { let p = n.indexOf(w); while (p > -1) { marks.push([p, p + w.length]); p = n.indexOf(w, p + 1); } });
    marks.sort((a, b) => a[0] - b[0]);
    let h = '', last = 0;
    marks.forEach(([a, b]) => { if (a < last) a = last; if (b <= a) return; h += esc(v.slice(last, a)) + '<b>' + esc(v.slice(a, b)) + '</b>'; last = b; });
    return h + esc(v.slice(last));
  }

  // Lista de claves 'YYYY-MM' para el eje X. Con año: ene–dic completos (incluye meses vacíos).
  // Sin año ("Todos"): desde el primer mes con datos hasta el último, sin saltarse ninguno.
  function buildMonthKeys(fechas, year) {
    let a, b;
    if (year) { a = year + '-01'; b = year + '-12'; }
    else {
      if (!fechas.length) return [];
      const ks = fechas.map(f => f.slice(0, 7)).sort();
      a = ks[0]; b = ks[ks.length - 1];
    }
    const out = [];
    let [Y, M] = a.split('-').map(Number);
    for (let guard = 0; guard < 2400; guard++) {
      const k = Y + '-' + String(M).padStart(2, '0');
      out.push(k);
      if (k >= b) break;
      M++; if (M > 12) { M = 1; Y++; }
    }
    return out;
  }

  // Etiquetas del eje: "ene" con año filtrado, "ene 25" con "Todos".
  const monthLabels = (keys, year) => keys.map(k => MES[+k.slice(5) - 1] + (year ? '' : ' ' + k.slice(2, 4)));

  const pad2 = n => String(n).padStart(2, '0');
  // "Hoy" y "ahora" con la hora local del dispositivo (nunca toISOString, que usa UTC).
  const todayLocal = (d = new Date()) => d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate());
  const nowLocalHM = (d = new Date()) => pad2(d.getHours()) + ':' + pad2(d.getMinutes());

  function isDate(s) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
    const [y, m, d] = s.split('-').map(Number);
    const t = new Date(Date.UTC(y, m - 1, d));
    return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
  }
  const isTime = s => /^([01]\d|2[0-3]):[0-5]\d$/.test(s || '');
  const isEmail = s => /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '') && s.length <= 200;
  const isPin = s => /^\d{4}$/.test(s || '');
  const fmt = n => Number(n).toLocaleString('es-CL');
  const fechaCL = f => String(f).split('-').reverse().join('-');

  return { MES, norm, esc, matchWords, highlight, buildMonthKeys, monthLabels, todayLocal, nowLocalHM, isDate, isTime, isEmail, isPin, fmt, fechaCL };
});
