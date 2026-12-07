// Pruebas en Node: `node tests/run.mjs`
import assert from 'node:assert/strict';
import crypto from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';
import { loadBackend } from './gas-fake.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const U = createRequire(import.meta.url)(path.join(here, '../web/js/util.js'));
let pass = 0, fail = 0;
const tests = [];
const test = (name, fn) => tests.push([name, fn]);

/* ================= util.js (frontend) ================= */
test('norm: minúsculas y sin tildes/ñ', () => {
  assert.equal(U.norm('Colegio ÑUÑOA Árbol Shoá'), 'colegio nunoa arbol shoa');
  assert.equal(U.norm(null), '');
});
test('esc: escapa HTML y comillas', () => {
  assert.equal(U.esc('<img src=x onerror="a()">&\'`'), '&lt;img src=x onerror=&quot;a()&quot;&gt;&amp;&#39;&#96;');
  assert.equal(U.esc(5), '5'); assert.equal(U.esc(undefined), '');
});
test('autocompletar: coincide por cualquier palabra, sin tildes y en cualquier orden', () => {
  assert.ok(U.matchWords('hebreo inst', 'Instituto Hebreo de Santiago'));
  assert.ok(U.matchWords('nunoa', 'Liceo Ñuñoa'));
  assert.ok(U.matchWords('SHOA', 'Recorrido Shoá'));
  assert.ok(!U.matchWords('hebreo colegio', 'Instituto Hebreo'));
  assert.ok(!U.matchWords('   ', 'Algo'));
});
test('highlight: marca palabras y escapa el resto', () => {
  assert.equal(U.highlight('Liceo <Ñuñoa>', 'nunoa'), 'Liceo &lt;<b>Ñuñoa</b>&gt;');
  assert.equal(U.highlight('Colegio Demo', 'demo col'), '<b>Col</b>egio <b>Demo</b>');
});
test('eje de meses: año elegido muestra ene–dic aunque estén vacíos', () => {
  const k = U.buildMonthKeys(['2026-03-10'], '2026');
  assert.equal(k.length, 12); assert.equal(k[0], '2026-01'); assert.equal(k[11], '2026-12');
  assert.equal(U.buildMonthKeys([], '2027').length, 12);
});
test('eje de meses: "Todos" no se salta meses vacíos entre años', () => {
  const k = U.buildMonthKeys(['2025-11-03', '2026-02-20', '2025-12-01'], '');
  assert.deepEqual(k, ['2025-11', '2025-12', '2026-01', '2026-02']);
  assert.deepEqual(U.buildMonthKeys([], ''), []);
  assert.equal(U.buildMonthKeys(['2024-01-05', '2026-12-31'], '').length, 36);
});
test('etiquetas del eje', () => {
  assert.deepEqual(U.monthLabels(['2025-12', '2026-01'], ''), ['dic 25', 'ene 26']);
  assert.deepEqual(U.monthLabels(['2026-01', '2026-05'], '2026'), ['ene', 'may']);
});
test('"hoy" usa la hora local, no UTC', () => {
  const d = new Date(2026, 11, 7, 23, 30); // 7-dic-2026 23:30 hora local
  assert.equal(U.todayLocal(d), '2026-12-07'); assert.equal(U.nowLocalHM(d), '23:30');
  assert.equal(U.todayLocal(new Date(2027, 0, 1, 0, 5)), '2027-01-01');
});
test('validadores de fecha, hora, correo, PIN', () => {
  assert.ok(U.isDate('2026-02-28')); assert.ok(!U.isDate('2026-02-30')); assert.ok(!U.isDate('26-02-01'));
  assert.ok(U.isTime('09:05')); assert.ok(!U.isTime('24:00')); assert.ok(!U.isTime('9:05'));
  assert.ok(U.isEmail('a@b.cl')); assert.ok(!U.isEmail('a@b'));
  assert.ok(U.isPin('0123')); assert.ok(!U.isPin('12a4')); assert.ok(!U.isPin('12345'));
  assert.equal(U.fechaCL('2026-03-09'), '09-03-2026');
});

/* ================= Code.gs (backend real, sobre planilla simulada) ================= */
const CODE = path.join(here, '../apps-script/Code.gs');
const HEAD = ['FECHA', 'HORARIO', 'TIPO DE VISITA', 'NOMBRE INSTITUCION', 'ALUM', 'PROFE', 'GENERAL', 'LUGAR', 'RECORRIDO', 'ESTADO', 'GUIA1', 'GUIA2', 'GUIA3', 'GUIA4', 'TIPO DE GRUPO', 'COMO SUPO DEL MUSEO'];

