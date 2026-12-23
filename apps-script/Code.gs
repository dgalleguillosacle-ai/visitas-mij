/**
 * Visitas MIJ - Backend (Google Apps Script vinculado a la planilla del Museo)
 *
 * Se publica como aplicación web (Ejecutar como: yo / Acceso: cualquier persona).
 * El frontend envía JSON con Content-Type text/plain (evita el preflight CORS).
 * Respuesta: {ok:true, data:...} o {ok:false, error:'...', code:'AUTH|LOCK|PERM|...'}.
 *
 * Seguridad: PIN guardado como salt:hash (SHA-256 x1000), sesión por token en
 * CacheService (6 h), bloqueo tras 5 intentos fallidos (15 min), rol y estado del usuario
 * se releen de la hoja USUARIOS en CADA petición.
 */

// ---------------------------------------------------------------- Constantes
var HOJA_REGISTRO = 'REGISTRO';
var HOJA_LISTAS = 'LISTAS';
var HOJA_USUARIOS = 'USUARIOS';

// Campos de REGISTRO: clave interna -> encabezado (normalizado: mayúsculas, sin tildes).
// Las columnas se ubican POR NOMBRE de encabezado, nunca por posición fija.
var CAMPOS = {
  f: 'FECHA', h: 'HORARIO', t: 'TIPO DE VISITA', i: 'NOMBRE INSTITUCION',
  a: 'ALUM', p: 'PROFE', g: 'GENERAL', l: 'LUGAR', r: 'RECORRIDO', e: 'ESTADO',
  g1: 'GUIA1', g2: 'GUIA2', g3: 'GUIA3', g4: 'GUIA4',
  tg: 'TIPO DE GRUPO', cs: 'COMO SUPO DEL MUSEO',
  id: 'ID', por: 'CREADO POR', en: 'CREADO EL'
};
var CAMPOS_BASE = ['f', 'h', 't', 'i', 'a', 'p', 'g', 'l', 'r', 'e', 'g1', 'g2', 'g3', 'g4', 'tg', 'cs'];
var CAMPOS_EXTRA = ['id', 'por', 'en']; // se crean al final si faltan (Q, R, S)
var GUIAS_COLS = ['g1', 'g2', 'g3', 'g4'];

// Hoja LISTAS: encabezado en fila 3, valores desde fila 4 hasta la fila 100.
var LISTAS_FILA_INI = 4;
var LISTAS_FILA_FIN = 100;
var LISTAS_MAX = LISTAS_FILA_FIN - LISTAS_FILA_INI + 1; // 97
var LISTAS_COL = { tipo: 2, rec: 4, est: 6, guia: 8, lugar: 10, grupo: 12, supo: 14 }; // B D F H J L N
var LISTAS_TITULO = { tipo: 'TIPO DE VISITA', rec: 'RECORRIDO', est: 'ESTADO', guia: 'GUIA', lugar: 'LUGAR', grupo: 'TIPO DE GRUPO', supo: 'COMO SUPO DEL MUSEO' };
// Qué campo(s) de REGISTRO usa cada lista
var LISTA_CAMPO = { tipo: ['t'], rec: ['r'], est: ['e'], lugar: ['l'], grupo: ['tg'], supo: ['cs'], guia: GUIAS_COLS };
var LISTAS_OBLIGATORIAS = ['tipo', 'rec', 'est', 'lugar'];

var MAX_STR = 200;
var MAX_NUM = 100000;
var PIN_ITER = 1000;
var MAX_FALLOS = 5;
var BLOQUEO_SEG = 15 * 60;
var SESION_SEG = 6 * 60 * 60;
var MAX_BODY = 200000;
var SOL_MAX_CORREO_HORA = 3;   // solicitudes de acceso por correo por hora
var SOL_MAX_GLOBAL_HORA = 20;  // solicitudes de acceso en total por hora
var SOL_VENTANA_SEG = 60 * 60;
var DEV_DIAS = 90;        // vigencia de un dispositivo recordado (renovación deslizante)
var DEV_MAX = 10;         // dispositivos recordados por correo
var DEV_PREFIJO = 'dev_';
var MSG_SOLICITUD = 'Si el correo no estaba registrado, tu solicitud quedó enviada. Andrea te avisará cuando esté aprobada.';

// ---------------------------------------------------------------- Errores y utilidades puras
function appError_(msg, code) {
  var e = new Error(msg);
  e.isApp = true;
  e.code = code || '';
  return e;
}

/** Texto sin caracteres de control, recortado y con longitud máxima. NO protege fórmulas (ver guardFormula_). */
function cleanStr_(v, max) {
  if (v === null || v === undefined) return '';
  var s = String(v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim();
  return s.slice(0, max || MAX_STR).trim();
}

/** Evita inyección de fórmulas: si empieza con = + - @ se antepone apóstrofo (Sheets lo guarda como texto). */
function guardFormula_(s) {
  s = String(s);
  return /^[=+\-@]/.test(s) ? "'" + s : s;
}

/** Texto seguro para escribir en una celda. */
function cellStr_(v, max) { return guardFormula_(cleanStr_(v, max)); }

/** Minúsculas, sin tildes, espacios simples (para comparar). */
function normStr_(s) {
  return String(s === null || s === undefined ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
}
function normHeader_(s) { return normStr_(s).toUpperCase(); }

function isDate_(s) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s || '')) return false;
  var p = s.split('-'), y = +p[0], m = +p[1], d = +p[2];
  if (y < 2000 || y > 2100) return false;
  var t = new Date(Date.UTC(y, m - 1, d));
  return t.getUTCFullYear() === y && t.getUTCMonth() === m - 1 && t.getUTCDate() === d;
}
function isTime_(s) { return /^([01]\d|2[0-3]):[0-5]\d$/.test(s || ''); }
function isEmail_(s) { return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(s || '') && s.length <= MAX_STR; }
function isPin_(s) { return typeof s === 'string' && /^\d{4}$/.test(s); }

function toInt_(v) {
  if (typeof v === 'string' && !/^\d+$/.test(v.trim())) return NaN;
  var n = Number(v);
  return (isFinite(n) && Math.floor(n) === n && n >= 0 && n <= MAX_NUM) ? n : NaN;
}

