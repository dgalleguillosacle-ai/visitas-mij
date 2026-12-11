// Mini simulador de Google Apps Script + Sheets en memoria, para ejecutar Code.gs real bajo Node.
import vm from 'node:vm';
import fs from 'node:fs';
import crypto from 'node:crypto';

const isEmpty = v => v === '' || v === null || v === undefined;

class Range {
  constructor(sh, r, c, nr, nc) { Object.assign(this, { sh, r, c, nr, nc }); }
  getValues() { const o = []; for (let i = 0; i < this.nr; i++) { const row = []; for (let j = 0; j < this.nc; j++) { const v = (this.sh.rows[this.r - 1 + i] || [])[this.c - 1 + j]; row.push(v === undefined ? '' : v); } o.push(row); } return o; }
  getDisplayValues() { return this.getValues().map(r => r.map(v => v instanceof Date ? v.toISOString().slice(11, 16) : String(v))); }
  setValues(vals) {
    for (let i = 0; i < this.nr; i++) for (let j = 0; j < this.nc; j++) {
      let v = vals[i][j];
      if (typeof v === 'string' && v.startsWith("'")) v = v.slice(1); // Sheets: el apóstrofo inicial fuerza texto y no se guarda
      const R = this.r - 1 + i; while (this.sh.rows.length <= R) this.sh.rows.push([]);
      this.sh.rows[R][this.c - 1 + j] = v;
    }
    return this;
  }
  setValue(v) { return this.setValues(Array.from({ length: this.nr }, () => Array(this.nc).fill(v))); }
  setNumberFormat() { return this; }
  getValue() { return this.getValues()[0][0]; }
  setDataValidation(v) { this.sh.validations.push({ r: this.r, c: this.c, nr: this.nr, nc: this.nc, v }); return this; }
}
class Sheet {
  constructor(name) { this.name = name; this.rows = []; this.validations = []; }
  getMaxRows() { return Math.max(this.rows.length, 1000); }
  getLastRow() { let l = 0; this.rows.forEach((r, i) => { if (r.some(v => !isEmpty(v))) l = i + 1; }); return l; }
  getLastColumn() { let l = 0; this.rows.forEach(r => r.forEach((v, j) => { if (!isEmpty(v)) l = Math.max(l, j + 1); })); return l; }
  getRange(a, b, c, d) {
    if (typeof a === 'string') { const m = /^([A-Z]):([A-Z])$/.exec(a); return new Range(this, 1, m[1].charCodeAt(0) - 64, 1000, 1); }
    return new Range(this, a, b, c || 1, d || 1);
  }
  deleteRow(r) { this.rows.splice(r - 1, 1); }
  insertRowsAfter(r, n) { while (this.rows.length < r) this.rows.push([]); this.rows.splice(r, 0, ...Array.from({ length: n }, () => [])); }
}

export function loadBackend(codePath) {
  const sheets = {}; const cache = new Map(); const props = new Map(); const out = { lockCalls: 0 };
  const ss = {
    getSheetByName: n => sheets[n] || null,
    insertSheet: n => (sheets[n] = new Sheet(n)),
    getSpreadsheetTimeZone: () => 'America/Santiago'
  };
  const fmt = (d, tz, p) => {
    const f = new Intl.DateTimeFormat('en-CA', { timeZone: tz, year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
    const o = Object.fromEntries(f.formatToParts(d).map(x => [x.type, x.value]));
    return p.replace('yyyy', o.year).replace('MM', o.month).replace('dd', o.day).replace('HH', o.hour).replace('mm', o.minute);
  };
  const ctx = {
    console, Math, Date, JSON, Object, Array, String, Number, RegExp, Error, isNaN, isFinite, parseInt,
    Utilities: {
      DigestAlgorithm: { SHA_256: 'SHA_256' }, Charset: { UTF_8: 'UTF_8' },
      computeDigest: (alg, s) => [...crypto.createHash('sha256').update(String(s), 'utf8').digest()].map(b => b > 127 ? b - 256 : b), // bytes con signo, como Apps Script
      getUuid: () => crypto.randomUUID(), formatDate: fmt
    },
    SpreadsheetApp: { getActive: () => ss, getUi: () => ({}), newDataValidation: () => { const v = { build() { return { ...v }; }, requireValueInList(list, dd) { v.t = 'list'; v.list = list; return v; }, requireCheckbox() { v.t = 'checkbox'; return v; }, setAllowInvalid(x) { v.allowInvalid = x; return v; } }; return v; } },
    LockService: { getScriptLock: () => ({ waitLock() { out.lockCalls++; }, releaseLock() {} }) },
    CacheService: { getScriptCache: () => ({ get: k => cache.has(k) ? cache.get(k) : null, put: (k, v) => cache.set(k, v), remove: k => cache.delete(k) }) },
    PropertiesService: { getScriptProperties: () => ({ getProperties: () => Object.fromEntries(props), getProperty: k => props.has(k) ? props.get(k) : null, setProperty: (k, v) => { props.set(k, String(v)); }, deleteProperty: k => { props.delete(k); } }) },
    ContentService: { MimeType: { JSON: 'JSON' }, createTextOutput: s => ({ s, setMimeType() { return this; }, getContent() { return this.s; } }) }
  };
  vm.createContext(ctx);
  vm.runInContext(fs.readFileSync(codePath, 'utf8'), ctx, { filename: 'Code.gs' });
  const call = body => JSON.parse(vm.runInContext('doPost', ctx)({ postData: { contents: typeof body === 'string' ? body : JSON.stringify(body) } }).getContent());
  return { ctx, sheets, cache, props, call, ss, out, Sheet, run: code => vm.runInContext(code, ctx) };
}