function fresh() {
  const b = loadBackend(CODE);
  const reg = b.ss.insertSheet('REGISTRO'), lis = b.ss.insertSheet('LISTAS'), usr = b.ss.insertSheet('USUARIOS');
  reg.rows.push(HEAD.slice());
  reg.rows.push(['2026-03-10', '10:00', 'Colegio', 'Colegio Demo Uno', 30, 2, 0, 'MUSEO', 'HISTORIA', 'COMPLETADO', 'AA', 'BB', '', '', 'Colegio Municipal', 'Prensa']);
  reg.rows.push([new Date(Date.UTC(2026, 3, 5, 16, 0)), '10:30', 'Particular', '', 0, 0, 5, 'MUSEO', 'SHOÁ', 'PENDIENTE', 'CC', '', '', '', '', '']); // fecha como Date
  reg.rows.push([]); // fila vacía
  reg.rows.push(['no es fecha', '', 'Colegio', 'Basura', 1, 1, 1, '', '', '', '', '', '', '', '', '']); // sin fecha válida: se omite
  reg.rows.push(['05-05-2026', '9:30 AM', 'Iglesia', 'Parroquia Demo', 0, 0, 12, 'EXTENSIÓN', 'HISTORIA', 'CANCELADO', 'AA', '', '', '', '', '']); // escrita a mano
  lis.rows[2] = []; // encabezados en fila 3
  const L = { 2: ['Particular', 'Colegio', 'Iglesia'], 4: ['HISTORIA', 'SHOÁ', 'POH'], 6: ['PENDIENTE', 'COMPLETADO', 'CANCELADO'], 8: ['AA', 'BB', 'CC', 'DD', 'EE', 'FF'], 10: ['MUSEO', 'EXTENSIÓN'], 12: ['Colegio Municipal', 'Otro'], 14: ['Prensa', 'Recomendación'] };
  Object.entries(L).forEach(([c, arr]) => { lis.rows[2][c - 1] = 'T'; arr.forEach((v, i) => { (lis.rows[3 + i] = lis.rows[3 + i] || [])[c - 1] = v; }); });
  usr.rows.push(['CORREO', 'NOMBRE', 'PIN_HASH', 'ROL', 'ACTIVO']);
  b.run("upsertAdmin_('admin@ejemplo.cl','Admin','1234')");
  return b;
}
const login = (b, correo, pin) => b.call({ action: 'login', correo, pin });
const as = (b, tk) => (action, data = {}) => b.call({ action, token: tk, ...data });
const rec = (o = {}) => ({ f: '2026-06-01', h: '11:00', t: 'Colegio', i: 'Colegio Nuevo', a: 20, p: 2, g: 0, l: 'MUSEO', r: 'HISTORIA', e: 'PENDIENTE', gu: ['AA'], tg: '', cs: '', ...o });

test('USUARIOS con casillas FALSE en toda la columna E: ADMIN y solicitudes van a la fila 2, 3…', () => {
  const b = loadBackend(CODE);
  b.ss.insertSheet('REGISTRO').rows.push(HEAD.slice()); b.ss.insertSheet('LISTAS');
  const usr = b.ss.insertSheet('USUARIOS');
  usr.rows.push(['CORREO', 'NOMBRE', 'PIN_HASH', 'ROL', 'ACTIVO', 'SOLICITADO EL']);
  for (let i = 0; i < 999; i++) usr.rows.push(['', '', '', '', false, '']); // como deja requireCheckbox
  b.run("upsertAdmin_('admin@ejemplo.cl','Admin','1234')");
  assert.equal(usr.rows[1][0], 'admin@ejemplo.cl');
  b.call({ action: 'requestAccess', correo: 'nuevo@ejemplo.cl', nombre: 'Nuevo', pin: '5555' });
  assert.equal(usr.rows[2][0], 'nuevo@ejemplo.cl');
  assert.ok(login(b, 'admin@ejemplo.cl', '1234').ok);
});