function toBool_(v) {
  if (v === true || v === false) return v;
  return /^(true|verdadero|si|sí|1|activo)$/i.test(String(v).trim());
}

// ---------------------------------------------------------------- PIN: hash con sal
function toHex_(bytes) {
  var out = '';
  for (var i = 0; i < bytes.length; i++) {
    var b = bytes[i]; if (b < 0) b += 256;
    out += ('0' + b.toString(16)).slice(-2);
  }
  return out;
}
function sha256Hex_(s) {
  return toHex_(Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, s, Utilities.Charset.UTF_8));
}
/** Hex aleatorio de n bytes (UUID v4 de Apps Script + mezcla extra, pasado por SHA-256). */
function randomHex_(nBytes) {
  var h = '';
  while (h.length < nBytes * 2) h += sha256Hex_(Utilities.getUuid() + Utilities.getUuid() + Math.random() + new Date().getTime());
  return h.slice(0, nBytes * 2);
}
/** SHA-256 iterado PIN_ITER veces sobre salt+pin. */
function hashPin_(pin, salt) {
  var base = salt + pin, h = sha256Hex_(base);
  for (var i = 1; i < PIN_ITER; i++) h = sha256Hex_(h + base);
  return h;
}
/** Devuelve "salt:hash" (salt = 16 bytes aleatorios en hex). */
function makePinHash_(pin) {
  var salt = randomHex_(16);
  return salt + ':' + hashPin_(pin, salt);
}
/** Comparación en tiempo constante (no se detiene en la primera diferencia). */
function safeEqual_(a, b) {
  a = String(a); b = String(b);
  var diff = a.length ^ b.length, n = Math.max(a.length, b.length);
  for (var i = 0; i < n; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}
function verifyPin_(pin, stored) {
  var parts = String(stored || '').split(':');
  var okFormat = parts.length === 2 && /^[0-9a-f]{32}$/.test(parts[0]) && /^[0-9a-f]{64}$/.test(parts[1]);
  var salt = okFormat ? parts[0] : '00000000000000000000000000000000';
  var expected = okFormat ? parts[1] : '0000000000000000000000000000000000000000000000000000000000000000';
  var calc = hashPin_(isPin_(pin) ? pin : '0000', salt); // siempre calcula, para no filtrar tiempos
  return safeEqual_(calc, expected) && okFormat && isPin_(pin);
}

// ---------------------------------------------------------------- Menú de la planilla
function onOpen() {
  SpreadsheetApp.getUi().createMenu('App Visitas')
    .addItem('Instalar / reparar columnas', 'instalarColumnas')
    .addItem('Crear o restablecer ADMIN', 'crearAdmin')
    .addToUi();
}

/** Crea las hojas/columnas que falten y asigna ID a las filas que no lo tengan. */
function instalarColumnas() {
  var ui = SpreadsheetApp.getUi();
  var res;
  try { res = instalarColumnas_(); } catch (err) {
    if (err && err.isApp) { ui.alert('Instalar / reparar columnas', err.message, ui.ButtonSet.OK); return; }
    throw err;
  }
  ui.alert('Instalar / reparar columnas', res + '\n\nListo.', ui.ButtonSet.OK);
}

function instalarColumnas_() {
  return withLock_(function () {
    var ss = SpreadsheetApp.getActive();
    var sh = ss.getSheetByName(HOJA_REGISTRO);
    if (!sh) throw appError_('No existe la hoja REGISTRO.');
    var avisos = [];
    var hm = regMap_(sh);
    var faltan = CAMPOS_BASE.filter(function (k) { return !hm[k]; });
    if (faltan.length) throw appError_('Faltan columnas en REGISTRO: ' + faltan.map(function (k) { return CAMPOS[k]; }).join(', ') + '. No se modificó nada.');
    var creadas = ensureExtraCols_(sh, hm);
    if (creadas.length) avisos.push('Columnas creadas: ' + creadas.join(', '));
    var n = backfillIds_(sh, hm);
    avisos.push('Filas a las que se asignó ID: ' + n);
    if (!ss.getSheetByName(HOJA_LISTAS)) {
      var l = ss.insertSheet(HOJA_LISTAS);
      Object.keys(LISTAS_COL).forEach(function (k) { l.getRange(3, LISTAS_COL[k]).setValue(LISTAS_TITULO[k]); });
      avisos.push('Hoja LISTAS creada (vacía)');
    }
    var u = ss.getSheetByName(HOJA_USUARIOS);
    if (!u) {
      u = ss.insertSheet(HOJA_USUARIOS);
      u.getRange(1, 1, 1, 6).setValues([['CORREO', 'NOMBRE', 'PIN_HASH', 'ROL', 'ACTIVO', 'SOLICITADO EL']]);
      avisos.push('Hoja USUARIOS creada');
    }
    u.getRange('C:C').setNumberFormat('@');
    if (normHeader_(u.getRange(1, 6).getValue()) !== 'SOLICITADO EL') { u.getRange(1, 6).setValue('SOLICITADO EL'); avisos.push('Columna SOLICITADO EL creada en USUARIOS'); }
    var filas = Math.max(u.getMaxRows() - 1, 1);
    u.getRange(2, 4, filas, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireValueInList(['ADMIN', 'USUARIO'], true).setAllowInvalid(false).build());
    u.getRange(2, 5, filas, 1).setDataValidation(SpreadsheetApp.newDataValidation().requireCheckbox().build());
    avisos.push('Validaciones de ROL y ACTIVO aplicadas en USUARIOS');
    return avisos.join('\n');
  });
}

/** Pide correo, nombre y PIN de 4 dígitos y deja a esa persona como ADMIN activo. */
function crearAdmin() {
  var ui = SpreadsheetApp.getUi();
  function ask(msg) {
    var r = ui.prompt('Crear o restablecer ADMIN', msg, ui.ButtonSet.OK_CANCEL);
    return r.getSelectedButton() === ui.Button.OK ? r.getResponseText().trim() : null;
  }
  var correo = ask('Correo del administrador:'); if (correo === null) return;
  correo = correo.toLowerCase();
  if (!isEmail_(correo)) { ui.alert('El correo no es válido.'); return; }
  var nombre = ask('Nombre:'); if (nombre === null) return;
  nombre = cleanStr_(nombre);
  if (!nombre) { ui.alert('Falta el nombre.'); return; }
  var pin = ask('PIN de 4 dígitos (solo números):'); if (pin === null) return;
  if (!isPin_(pin)) { ui.alert('El PIN debe tener exactamente 4 números.'); return; }
  try { withLock_(function () { upsertAdmin_(correo, nombre, pin); }); }
  catch (err) { if (err && err.isApp) { ui.alert(err.message); return; } throw err; }
  ui.alert('Listo. ' + correo + ' puede ingresar como ADMIN.');
}

function upsertAdmin_(correo, nombre, pin) {
  var sh = usersSheet_();
  var us = readUsers_(sh), ex = null;
  us.forEach(function (u) { if (u.c === correo) ex = u; });
  var hash = makePinHash_(pin);
  if (ex) {
    sh.getRange(ex.row, 1, 1, 2).setValues([[cellStr_(correo), cellStr_(nombre)]]);
    sh.getRange(ex.row, 3).setNumberFormat('@').setValue(hash);
    sh.getRange(ex.row, 4, 1, 2).setValues([['ADMIN', true]]);
  } else {
    var row = nextUserRow_(sh);
    sh.getRange(row, 3).setNumberFormat('@');
    sh.getRange(row, 1, 1, 5).setValues([[cellStr_(correo), cellStr_(nombre), hash, 'ADMIN', true]]);
  }
  clearFails_(correo);    // restablecer el ADMIN también quita un bloqueo por intentos fallidos
  revokeDevices_(correo); // restablecer el ADMIN cierra los dispositivos recordados de ese correo
}

// ---------------------------------------------------------------- Hojas y columnas
function ss_() { return SpreadsheetApp.getActive(); }
function tz_() { return ss_().getSpreadsheetTimeZone(); }
function sheet_(name) {
  var sh = ss_().getSheetByName(name);
  if (!sh) throw appError_('Falta la hoja ' + name + '. Ejecuta el menú App Visitas > Instalar / reparar columnas.');
  return sh;
}
/** Primera fila libre según la columna CORREO (la casilla de ACTIVO llena la columna E con FALSE, así que getLastRow no sirve). */
function nextUserRow_(sh) {
  var n = Math.max(sh.getLastRow() - 1, 0), last = 1;
  if (n) { var a = sh.getRange(2, 1, n, 1).getValues(); for (var i = a.length - 1; i >= 0; i--) if (String(a[i][0]).trim()) { last = i + 2; break; } }
  if (last + 1 > sh.getMaxRows()) sh.insertRowsAfter(sh.getMaxRows(), 1);
  return last + 1;
}
function usersSheet_() { return sheet_(HOJA_USUARIOS); }

/** Mapa clave -> número de columna (1..n), buscando por nombre de encabezado en la fila 1. */
function regMap_(sh) {
  var lastCol = Math.max(sh.getLastColumn(), 1);
  var heads = sh.getRange(1, 1, 1, lastCol).getValues()[0];
  var byName = {};
  heads.forEach(function (h, i) { var n = normHeader_(h); if (n && !byName[n]) byName[n] = i + 1; });
  var map = {};
  Object.keys(CAMPOS).forEach(function (k) { if (byName[normHeader_(CAMPOS[k])]) map[k] = byName[normHeader_(CAMPOS[k])]; });
  map._lastCol = lastCol;
  return map;
}
function requireCols_(hm, keys) {
  var faltan = keys.filter(function (k) { return !hm[k]; });
  if (faltan.length) throw appError_('Faltan columnas en la hoja REGISTRO: ' + faltan.map(function (k) { return CAMPOS[k]; }).join(', ') + '.');
}
/** Agrega ID / CREADO POR / CREADO EL al final si faltan. Devuelve los nombres creados. */
function ensureExtraCols_(sh, hm) {
  var creadas = [];
  CAMPOS_EXTRA.forEach(function (k) {
    if (!hm[k]) {
      var col = Math.max(hm._lastCol, sh.getLastColumn()) + 1;
      sh.getRange(1, col).setValue(CAMPOS[k]);
      hm[k] = col; hm._lastCol = col; creadas.push(CAMPOS[k]);
    }
  });
  return creadas;
}

/** Última fila con datos reales en las columnas propias (ignora fórmulas o formatos lejanos). */
function lastDataRow_(sh, hm) {
  var last = sh.getLastRow(), best = 1;
  if (last < 2) return 1;
  ['f', 'i', 'id', 't'].forEach(function (k) {
    if (!hm[k]) return;
    var vals = sh.getRange(2, hm[k], last - 1, 1).getValues();
    for (var i = vals.length - 1; i >= 0; i--) { if (String(vals[i][0]).trim() !== '') { best = Math.max(best, i + 2); break; } }
  });
  return best;
}

/** Escribe valores en una fila, por grupos de columnas contiguas (no pisa columnas ajenas). */
function writeRow_(sh, hm, row, obj) {
  var cols = Object.keys(obj).filter(function (k) { return hm[k]; }).sort(function (a, b) { return hm[a] - hm[b]; });
  var i = 0;
  while (i < cols.length) {
    var j = i;
    while (j + 1 < cols.length && hm[cols[j + 1]] === hm[cols[j]] + 1) j++;
    var vals = [];
    for (var x = i; x <= j; x++) vals.push(obj[cols[x]]);
    sh.getRange(row, hm[cols[i]], 1, vals.length).setValues([vals]);
    i = j + 1;
  }
}

// ---------------------------------------------------------------- Lectura de celdas
function cellFecha_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz_(), 'yyyy-MM-dd');
  var s = String(v === null || v === undefined ? '' : v).trim();
  var m;
  if ((m = /^(\d{4})-(\d{1,2})-(\d{1,2})/.exec(s))) return m[1] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[3]).slice(-2);
  if ((m = /^(\d{1,2})[-\/.](\d{1,2})[-\/.](\d{4})/.exec(s))) return m[3] + '-' + ('0' + m[2]).slice(-2) + '-' + ('0' + m[1]).slice(-2);
  return '';
}
function cellHora_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz_(), 'HH:mm');
  if (typeof v === 'number' && v >= 0 && v < 1) { var mins = Math.round(v * 1440); return ('0' + Math.floor(mins / 60)).slice(-2) + ':' + ('0' + (mins % 60)).slice(-2); }
  var m = /^(\d{1,2}):(\d{2})/.exec(String(v === null || v === undefined ? '' : v).trim());
  return m && +m[1] < 24 && +m[2] < 60 ? ('0' + m[1]).slice(-2) + ':' + m[2] : '';
}
/** Interpreta la hora como se ve en la planilla: "10:00", "10:00:00", "9:30 PM", "9:30 p. m.". */
function parseDisplayTime_(s) {
  var m = /^\s*(\d{1,2}):(\d{2})(?::\d{2})?\s*([ap])?\.?\s*(?:m\.?)?\s*$/i.exec(String(s === null || s === undefined ? '' : s));
  if (!m) return '';
  var h = +m[1], mi = +m[2], ap = m[3] ? m[3].toLowerCase() : '';
  if (ap === 'p' && h < 12) h += 12;
  if (ap === 'a' && h === 12) h = 0;
  if (h > 23 || mi > 59) return '';
  return ('0' + h).slice(-2) + ':' + ('0' + mi).slice(-2);
}
function cellDateTime_(v) {
  if (Object.prototype.toString.call(v) === '[object Date]') return isNaN(v.getTime()) ? '' : Utilities.formatDate(v, tz_(), 'yyyy-MM-dd HH:mm');
  return cleanStr_(v);
}
function cellNum_(v) { var n = Number(v); return isFinite(n) && n > 0 ? Math.round(n) : 0; }

/** Lee todos los registros. Devuelve {recs:[...], sinId:[{row}], saltadas:n}. Cada rec trae _row. */
function readRegistros_(sh, hm) {
  var last = sh.getLastRow();
  var out = { recs: [], sinId: [], saltadas: 0 };
  if (last < 2) return out;
  var lastCol = Math.max(hm._lastCol, 1);
  var vals = sh.getRange(2, 1, last - 1, lastCol).getValues();
  // La hora se lee tal como se ve en la celda (getDisplayValues) para evitar desfases de zona horaria.
  var horas = hm.h ? sh.getRange(2, hm.h, last - 1, 1).getDisplayValues() : [];
  vals.forEach(function (r, idx) {
    var get = function (k) { return hm[k] ? r[hm[k] - 1] : ''; };
    var blank = CAMPOS_BASE.every(function (k) { return String(get(k)).trim() === ''; });
    if (blank) return;
    var f = cellFecha_(get('f'));
    if (!f) { out.saltadas++; return; } // fila sin fecha válida: no se puede mostrar
    var rec = {
      id: cleanStr_(get('id')), f: f, h: parseDisplayTime_(horas[idx] ? horas[idx][0] : '') || cellHora_(get('h')), t: cleanStr_(get('t')), i: cleanStr_(get('i')),
      a: cellNum_(get('a')), p: cellNum_(get('p')), g: cellNum_(get('g')),
      l: cleanStr_(get('l')), r: cleanStr_(get('r')), e: cleanStr_(get('e')),
      gu: GUIAS_COLS.map(function (k) { return cleanStr_(get(k)); }).filter(function (x) { return x; }),
      tg: cleanStr_(get('tg')), cs: cleanStr_(get('cs')), por: cleanStr_(get('por')), en: cellDateTime_(get('en')),
      _row: idx + 2
    };
    if (!rec.id) out.sinId.push(rec);
    out.recs.push(rec);
  });
  return out;
}
function publicRec_(r) {
  return { id: r.id, f: r.f, h: r.h, t: r.t, i: r.i, a: r.a, p: r.p, g: r.g, l: r.l, r: r.r, e: r.e, gu: r.gu, tg: r.tg, cs: r.cs, por: r.por, en: r.en };
}