test('PIN: hash = SHA-256 iterado 1000 veces sobre salt+pin (equivale a implementación independiente)', () => {
  const b = fresh(); const salt = 'ab'.repeat(16);
  const got = b.run(`hashPin_('4821','${salt}')`);
  let h = crypto.createHash('sha256').update(salt + '4821').digest('hex');
  for (let i = 1; i < 1000; i++) h = crypto.createHash('sha256').update(h + salt + '4821').digest('hex');
  assert.equal(got, h);
});
test('PIN: formato salt:hash, sal distinta cada vez, verificación correcta/incorrecta/malformada', () => {
  const b = fresh();
  const a = b.run("makePinHash_('1234')"), c = b.run("makePinHash_('1234')");
  assert.match(a, /^[0-9a-f]{32}:[0-9a-f]{64}$/); assert.notEqual(a, c);
  assert.equal(b.run(`verifyPin_('1234','${a}')`), true);
  assert.equal(b.run(`verifyPin_('1235','${a}')`), false);
  assert.equal(b.run(`verifyPin_('12','${a}')`), false);
  assert.equal(b.run("verifyPin_('1234','basura')"), false);
  assert.equal(b.run("verifyPin_('1234','')"), false);
  assert.equal(b.run("safeEqual_('abc','abc')"), true); assert.equal(b.run("safeEqual_('abc','abd')"), false); assert.equal(b.run("safeEqual_('abc','abcd')"), false);
});
test('sanitización: recorta, limita a 200, quita control y protege fórmulas', () => {
  const b = fresh();
  assert.equal(b.run("cleanStr_('  hola\\nmundo\\t ')"), 'hola mundo');
  assert.equal(b.run("cleanStr_('x'.repeat(300))").length, 200);
  assert.equal(b.run("cleanStr_(null)"), '');
  for (const s of ['=1+1', '+56912', '-x', '@SUM(A1)']) assert.equal(b.run(`cellStr_(${JSON.stringify(s)})`), "'" + s);
  assert.equal(b.run("cellStr_('normal')"), 'normal');
});
test('hora mostrada: parseo de formatos de la planilla', () => {
  const b = fresh();
  const p = s => b.run(`parseDisplayTime_(${JSON.stringify(s)})`);
  assert.equal(p('10:00'), '10:00'); assert.equal(p('9:30 AM'), '09:30'); assert.equal(p('9:30 PM'), '21:30'); assert.equal(p('12:15 a. m.'), '00:15'); assert.equal(p('10:00:00'), '10:00'); assert.equal(p('xx'), '');
});
test('login: éxito, error genérico igual para correo inexistente y PIN malo, sin hash en respuesta', () => {
  const b = fresh();
  const ok = login(b, 'ADMIN@ejemplo.cl ', '1234'); assert.equal(ok.ok, true); assert.match(ok.data.token, /^[0-9a-f]{64}$/); assert.equal(ok.data.me.rol, 'ADMIN');
  const e1 = login(b, 'admin@ejemplo.cl', '0000'), e2 = login(b, 'nadie@ejemplo.cl', '1234'), e3 = login(b, 'admin@ejemplo.cl', 'abcd');
  for (const e of [e1, e2, e3]) { assert.equal(e.ok, false); assert.equal(e.error, 'Correo o PIN incorrecto'); }
  assert.ok(!JSON.stringify(ok).includes(b.sheets.USUARIOS.rows[1][2]));
});
test('login: 5 intentos fallidos bloquean 15 min (aunque luego el PIN sea el correcto)', () => {
  const b = fresh();
  for (let i = 0; i < 4; i++) assert.equal(login(b, 'admin@ejemplo.cl', '9999').error, 'Correo o PIN incorrecto');
  assert.equal(login(b, 'admin@ejemplo.cl', '9999').error, 'Correo o PIN incorrecto'); // quinto fallo: activa el bloqueo
  const r = login(b, 'admin@ejemplo.cl', '1234'); assert.equal(r.ok, false); assert.equal(r.code, 'LOCK');
  assert.equal(login(b, 'otro@ejemplo.cl', '1234').error, 'Correo o PIN incorrecto'); // otros correos no afectados
  b.cache.clear(); assert.equal(login(b, 'admin@ejemplo.cl', '1234').ok, true); // al expirar la caché vuelve a funcionar
});
test('sesión: sin token / token falso => AUTH; logout invalida', () => {
  const b = fresh();
  assert.equal(b.call({ action: 'getData' }).code, 'AUTH'); assert.equal(b.call({ action: 'getData', token: 'a'.repeat(64) }).code, 'AUTH');
  const tk = login(b, 'admin@ejemplo.cl', '1234').data.token; assert.equal(as(b, tk)('getData').ok, true);
  as(b, tk)('logout'); assert.equal(as(b, tk)('getData').code, 'AUTH');
});
test('getData: asigna ID a filas escritas a mano, omite vacías/sin fecha, lee Date y hora AM/PM, ubica por nombre', () => {
  const b = fresh(); const tk = login(b, 'admin@ejemplo.cl', '1234').data.token;
  const d = as(b, tk)('getData'); assert.equal(d.ok, true);
  const R = d.data.registros; assert.equal(R.length, 3);
  assert.ok(R.every(r => /^[0-9a-f-]{36}$/.test(r.id)));
  assert.equal(new Set(R.map(r => r.id)).size, 3);
  assert.equal(R[1].f, '2026-04-05'); assert.equal(R[2].f, '2026-05-05'); assert.equal(R[2].h, '09:30'); assert.deepEqual(R[0].gu, ['AA', 'BB']);
  assert.deepEqual(d.data.listas.tipo, ['Particular', 'Colegio', 'Iglesia']); assert.equal(d.data.listas.guia.length, 6);
  const ids1 = R.map(r => r.id); assert.deepEqual(as(b, tk)('getData').data.registros.map(r => r.id), ids1); // IDs estables
  assert.equal(d.data.usuarios.length, 1); assert.ok(!('hash' in d.data.usuarios[0]));
  assert.ok(!JSON.stringify(d).includes('PIN_HASH')); assert.ok(!JSON.stringify(d).includes(b.sheets.USUARIOS.rows[1][2]));
  const hdr = b.sheets.REGISTRO.rows[0]; assert.deepEqual(hdr.slice(16, 19), ['ID', 'CREADO POR', 'CREADO EL']);
});
test('ubica columnas por nombre aunque estén en otro orden', () => {
  const b = fresh(); const sh = b.sheets.REGISTRO;
  sh.rows = sh.rows.map(r => r.length ? [r[1], r[0], ...r.slice(2)] : r); // intercambia FECHA y HORARIO
  const tk = login(b, 'admin@ejemplo.cl', '1234').data.token;
  assert.equal(as(b, tk)('getData').data.registros[0].f, '2026-03-10');
});
test('addRecord: cualquier rol; guarda CREADO POR/EL; validaciones', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  adm('saveUser', { correo: 'guia@ejemplo.cl', nombre: 'Guía', rol: 'USUARIO', activo: true, pin: '1111', crear: true, approvalPin: '1234' });
  const us = as(b, login(b, 'guia@ejemplo.cl', '1111').data.token);
  const ok = us('addRecord', rec()); assert.equal(ok.ok, true); assert.equal(ok.data.registro.por, 'guia@ejemplo.cl');
  const row = b.sheets.REGISTRO.rows.find(r => r[3] === 'Colegio Nuevo'); assert.equal(row[17], 'guia@ejemplo.cl'); assert.equal(row[16], ok.data.registro.id);
  const bad = (o, msg) => { const r = us('addRecord', rec(o)); assert.equal(r.ok, false, JSON.stringify(o)); if (msg) assert.match(r.error, msg); };
  bad({ f: '2026-02-30' }, /fecha/); bad({ f: '' }, /fecha/); bad({ h: '25:00' }, /horario/); bad({ h: '' }, /horario/);
  bad({ a: -1 }, /números enteros/); bad({ a: 1.5 }, /números enteros/); bad({ g: 'abc' }, /números enteros/); bad({ p: 1e9 }, /números enteros/);
  bad({ gu: ['AA', 'BB', 'CC', 'DD', 'EE'] }, /Máximo 4/); bad({ gu: ['ZZ'] }, /no está en la lista/);
  bad({ t: 'Inventado' }, /tipo de visita/); bad({ l: '' }, /lugar/); bad({ e: 'X' }, /estado/); bad({ tg: 'Otro grupo' }, /tipo de grupo/); bad({ cs: 'TV' }, /cómo supo/);
  assert.equal(us('addRecord', rec({ i: 'x'.repeat(500) })).ok, true);
  assert.equal(b.sheets.REGISTRO.rows.find(r => r[3] && r[3].startsWith('xxxx'))[3].length, 200);
});
test('addRecord: texto con fórmula queda como texto; guías duplicadas se unifican', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  const r = adm('addRecord', rec({ i: '=HYPERLINK("http://x.cl")', gu: ['AA', 'AA', 'BB'] }));
  assert.equal(r.ok, true); assert.equal(r.data.registro.i, '=HYPERLINK("http://x.cl")'); assert.deepEqual(r.data.registro.gu, ['AA', 'BB']);
  const g = adm('getData').data.registros.find(x => x.id === r.data.registro.id); assert.equal(g.i, '=HYPERLINK("http://x.cl")'); // ida y vuelta intacta
  assert.ok(!String(b.sheets.REGISTRO.rows.find(x => x[16] === g.id)[3]).startsWith("'")); // el apóstrofo no queda guardado
});
test('permisos: USUARIO no puede editar/borrar/guardar listas ni gestionar usuarios; rol se relee de la hoja', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  adm('saveUser', { correo: 'guia@ejemplo.cl', nombre: 'Guía', rol: 'USUARIO', activo: true, pin: '1111', crear: true, approvalPin: '1234' });
  const id = adm('addRecord', rec()).data.registro.id;
  const us = as(b, login(b, 'guia@ejemplo.cl', '1111').data.token);
  for (const [a, d] of [['updateRecord', { id, ...rec() }], ['deleteRecord', { id }], ['saveLists', { listas: {}, approvalPin: '1111' }], ['saveUser', { correo: 'x@y.cl', approvalPin: '1111' }], ['resetPin', { correo: 'admin@ejemplo.cl', pin: '0000', approvalPin: '1111' }], ['deleteUser', { correo: 'admin@ejemplo.cl', approvalPin: '1111' }]]) {
    const r = us(a, d); assert.equal(r.ok, false, a); assert.equal(r.code, 'PERM', a);
  }
  assert.equal(us('getData').data.usuarios, undefined);
  // el cliente intenta colar un rol: se ignora
  assert.equal(b.call({ action: 'deleteRecord', token: 'f'.repeat(64), rol: 'ADMIN', id }).code, 'AUTH');
  // promoción directa en la planilla se refleja sin volver a iniciar sesión
  const row = b.sheets.USUARIOS.rows.find(r => r[0] === 'guia@ejemplo.cl'); row[3] = 'ADMIN';
  assert.equal(us('deleteRecord', { id }).ok, true);
  row[3] = 'USUARIO'; row[4] = false; // y desactivarlo cierra su sesión
  assert.equal(us('getData').code, 'AUTH');
});
test('updateRecord / deleteRecord por ID (ADMIN); conserva CREADO POR; admite valores antiguos fuera de la lista', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  const r0 = adm('getData').data.registros[0];
  const up = adm('updateRecord', { ...r0, a: 99, e: 'COMPLETADO' }); assert.equal(up.ok, true); assert.equal(up.data.registro.a, 99);
  assert.equal(b.sheets.REGISTRO.rows[1][4], 99);
  // valor antiguo (ya no en lista) se conserva al editar otro campo
  b.sheets.REGISTRO.rows[1][8] = 'RECORRIDO VIEJO';
  const r1 = adm('getData').data.registros[0]; assert.equal(r1.r, 'RECORRIDO VIEJO');
  assert.equal(adm('updateRecord', { ...r1, a: 5 }).ok, true);
  assert.equal(adm('updateRecord', { ...r1, r: 'OTRO RARO' }).ok, false);
  assert.equal(adm('updateRecord', { ...r0, id: 'no-existe' }).ok, false);
  const n = b.sheets.REGISTRO.rows.length; assert.equal(adm('deleteRecord', { id: r0.id }).ok, true); assert.equal(b.sheets.REGISTRO.rows.length, n - 1);
  assert.equal(adm('deleteRecord', { id: r0.id }).ok, false);
});
test('saveLists: exige PIN del admin, escribe desde fila 4, limpia hasta fila 100, propaga renombres (incl. guías e intercambios)', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  adm('getData'); // asigna IDs
  const base = adm('getData').data.listas;
  const listas = { ...base, tipo: ['Particular', 'Colegio', 'Comunidad'], guia: ['BB', 'AA', 'CC', 'DD', 'EE', 'FF', 'GG'], rec: ['SHOÁ', 'HISTORIA', 'POH'] };
  assert.equal(adm('saveLists', { listas, renames: [], approvalPin: '0000' }).error, 'PIN incorrecto');
  assert.equal(adm('saveLists', { listas, renames: [] }).ok, false);
  const renames = [{ lista: 'tipo', viejo: 'Iglesia', nuevo: 'Comunidad' }, { lista: 'rec', viejo: 'HISTORIA', nuevo: 'SHOÁ' }, { lista: 'rec', viejo: 'SHOÁ', nuevo: 'HISTORIA' }, { lista: 'guia', viejo: 'AA', nuevo: 'BB' }, { lista: 'guia', viejo: 'BB', nuevo: 'AA' }];
  const r = adm('saveLists', { listas, renames, approvalPin: '1234' }); assert.equal(r.ok, true, r.error);
  assert.deepEqual(r.data.listas.tipo, ['Particular', 'Colegio', 'Comunidad']); assert.deepEqual(r.data.listas.guia.slice(0, 2), ['BB', 'AA']);
  const lis = b.sheets.LISTAS; assert.equal(lis.rows[3][1], 'Particular'); assert.equal(lis.rows[5][1], 'Comunidad');
  for (let i = 6; i < 100; i++) assert.ok(!(lis.rows[i] || [])[1], 'fila ' + (i + 1) + ' debe quedar vacía'); // 4 y 5.. limpias
  const R = adm('getData').data.registros;
  const iglesia = R.find(x => x.i === 'Parroquia Demo'); assert.equal(iglesia.t, 'Comunidad');
  assert.equal(R.find(x => x.i === 'Colegio Demo Uno').r, 'SHOÁ'); assert.equal(iglesia.r, 'SHOÁ'); assert.equal(R.find(x => x.f === '2026-04-05').r, 'HISTORIA'); // intercambio simultáneo
  assert.deepEqual(R.find(x => x.i === 'Colegio Demo Uno').gu, ['BB', 'AA']);
  assert.equal(r.data.registrosActualizados > 0, true);
});
test('saveLists: valida repetidas, vacías obligatorias, tamaño y nombre nuevo fuera de lista', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token); const base = adm('getData').data.listas;
  const t = (o, m) => { const r = adm('saveLists', { listas: { ...base, ...o }, renames: [], approvalPin: '1234' }); assert.equal(r.ok, false); assert.match(r.error, m); };
  t({ tipo: ['A', 'a'] }, /repetidas/); t({ tipo: [] }, /vacía/); t({ guia: Array.from({ length: 98 }, (_, i) => 'G' + i) }, /hasta 97/);
  assert.match(adm('saveLists', { listas: base, renames: [{ lista: 'tipo', viejo: 'Colegio', nuevo: 'Otra' }], approvalPin: '1234' }).error, /no está en la lista/);
  const ok = adm('saveLists', { listas: { ...base, supo: [] }, renames: [], approvalPin: '1234' }); assert.equal(ok.ok, true); // listas opcionales pueden quedar vacías
});
test('usuarios: crear exige PIN de aprobación; reglas de último ADMIN y autoeliminación; reset de PIN', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  const nu = { correo: 'Nuevo@Ejemplo.cl', nombre: 'Nuevo', rol: 'USUARIO', activo: true, pin: '5555', crear: true };
  assert.equal(adm('saveUser', { ...nu, approvalPin: '9999' }).error, 'PIN incorrecto');
  const r = adm('saveUser', { ...nu, approvalPin: '1234' }); assert.equal(r.ok, true); assert.ok(r.data.usuarios.some(u => u.c === 'nuevo@ejemplo.cl'));
  assert.ok(!JSON.stringify(r).includes('hash')); assert.match(b.sheets.USUARIOS.rows[2][2], /^[0-9a-f]{32}:[0-9a-f]{64}$/);
  assert.equal(adm('saveUser', { ...nu, approvalPin: '1234' }).error, 'Ese correo ya existe.');
  assert.equal(adm('saveUser', { ...nu, correo: 'x@y.cl', pin: '12', approvalPin: '1234' }).ok, false);
  assert.match(adm('saveUser', { correo: 'admin@ejemplo.cl', nombre: 'Admin', rol: 'USUARIO', activo: true, approvalPin: '1234' }).error, /al menos un ADMIN/);
  assert.match(adm('saveUser', { correo: 'admin@ejemplo.cl', nombre: 'Admin', rol: 'ADMIN', activo: false, approvalPin: '1234' }).error, /al menos un ADMIN/);
  assert.match(adm('deleteUser', { correo: 'admin@ejemplo.cl', approvalPin: '1234' }).error, /a ti mismo/);
  assert.equal(login(b, 'nuevo@ejemplo.cl', '5555').ok, true);
  assert.equal(adm('resetPin', { correo: 'nuevo@ejemplo.cl', pin: '7777', approvalPin: '1234' }).ok, true);
  assert.equal(login(b, 'nuevo@ejemplo.cl', '5555').ok, false); assert.equal(login(b, 'nuevo@ejemplo.cl', '7777').ok, true);
  // segundo admin: ahora sí se puede degradar/quitar al primero
  adm('saveUser', { correo: 'a2@ejemplo.cl', nombre: 'A2', rol: 'ADMIN', activo: true, pin: '2222', crear: true, approvalPin: '1234' });
  assert.equal(adm('saveUser', { correo: 'admin@ejemplo.cl', nombre: 'Admin', rol: 'USUARIO', activo: true, approvalPin: '1234' }).ok, true);
  // la sesión sigue válida, pero el rol se relee de la hoja
  assert.equal(adm('getData').data.me.rol, 'USUARIO');
  const a2 = as(b, login(b, 'a2@ejemplo.cl', '2222').data.token);
  assert.equal(a2('deleteUser', { correo: 'nuevo@ejemplo.cl', approvalPin: '2222' }).ok, true);
  assert.match(a2('deleteUser', { correo: 'a2@ejemplo.cl', approvalPin: '2222' }).error, /a ti mismo/);
});
test('PIN de aprobación errado repetido también bloquea la cuenta', () => {
  const b = fresh(); const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);
  for (let i = 0; i < 5; i++) adm('resetPin', { correo: 'admin@ejemplo.cl', pin: '1111', approvalPin: '0000' });
  const r = adm('resetPin', { correo: 'admin@ejemplo.cl', pin: '1111', approvalPin: '1234' }); assert.equal(r.code, 'LOCK');
});
test('doPost: JSON inválido, acción desconocida, cuerpo enorme y escrituras con bloqueo', () => {
  const b = fresh();
  assert.equal(b.call('{no es json').ok, false); assert.equal(b.call({ action: 'hackear' }).error, 'Acción no válida');
  assert.equal(b.call({ action: '__proto__' }).ok, false); assert.equal(b.call({ action: 'constructor' }).ok, false);
  assert.equal(b.call('x'.repeat(300000)).ok, false);
  const l0 = b.out.lockCalls; const adm = as(b, login(b, 'admin@ejemplo.cl', '1234').data.token); adm('addRecord', rec());
  assert.ok(b.out.lockCalls > l0);
  assert.equal(b.run("doGet().getContent()"), '{"ok":true,"data":"Visitas MIJ API"}');
});