/** Asigna ID UUID a filas con datos y sin ID (escritas a mano en la planilla). Devuelve cuántas. */
function backfillIds_(sh, hm) {
  var rd = readRegistros_(sh, hm);
  rd.sinId.forEach(function (r) { r.id = Utilities.getUuid(); sh.getRange(r._row, hm.id).setValue(r.id); });
  return rd.sinId.length;
}

// ---------------------------------------------------------------- Listas
function readLists_() {
  var sh = sheet_(HOJA_LISTAS), out = {};
  Object.keys(LISTAS_COL).forEach(function (k) {
    var vals = sh.getRange(LISTAS_FILA_INI, LISTAS_COL[k], LISTAS_MAX, 1).getValues(), arr = [];
    for (var i = 0; i < vals.length; i++) {
      var v = cleanStr_(vals[i][0]);
      if (v === '') break; // primera celda vacía
      arr.push(v);
    }
    out[k] = arr;
  });
  return out;
}
function writeList_(sh, key, arr) {
  var vals = [];
  for (var i = 0; i < LISTAS_MAX; i++) vals.push([i < arr.length ? cellStr_(arr[i]) : '']);
  sh.getRange(LISTAS_FILA_INI, LISTAS_COL[key], LISTAS_MAX, 1).setValues(vals); // limpia hasta la fila 100; no toca validaciones
}
function findInList_(list, v) {
  var n = normStr_(v);
  for (var i = 0; i < list.length; i++) if (normStr_(list[i]) === n) return list[i];
  return null;
}

// ---------------------------------------------------------------- Usuarios
function readUsers_(sh) {
  var last = sh.getLastRow(), out = [];
  if (last < 2) return out;
  var vals = sh.getRange(2, 1, last - 1, 6).getValues();
  vals.forEach(function (r, i) {
    var c = cleanStr_(r[0]).toLowerCase();
    if (!c) return;
    var rol = String(r[3]).trim().toUpperCase();
    out.push({ row: i + 2, c: c, n: cleanStr_(r[1]), hash: String(r[2] || ''), r: rol === 'ADMIN' || rol === 'USUARIO' ? rol : '', a: toBool_(r[4]), sol: cellDateTime_(r[5]) });
  });
  return out;
}
/** Fila de una solicitud de acceso pendiente: sin rol y sin activar. */
function isPending_(u) { return u.r === '' && !u.a; }
function publicUser_(u) { return { c: u.c, n: u.n, r: u.r, a: u.a }; } // JAMAS incluye el hash
function publicRequest_(u) { return { c: u.c, n: u.n, sol: u.sol }; }
/** Usuarios (sin pendientes) y solicitudes pendientes, listos para enviar al ADMIN. */
function userLists_(sh) {
  var us = readUsers_(sh);
  return {
    usuarios: us.filter(function (u) { return !isPending_(u); }).map(publicUser_),
    solicitudes: us.filter(isPending_).map(publicRequest_)
  };
}
function countAdmins_(users) { return users.filter(function (u) { return u.r === 'ADMIN' && u.a; }).length; }

// ---------------------------------------------------------------- Bloqueo de escritura
function withLock_(fn) {
  var lock = LockService.getScriptLock();
  try { lock.waitLock(25000); } catch (e) { throw appError_('El sistema está ocupado. Intenta de nuevo en unos segundos.'); }
  try { return fn(); } finally { lock.releaseLock(); }
}

// ---------------------------------------------------------------- Sesión y bloqueo por intentos
function failKey_(email) { return 'f_' + sha256Hex_(email).slice(0, 32); }
function lockKey_(email) { return 'l_' + sha256Hex_(email).slice(0, 32); }
function isLocked_(email) { return !!CacheService.getScriptCache().get(lockKey_(email)); }
function registerFail_(email) {
  withLock_(function () {
    var cache = CacheService.getScriptCache(), k = failKey_(email);
    var n = (parseInt(cache.get(k), 10) || 0) + 1;
    if (n >= MAX_FALLOS) { cache.put(lockKey_(email), '1', BLOQUEO_SEG); cache.remove(k); }
    else cache.put(k, String(n), BLOQUEO_SEG);
  });
}
function clearFails_(email) { var c = CacheService.getScriptCache(); c.remove(failKey_(email)); c.remove(lockKey_(email)); }
function lockedError_() { return appError_('Demasiados intentos. Espera 15 minutos e intenta de nuevo.', 'LOCK'); }

function newToken_() { return sha256Hex_(Utilities.getUuid() + Utilities.getUuid() + Math.random() + new Date().getTime()); }

function login_(req) {
  var correo = cleanStr_(req.correo).toLowerCase(), pin = typeof req.pin === 'string' ? req.pin : '';
  if (!isEmail_(correo) || !isPin_(pin)) throw appError_('Correo o PIN incorrecto');
  if (isLocked_(correo)) throw lockedError_();
  var user = null;
  readUsers_(usersSheet_()).forEach(function (u) { if (u.c === correo) user = u; });
  var ok = verifyPin_(pin, user ? user.hash : ''); // con usuario inexistente también calcula el hash
  // Solo se revela "pendiente" a quien acierta el PIN que él mismo eligió; todo lo demás es genérico.
  if (user && ok && isPending_(user)) { clearFails_(correo); throw appError_('Tu solicitud está pendiente de aprobación', 'PENDING'); }
  if (!user || !user.a || !user.r || !ok) { registerFail_(correo); throw appError_('Correo o PIN incorrecto'); }
  clearFails_(correo);
  var out = startSession_(user);
  withLock_(function () {
    purgeExpiredDevices_();
    if (req.remember === true) out.deviceToken = registerDevice_(correo, req.ua);
  });
  return out;
}

/** Crea la sesión normal (token en CacheService) y devuelve el mismo formato que login. */
function startSession_(user) {
  var token = newToken_();
  CacheService.getScriptCache().put('s_' + token, JSON.stringify({ c: user.c }), SESION_SEG);
  return { token: token, me: { correo: user.c, nombre: user.n, rol: user.r } };
}

// ---------------------------------------------------------------- Dispositivos recordados
// En el dispositivo queda un token aleatorio de 32 bytes. Aquí solo se guarda su SHA-256
// (clave 'dev_' + hash) con {c: correo, exp: vence (ms), cr: creado (ms), ua: etiqueta del equipo}.
function devKey_(token) { return DEV_PREFIJO + sha256Hex_(token); }
function isDevToken_(t) { return typeof t === 'string' && /^[0-9a-f]{64}$/.test(t); }
function devProps_() { return PropertiesService.getScriptProperties(); }
function devParse_(raw) { try { var o = JSON.parse(raw); return o && typeof o === 'object' ? o : null; } catch (e) { return null; } }

/** Registra un dispositivo nuevo (llamar dentro de withLock_). Devuelve el token en claro, una sola vez. */
function registerDevice_(correo, ua) {
  var props = devProps_(), all = props.getProperties(), mios = [];
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(DEV_PREFIJO) !== 0) return;
    var o = devParse_(all[k]);
    if (o && o.c === correo) mios.push({ k: k, cr: o.cr || 0 });
  });
  mios.sort(function (a, b) { return a.cr - b.cr; });
  while (mios.length >= DEV_MAX) props.deleteProperty(mios.shift().k); // al pasar el límite, sale el más antiguo
  var token = randomHex_(32), now = new Date().getTime();
  props.setProperty(devKey_(token), JSON.stringify({ c: correo, exp: now + DEV_DIAS * 86400000, cr: now, ua: cleanStr_(ua, 60) }));
  return token;
}

/** Borra todos los dispositivos recordados de un correo (llamar dentro de withLock_). */
function revokeDevices_(correo) {
  var props = devProps_(), all = props.getProperties(), n = 0;
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(DEV_PREFIJO) !== 0) return;
    var o = devParse_(all[k]);
    if (!o || o.c === correo) { props.deleteProperty(k); n++; }
  });
  return n;
}

/** Limpia dispositivos vencidos (llamar dentro de withLock_). */
function purgeExpiredDevices_() {
  var props = devProps_(), all = props.getProperties(), now = new Date().getTime();
  Object.keys(all).forEach(function (k) {
    if (k.indexOf(DEV_PREFIJO) !== 0) return;
    var o = devParse_(all[k]);
    if (!o || !(o.exp > now)) props.deleteProperty(k);
  });
}