/* ================= Solicitud de acceso ================= */
const MSG = 'Si el correo no estaba registrado, tu solicitud quedó enviada. Andrea te avisará cuando esté aprobada.';
const solic = (b, correo, nombre, pin) => b.call({ action: 'requestAccess', correo, nombre, pin });
const admin = b => as(b, login(b, 'admin@ejemplo.cl', '1234').data.token);

test('requestAccess: crea fila pendiente (ROL vacío, ACTIVO FALSE, hash, fecha) sin sesión', () => {
  const b = fresh();
  const r = solic(b, 'Nueva@Ejemplo.cl ', 'Persona Nueva', '4321');
  assert.equal(r.ok, true); assert.equal(r.data.mensaje, MSG);
  const row = b.sheets.USUARIOS.rows.find(x => x[0] === 'nueva@ejemplo.cl');
  assert.ok(row); assert.equal(row[1], 'Persona Nueva'); assert.match(row[2], /^[0-9a-f]{32}:[0-9a-f]{64}$/); assert.ok(!JSON.stringify(row).includes('4321'));
  assert.equal(row[3], ''); assert.equal(row[4], false); assert.ok(row[5] instanceof Date);
});
test('requestAccess: valida correo, nombre y PIN', () => {
  const b = fresh();
  assert.match(solic(b, 'malo', 'X', '1234').error, /correo/); assert.match(solic(b, 'a@b.cl', '  ', '1234').error, /nombre/);
  assert.match(solic(b, 'a@b.cl', 'X', '12a4').error, /PIN/); assert.match(solic(b, 'a@b.cl', 'X', '123').error, /PIN/);
  assert.equal(b.sheets.USUARIOS.rows.length, 2);
});
test('requestAccess: no revela qué correos existen (respuesta idéntica y sin fila nueva ni cambios)', () => {
  const b = fresh(); const antes = JSON.stringify(b.sheets.USUARIOS.rows);
  const ex = solic(b, 'admin@ejemplo.cl', 'Intruso', '0000'), nu = solic(b, 'otro@ejemplo.cl', 'Otro', '0000');
  assert.deepEqual(ex, nu); assert.equal(ex.data.mensaje, MSG);
  assert.equal(b.sheets.USUARIOS.rows.length, 3); // solo se agregó la del correo nuevo
  assert.equal(JSON.stringify(b.sheets.USUARIOS.rows.slice(0, 2)), antes); // el admin existente no cambió (ni su PIN)
  assert.equal(login(b, 'admin@ejemplo.cl', '1234').ok, true); assert.equal(login(b, 'admin@ejemplo.cl', '0000').ok, false);
  // solicitar de nuevo con un correo ya pendiente tampoco cambia nada ni distingue
  const rep = solic(b, 'otro@ejemplo.cl', 'Otro Nombre', '9999'); assert.deepEqual(rep, nu); assert.equal(b.sheets.USUARIOS.rows.length, 3);
  assert.equal(login(b, 'otro@ejemplo.cl', '0000').code, 'PENDING');
});
test('requestAccess: límite de 3 por correo por hora y 20 globales (cuenta aunque el correo exista)', () => {
  const b = fresh();
  for (let i = 0; i < 3; i++) assert.equal(solic(b, 'x@ejemplo.cl', 'X', '1111').ok, true);
  const r = solic(b, 'x@ejemplo.cl', 'X', '1111'); assert.equal(r.ok, false); assert.equal(r.code, 'RATE');
  for (let i = 0; i < 3; i++) solic(b, 'admin@ejemplo.cl', 'A', '1111'); // correo existente: mismo contador
  assert.equal(solic(b, 'admin@ejemplo.cl', 'A', '1111').code, 'RATE');
  assert.equal(solic(b, 'y@ejemplo.cl', 'Y', '1111').ok, true); // otro correo sigue
  b.cache.clear(); // pasa la hora
  assert.equal(solic(b, 'x@ejemplo.cl', 'X', '1111').ok, true);
  b.cache.clear();
  for (let i = 0; i < 20; i++) assert.equal(solic(b, `u${i}@ejemplo.cl`, 'U', '1111').ok, true);
  const filas = b.sheets.USUARIOS.rows.length;
  assert.equal(solic(b, 'u21@ejemplo.cl', 'U', '1111').code, 'RATE'); assert.equal(b.sheets.USUARIOS.rows.length, filas, 'no debe crear fila');
});
test('login: pendiente solo se revela con el PIN correcto; lo demás es genérico; nunca da sesión', () => {
  const b = fresh(); solic(b, 'p@ejemplo.cl', 'P', '4321');
  const bien = login(b, 'p@ejemplo.cl', '4321'); assert.equal(bien.ok, false); assert.equal(bien.error, 'Tu solicitud está pendiente de aprobación'); assert.ok(!bien.data);
  assert.equal(login(b, 'p@ejemplo.cl', '1111').error, 'Correo o PIN incorrecto'); assert.equal(login(b, 'noexiste@ejemplo.cl', '4321').error, 'Correo o PIN incorrecto');
  // desactivado con rol (no es solicitud): siempre genérico
  b.sheets.USUARIOS.rows.find(x => x[0] === 'p@ejemplo.cl')[3] = 'USUARIO';
  assert.equal(login(b, 'p@ejemplo.cl', '4321').error, 'Correo o PIN incorrecto');
});
test('aprobación en la planilla (ROL=USUARIO, ACTIVO=TRUE) permite entrar; ROL inválido no', () => {
  const b = fresh(); solic(b, 'p@ejemplo.cl', 'P', '4321'); const row = b.sheets.USUARIOS.rows.find(x => x[0] === 'p@ejemplo.cl');
  row[4] = true; assert.equal(login(b, 'p@ejemplo.cl', '4321').ok, false); // activo pero sin rol
  row[3] = 'JEFE'; assert.equal(login(b, 'p@ejemplo.cl', '4321').ok, false);
  row[3] = 'USUARIO'; const r = login(b, 'p@ejemplo.cl', '4321'); assert.equal(r.ok, true); assert.equal(r.data.me.rol, 'USUARIO');
});
test('aprobar / rechazar desde la app: solo ADMIN, con PIN de aprobación, listas separadas', () => {
  const b = fresh(); solic(b, 'a@ejemplo.cl', 'Ana', '1212'); solic(b, 'r@ejemplo.cl', 'Rosa', '3434');
  const adm = admin(b); const d = adm('getData').data;
  assert.deepEqual(d.solicitudes.map(x => x.c), ['a@ejemplo.cl', 'r@ejemplo.cl']); assert.ok(d.solicitudes[0].sol);
  assert.deepEqual(d.usuarios.map(x => x.c), ['admin@ejemplo.cl']); assert.ok(!JSON.stringify(d).includes('1212'));
  assert.equal(adm('approveRequest', { correo: 'a@ejemplo.cl', approvalPin: '0000' }).error, 'PIN incorrecto');
  assert.equal(adm('approveRequest', { correo: 'a@ejemplo.cl' }).ok, false);
  const ap = adm('approveRequest', { correo: 'a@ejemplo.cl', approvalPin: '1234' }); assert.equal(ap.ok, true);
  assert.deepEqual(ap.data.solicitudes.map(x => x.c), ['r@ejemplo.cl']); assert.ok(ap.data.usuarios.some(u => u.c === 'a@ejemplo.cl' && u.r === 'USUARIO' && u.a));
  assert.equal(login(b, 'a@ejemplo.cl', '1212').data.me.rol, 'USUARIO');
  const n = b.sheets.USUARIOS.rows.length; const rj = adm('rejectRequest', { correo: 'r@ejemplo.cl', approvalPin: '1234' });
  assert.equal(rj.ok, true); assert.equal(rj.data.solicitudes.length, 0); assert.equal(b.sheets.USUARIOS.rows.length, n - 1);
  assert.equal(login(b, 'r@ejemplo.cl', '3434').error, 'Correo o PIN incorrecto');
  // no sirve para usuarios ya existentes ni inexistentes
  assert.equal(adm('rejectRequest', { correo: 'a@ejemplo.cl', approvalPin: '1234' }).ok, false); assert.equal(adm('approveRequest', { correo: 'admin@ejemplo.cl', approvalPin: '1234' }).ok, false);
  assert.equal(adm('approveRequest', { correo: 'zz@ejemplo.cl', approvalPin: '1234' }).ok, false);
  // solicitudes pendientes no se pueden tocar con saveUser/resetPin/deleteUser
  solic(b, 'q@ejemplo.cl', 'Q', '5656');
  assert.equal(adm('deleteUser', { correo: 'q@ejemplo.cl', approvalPin: '1234' }).ok, false); assert.equal(adm('resetPin', { correo: 'q@ejemplo.cl', pin: '1111', approvalPin: '1234' }).ok, false);
  assert.equal(adm('saveUser', { correo: 'q@ejemplo.cl', nombre: 'Q', rol: 'ADMIN', activo: true, approvalPin: '1234' }).ok, false);
});
test('USUARIO (y sin sesión) no puede ver ni resolver solicitudes ni usar acciones de ADMIN', () => {
  const b = fresh(); solic(b, 'a@ejemplo.cl', 'Ana', '1212'); const adm = admin(b);
  adm('approveRequest', { correo: 'a@ejemplo.cl', approvalPin: '1234' }); solic(b, 'z@ejemplo.cl', 'Z', '2323');
  const us = as(b, login(b, 'a@ejemplo.cl', '1212').data.token);
  const d = us('getData').data; assert.equal(d.solicitudes, undefined); assert.equal(d.usuarios, undefined);
  for (const [a, x] of [['approveRequest', { correo: 'z@ejemplo.cl', approvalPin: '1212' }], ['rejectRequest', { correo: 'z@ejemplo.cl', approvalPin: '1212' }], ['saveLists', { listas: {}, approvalPin: '1212' }], ['saveUser', { correo: 'a@ejemplo.cl', nombre: 'A', rol: 'ADMIN', activo: true, approvalPin: '1212' }], ['deleteRecord', { id: 'x' }], ['updateRecord', { id: 'x' }]]) assert.equal(us(a, x).code, 'PERM', a);
  for (const a of ['approveRequest', 'saveUser', 'saveLists', 'deleteRecord']) assert.equal(b.call({ action: a }).code, 'AUTH', a);
  assert.equal(b.sheets.USUARIOS.rows.find(x => x[0] === 'a@ejemplo.cl')[3], 'USUARIO');
});
test('instalarColumnas: crea SOLICITADO EL y validaciones de ROL/ACTIVO sin borrar datos', () => {
  const b = fresh(); const antes = JSON.stringify(b.sheets.USUARIOS.rows);
  const msg = b.run('instalarColumnas_()'); assert.match(msg, /SOLICITADO EL/);
  const u = b.sheets.USUARIOS; assert.equal(u.rows[0][5], 'SOLICITADO EL');
  assert.equal(JSON.stringify(u.rows.slice(1)), JSON.stringify(JSON.parse(antes).slice(1)));
  const d = u.validations.find(x => x.c === 4), e = u.validations.find(x => x.c === 5);
  assert.equal(JSON.stringify(d.v.list), '["ADMIN","USUARIO"]'); assert.equal(d.r, 2); assert.equal(e.v.t, 'checkbox');
  assert.equal(b.run('instalarColumnas_()').includes('SOLICITADO EL'), false); // idempotente
});

for (const [name, fn] of tests) {
  try { await fn(); pass++; console.log('  ok   ' + name); }
  catch (e) { fail++; console.log('  FALLA ' + name + '\n        ' + String(e.message).split('\n').slice(0, 6).join('\n        ')); }
}
console.log(`\n${pass} pruebas pasaron, ${fail} fallaron.`);
process.exit(fail ? 1 : 0);