/** Reanuda la sesión con el token del dispositivo (sin PIN). Renueva la vigencia 90 días. */
function resume_(req) {
  var bad = appError_('Vuelve a ingresar con tu correo y PIN.', 'RELOGIN');
  var token = req.deviceToken;
  if (!isDevToken_(token)) throw bad;
  var key = devKey_(token);
  return withLock_(function () {
    var props = devProps_(), o = devParse_(props.getProperty(key) || '');
    var now = new Date().getTime();
    if (!o || !(o.exp > now)) { props.deleteProperty(key); throw bad; }
    var user = null;
    readUsers_(usersSheet_()).forEach(function (u) { if (u.c === o.c) user = u; });
    if (!user || !user.a || !user.r) { props.deleteProperty(key); throw bad; }
    o.exp = now + DEV_DIAS * 86400000;
    props.setProperty(key, JSON.stringify(o));
    return startSession_(user);
  });
}

/** Valida el token y relee al usuario desde la hoja (rol y estado actuales). */
function auth_(req) {
  var token = typeof req.token === 'string' ? req.token : '';
  var bad = appError_('Tu sesión expiró. Ingresa de nuevo.', 'AUTH');
  if (!/^[0-9a-f]{64}$/.test(token)) throw bad;
  var raw = CacheService.getScriptCache().get('s_' + token);
  if (!raw) throw bad;
  var c = JSON.parse(raw).c, user = null;
  readUsers_(usersSheet_()).forEach(function (u) { if (u.c === c) user = u; });
  if (!user || !user.a || !user.r) { CacheService.getScriptCache().remove('s_' + token); throw bad; }
  return user;
}
function needAdmin_(user) { if (user.r !== 'ADMIN') throw appError_('No tienes permiso para hacer esto.', 'PERM'); }

/** Verifica el PIN que el ADMIN escribe para aprobar la acción, contra SU hash en el servidor. */
function verifyApproval_(req, user) {
  if (isLocked_(user.c)) throw lockedError_();
  if (!verifyPin_(typeof req.approvalPin === 'string' ? req.approvalPin : '', user.hash)) {
    registerFail_(user.c);
    throw appError_('PIN incorrecto');
  }
  clearFails_(user.c);
}

// ---------------------------------------------------------------- Validación de registros
/** Valida y normaliza un registro. `previo` (edición) permite conservar valores antiguos que ya no están en LISTAS. */
function validateRecord_(req, listas, previo) {
  var r = {};
  if (!isDate_(req.f)) throw appError_('La fecha no es válida.');
  if (!isTime_(req.h)) throw appError_('El horario no es válido.');
  r.f = req.f; r.h = req.h; r.i = cleanStr_(req.i);
  ['a', 'p', 'g'].forEach(function (k) {
    var n = toInt_(req[k]);
    if (isNaN(n)) throw appError_('Alumnos, profesores y público general deben ser números enteros desde 0.');
    r[k] = n;
  });
  function val(k, lista, nombre, obligatorio) {
    var v = cleanStr_(req[k]);
    if (!v) { if (obligatorio) throw appError_('Falta elegir: ' + nombre + '.'); return ''; }
    var ok = findInList_(listas[lista], v);
    if (!ok && previo && previo[k] === v) ok = v;
    if (!ok) throw appError_('El valor «' + v + '» no está en la lista de ' + nombre + '.');
    return ok;
  }
  r.t = val('t', 'tipo', 'tipo de visita', true);
  r.l = val('l', 'lugar', 'lugar', true);
  r.r = val('r', 'rec', 'recorrido', true);
  r.e = val('e', 'est', 'estado', true);
  r.tg = val('tg', 'grupo', 'tipo de grupo', false);
  r.cs = val('cs', 'supo', '¿cómo supo del museo?', false);
  var gu = Array.isArray(req.gu) ? req.gu.map(function (g) { return cleanStr_(g); }).filter(function (g) { return g; }) : [];
  var seen = {}, uniq = [];
  gu.forEach(function (g) { if (!seen[g]) { seen[g] = 1; uniq.push(g); } });
  if (uniq.length > 4) throw appError_('Máximo 4 guías por visita.');
  r.gu = uniq.map(function (g) {
    var ok = findInList_(listas.guia, g);
    if (!ok && previo && previo.gu.indexOf(g) > -1) ok = g;
    if (!ok) throw appError_('El guía «' + g + '» no está en la lista.');
    return ok;
  });
  return r;
}

/** Convierte un registro validado en el objeto {clave: valor} que se escribe en la hoja. */
function recordToCells_(r) {
  var o = {
    f: r.f, h: r.h, t: cellStr_(r.t), i: cellStr_(r.i), a: r.a, p: r.p, g: r.g,
    l: cellStr_(r.l), r: cellStr_(r.r), e: cellStr_(r.e), tg: cellStr_(r.tg), cs: cellStr_(r.cs)
  };
  GUIAS_COLS.forEach(function (k, i) { o[k] = r.gu[i] ? cellStr_(r.gu[i]) : ''; });
  return o;
}

// ---------------------------------------------------------------- Acciones
function getData_(req) {
  var user = auth_(req);
  var sh = sheet_(HOJA_REGISTRO), hm = regMap_(sh);
  requireCols_(hm, CAMPOS_BASE);
  var rd = null;
  if (!hm.id || !hm.por || !hm.en) {
    withLock_(function () { hm = regMap_(sh); ensureExtraCols_(sh, hm); });
  }
  rd = readRegistros_(sh, hm);
  if (rd.sinId.length) { // filas escritas a mano en la planilla: asignarles ID
    withLock_(function () { hm = regMap_(sh); backfillIds_(sh, hm); });
    rd = readRegistros_(sh, hm);
  }
  var data = {
    me: { correo: user.c, nombre: user.n, rol: user.r },
    registros: rd.recs.map(publicRec_),
    listas: readLists_()
  };
  if (user.r === 'ADMIN') { var ul = userLists_(usersSheet_()); data.usuarios = ul.usuarios; data.solicitudes = ul.solicitudes; }
  return data;
}

function addRecord_(req) {
  var user = auth_(req);
  var listas = readLists_();
  var r = validateRecord_(req, listas, null);
  return withLock_(function () {
    var sh = sheet_(HOJA_REGISTRO), hm = regMap_(sh);
    requireCols_(hm, CAMPOS_BASE);
    ensureExtraCols_(sh, hm);
    var row = lastDataRow_(sh, hm) + 1;
    var cells = recordToCells_(r);
    r.id = Utilities.getUuid(); r.por = user.c; r.en = Utilities.formatDate(new Date(), tz_(), 'yyyy-MM-dd HH:mm');
    cells.id = r.id; cells.por = cellStr_(user.c); cells.en = new Date();
    writeRow_(sh, hm, row, cells);
    return { registro: publicRec_(r) };
  });
}

function findRowById_(sh, hm, id) {
  var last = sh.getLastRow();
  if (last < 2 || !id) return 0;
  var ids = sh.getRange(2, hm.id, last - 1, 1).getValues();
  for (var i = 0; i < ids.length; i++) if (String(ids[i][0]).trim() === id) return i + 2;
  return 0;
}

function updateRecord_(req) {
  var user = auth_(req); needAdmin_(user);
  var id = cleanStr_(req.id);
  var listas = readLists_();
  return withLock_(function () {
    var sh = sheet_(HOJA_REGISTRO), hm = regMap_(sh);
    requireCols_(hm, CAMPOS_BASE.concat(['id']));
    var row = findRowById_(sh, hm, id);
    if (!row) throw appError_('No se encontró el registro (puede que ya lo hayan borrado).');
    var rd = readRegistros_(sh, hm), previo = null;
    rd.recs.forEach(function (x) { if (x._row === row) previo = x; });
    if (!previo) throw appError_('No se encontró el registro (puede que ya lo hayan borrado).');
    var r = validateRecord_(req, listas, previo);
    writeRow_(sh, hm, row, recordToCells_(r)); // CREADO POR / CREADO EL no se tocan
    r.id = id; r.por = previo.por; r.en = previo.en;
    return { registro: publicRec_(r) };
  });
}

function deleteRecord_(req) {
  var user = auth_(req); needAdmin_(user);
  var id = cleanStr_(req.id);
  return withLock_(function () {
    var sh = sheet_(HOJA_REGISTRO), hm = regMap_(sh);
    requireCols_(hm, ['id']);
    var row = findRowById_(sh, hm, id);
    if (!row) throw appError_('No se encontró el registro (puede que ya lo hayan borrado).');
    sh.deleteRow(row);
    return { id: id };
  });
}

/** Valida las listas completas recibidas. Devuelve {clave: [valores limpios]}. */
function validateLists_(input) {
  var out = {};
  Object.keys(LISTAS_COL).forEach(function (k) {
    var a = input && input[k];
    if (!Array.isArray(a)) throw appError_('Falta la lista «' + LISTAS_TITULO[k] + '».');
    var v = a.map(function (x) { return cleanStr_(x); }).filter(function (x) { return x; });
    if (v.length > LISTAS_MAX) throw appError_('Cada lista admite hasta ' + LISTAS_MAX + ' opciones.');
    var seen = {};
    v.forEach(function (x) { var n = normStr_(x); if (seen[n]) throw appError_('Hay opciones repetidas en «' + LISTAS_TITULO[k] + '»: ' + x); seen[n] = 1; });
    if (LISTAS_OBLIGATORIAS.indexOf(k) > -1 && !v.length) throw appError_('La lista «' + LISTAS_TITULO[k] + '» no puede quedar vacía.');
    out[k] = v;
  });
  return out;
}

function saveLists_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var nuevas = validateLists_(req.listas);
  // Renombres: mapa viejo->nuevo por lista (simultáneo, así funcionan los intercambios)
  var maps = {};
  (Array.isArray(req.renames) ? req.renames : []).forEach(function (x) {
    if (!x || !LISTAS_COL[x.lista]) return;
    var a = cleanStr_(x.viejo), b = cleanStr_(x.nuevo);
    if (!a || !b || a === b) return;
    if (nuevas[x.lista].indexOf(b) < 0) throw appError_('El nombre nuevo «' + b + '» no está en la lista.');
    (maps[x.lista] = maps[x.lista] || {})[a] = b;
  });
  return withLock_(function () {
    var lsh = sheet_(HOJA_LISTAS);
    Object.keys(nuevas).forEach(function (k) { writeList_(lsh, k, nuevas[k]); });
    var cambiados = 0;
    if (Object.keys(maps).length) {
      var sh = sheet_(HOJA_REGISTRO), hm = regMap_(sh), last = sh.getLastRow();
      if (last >= 2) {
        Object.keys(maps).forEach(function (lista) {
          LISTA_CAMPO[lista].forEach(function (campo) {
            if (!hm[campo]) return;
            var rng = sh.getRange(2, hm[campo], last - 1, 1), vals = rng.getValues(), tocado = false;
            for (var i = 0; i < vals.length; i++) {
              var cur = String(vals[i][0]).trim();
              if (Object.prototype.hasOwnProperty.call(maps[lista], cur)) { vals[i][0] = cellStr_(maps[lista][cur]); tocado = true; cambiados++; }
            }
            if (tocado) rng.setValues(vals);
          });
        });
      }
    }
    return { listas: readLists_(), registrosActualizados: cambiados };
  });
}

function saveUser_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var c = cleanStr_(req.correo).toLowerCase(), n = cleanStr_(req.nombre), rol = req.rol, act = req.activo === true;
  if (!isEmail_(c)) throw appError_('El correo no es válido.');
  if (!n) throw appError_('Falta el nombre.');
  if (rol !== 'ADMIN' && rol !== 'USUARIO') throw appError_('El rol no es válido.');
  return withLock_(function () {
    var sh = usersSheet_(), us = readUsers_(sh), ex = null;
    us.forEach(function (u) { if (u.c === c) ex = u; });
    if (ex && isPending_(ex) && req.crear !== true) ex = null; // las solicitudes se gestionan con approveRequest/rejectRequest
    if (req.crear === true) {
      if (ex) throw appError_('Ese correo ya existe.');
      if (!isPin_(req.pin)) throw appError_('El PIN inicial debe tener 4 números.');
      var row = nextUserRow_(sh);
      sh.getRange(row, 3).setNumberFormat('@');
      sh.getRange(row, 1, 1, 5).setValues([[cellStr_(c), cellStr_(n), makePinHash_(req.pin), rol, act]]);
    } else {
      if (!ex) throw appError_('No se encontró al usuario.');
      var despues = us.map(function (u) { return u === ex ? { r: rol, a: act } : u; });
      if (!countAdmins_(despues)) throw appError_('Debe quedar al menos un ADMIN activo.');
      sh.getRange(ex.row, 2).setValue(cellStr_(n));
      sh.getRange(ex.row, 4, 1, 2).setValues([[rol, act]]);
      if (!act) revokeDevices_(c);
    }
    return userLists_(sh);
  });
}

function resetPin_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var c = cleanStr_(req.correo).toLowerCase();
  if (!isPin_(req.pin)) throw appError_('El PIN nuevo debe tener 4 números.');
  return withLock_(function () {
    var sh = usersSheet_(), ex = null;
    readUsers_(sh).forEach(function (u) { if (u.c === c && !isPending_(u)) ex = u; });
    if (!ex) throw appError_('No se encontró al usuario.');
    sh.getRange(ex.row, 3).setNumberFormat('@').setValue(makePinHash_(req.pin));
    clearFails_(c);
    revokeDevices_(c);
    return userLists_(sh);
  });
}

function deleteUser_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var c = cleanStr_(req.correo).toLowerCase();
  if (c === user.c) throw appError_('No puedes quitarte a ti mismo.');
  return withLock_(function () {
    var sh = usersSheet_(), us = readUsers_(sh), ex = null;
    us.forEach(function (u) { if (u.c === c && !isPending_(u)) ex = u; });
    if (!ex) throw appError_('No se encontró al usuario.');
    if (!countAdmins_(us.filter(function (u) { return u !== ex; }))) throw appError_('Debe quedar al menos un ADMIN activo.');
    sh.deleteRow(ex.row);
    revokeDevices_(c);
    return userLists_(sh);
  });
}

/** Solicitud de acceso pública (sin sesión). La respuesta es idéntica exista o no el correo. */
function requestAccess_(req) {
  var correo = cleanStr_(req.correo).toLowerCase(), nombre = cleanStr_(req.nombre), pin = typeof req.pin === 'string' ? req.pin : '';
  if (!isEmail_(correo)) throw appError_('El correo no es válido.');
  if (!nombre) throw appError_('Falta el nombre.');
  if (!isPin_(pin)) throw appError_('El PIN debe tener 4 números.');
  var hash = makePinHash_(pin); // se calcula siempre, para que el tiempo de respuesta no delate si el correo existe
  return withLock_(function () {
    var cache = CacheService.getScriptCache();
    var kc = 'rq_' + sha256Hex_(correo).slice(0, 32), kg = 'rq_global';
    var nc = parseInt(cache.get(kc), 10) || 0, ng = parseInt(cache.get(kg), 10) || 0;
    if (nc >= SOL_MAX_CORREO_HORA || ng >= SOL_MAX_GLOBAL_HORA) throw appError_('Hay demasiadas solicitudes por ahora. Intenta de nuevo más tarde.', 'RATE');
    cache.put(kc, String(nc + 1), SOL_VENTANA_SEG);
    cache.put(kg, String(ng + 1), SOL_VENTANA_SEG);
    var sh = usersSheet_(), existe = false;
    readUsers_(sh).forEach(function (u) { if (u.c === correo) existe = true; });
    if (!existe) {
      var row = nextUserRow_(sh);
      sh.getRange(row, 3).setNumberFormat('@');
      sh.getRange(row, 1, 1, 6).setValues([[cellStr_(correo), cellStr_(nombre), hash, '', false, new Date()]]);
    }
    return { mensaje: MSG_SOLICITUD };
  });
}

function findPending_(sh, correo) {
  var ex = null;
  readUsers_(sh).forEach(function (u) { if (u.c === correo && isPending_(u)) ex = u; });
  if (!ex) throw appError_('No se encontró la solicitud (puede que ya la hayan resuelto).');
  return ex;
}
function approveRequest_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var c = cleanStr_(req.correo).toLowerCase();
  return withLock_(function () {
    var sh = usersSheet_(), ex = findPending_(sh, c);
    sh.getRange(ex.row, 4, 1, 2).setValues([['USUARIO', true]]);
    return userLists_(sh);
  });
}
function rejectRequest_(req) {
  var user = auth_(req); needAdmin_(user);
  verifyApproval_(req, user);
  var c = cleanStr_(req.correo).toLowerCase();
  return withLock_(function () {
    var sh = usersSheet_(), ex = findPending_(sh, c);
    sh.deleteRow(ex.row);
    revokeDevices_(c);
    return userLists_(sh);
  });
}

function logout_(req) {
  if (typeof req.token === 'string' && /^[0-9a-f]{64}$/.test(req.token)) CacheService.getScriptCache().remove('s_' + req.token);
  if (isDevToken_(req.deviceToken)) withLock_(function () { devProps_().deleteProperty(devKey_(req.deviceToken)); });
  return {};
}

// ---------------------------------------------------------------- Enrutador HTTP
var ACCIONES = {
  login: login_, logout: logout_, getData: getData_, addRecord: addRecord_, updateRecord: updateRecord_,
  deleteRecord: deleteRecord_, saveLists: saveLists_, saveUser: saveUser_, resetPin: resetPin_, deleteUser: deleteUser_,
  resume: resume_, requestAccess: requestAccess_, approveRequest: approveRequest_, rejectRequest: rejectRequest_
};

function route_(req) {
  if (!req || typeof req !== 'object' || typeof req.action !== 'string') throw appError_('Solicitud no válida');
  if (!Object.prototype.hasOwnProperty.call(ACCIONES, req.action)) throw appError_('Acción no válida');
  return ACCIONES[req.action](req);
}

function json_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function doPost(e) {
  try {
    var raw = (e && e.postData && e.postData.contents) || '';
    if (raw.length > MAX_BODY) throw appError_('Solicitud demasiado grande');
    var req;
    try { req = JSON.parse(raw); } catch (x) { throw appError_('Solicitud no válida'); }
    return json_({ ok: true, data: route_(req) });
  } catch (err) {
    if (err && err.isApp) return json_({ ok: false, error: err.message, code: err.code || '' });
    console.error(err && err.stack ? err.stack : err); // el detalle queda en el registro de Apps Script, no se envía al cliente
    return json_({ ok: false, error: 'Error interno del servidor' });
  }
}

function doGet() { return json_({ ok: true, data: 'Visitas MIJ API' }); }
