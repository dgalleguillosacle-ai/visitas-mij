// Servidor de prueba en memoria: datos 100% inventados. Nada se guarda al recargar.
// Imita las respuestas y validaciones de apps-script/Code.gs.
(function () {
  const U = window.MIJU;
  const delay = ms => new Promise(r => setTimeout(r, ms));
  const fail = (msg, code) => { const e = { ok: false, error: msg }; if (code) e.code = code; return e; };

  // Generador pseudoaleatorio con semilla fija (mulberry32) para datos repetibles.
  function rng(seed) { return () => { seed |= 0; seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; }; }

  const LISTAS0 = {
    tipo: ['Particular', 'Colegio', 'Iglesia', 'Otros.'],
    lugar: ['MUSEO', 'EXTENSIÓN'],
    rec: ['HISTORIA', 'SHOÁ', 'AMBOS RECORRIDOS', 'POH', 'WTA', 'NFJ', 'OTRO.'],
    est: ['PENDIENTE', 'COMPLETADO', 'CANCELADO', 'NO LLEGÓ', 'RECHAZADO'],
    grupo: ['Colegio Municipal', 'Colegio Particular Subvencionado', 'Colegio Particular', 'Establecimiento de estudios superiores', 'Comunidad Cultural/Religiosa', 'Otro'],
    supo: ['Recomendación', 'Prensa', 'Redes Sociales'],
    guia: ['AA', 'BB', 'CC', 'DD', 'EE', 'FF', 'GG']
  };
  const INST = ['Colegio Ejemplo Norte', 'Liceo Demo Oriente', 'Instituto de Muestra Sur', 'Colegio Ficticio San Andrés', 'Universidad de Prueba', 'Comunidad Cultural Ejemplo', 'Parroquia Demo Central', 'Colegio Árbol de Ejemplo', 'Liceo Técnico Imaginario', 'Instituto Ñandú de Prueba', 'Escuela Básica Modelo', 'Centro Educativo Simulado'];

  function genRegistros() {
    const R = rng(20260101), out = [];
    const pick = a => a[Math.floor(R() * a.length)];
    for (let i = 0; i < 60; i++) {
      const mes = Math.min(22, Math.floor(R() * 23)); // ene 2025 .. nov 2026
      const y = 2025 + Math.floor(mes / 12), m = mes % 12 + 1, d = 1 + Math.floor(R() * 28);
      const f = y + '-' + String(m).padStart(2, '0') + '-' + String(d).padStart(2, '0');
      const tipo = R() < .12 ? 'Particular' : R() < .08 ? 'Iglesia' : R() < .06 ? 'Otros.' : 'Colegio';
      const esColegio = tipo === 'Colegio';
      const e = R(); const est = e < .72 ? 'COMPLETADO' : e < .84 ? 'CANCELADO' : e < .92 ? 'NO LLEGÓ' : e < .96 ? 'RECHAZADO' : 'PENDIENTE';
      const g1 = pick(LISTAS0.guia), g2 = R() < .4 ? pick(LISTAS0.guia) : '';
      out.push({
        id: 'mock-' + String(i + 1).padStart(3, '0'), f, h: pick(['09:30', '10:00', '10:30', '11:00', '15:00']),
        t: tipo, i: tipo === 'Particular' ? '' : pick(INST),
        a: esColegio ? 15 + Math.floor(R() * 35) : 0, p: esColegio ? 1 + Math.floor(R() * 4) : 0, g: esColegio ? 0 : 2 + Math.floor(R() * 14),
        l: R() < .85 ? 'MUSEO' : 'EXTENSIÓN', r: pick(['HISTORIA', 'HISTORIA', 'SHOÁ', 'SHOÁ', 'AMBOS RECORRIDOS', 'POH', 'WTA', 'NFJ']),
        e: est, gu: [g1].concat(g2 && g2 !== g1 ? [g2] : []),
        tg: esColegio ? pick(LISTAS0.grupo.slice(0, 3)) : pick(['Comunidad Cultural/Religiosa', 'Otro', '']), cs: pick(LISTAS0.supo.concat([''])),
        por: 'andrea@ejemplo.cl', en: '2025-01-01 10:00'
      });
    }
    return out;
  }

  const S = {
    reg: genRegistros(),
    listas: JSON.parse(JSON.stringify(LISTAS0)),
    usuarios: [
      { c: 'andrea@ejemplo.cl', n: 'Andrea (ejemplo)', r: 'ADMIN', a: true, pin: '1234' },
      { c: 'guia@ejemplo.cl', n: 'Guía de ejemplo', r: 'USUARIO', a: true, pin: '1111' },
      { c: 'pendiente@ejemplo.cl', n: 'Persona pendiente', r: '', a: false, pin: '2222', sol: '2026-12-01 10:00' }
    ],
    sesiones: {}, fallos: {}, solicitudes: { global: [], porCorreo: {} }
  };
  let seq = 1000;
  const clean = (v, max = 200) => String(v == null ? '' : v).replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, max);
  const pub = u => ({ c: u.c, n: u.n, r: u.r, a: u.a });
  const pend = u => u.r === '' && !u.a;
  const listas = () => ({ usuarios: S.usuarios.filter(u => !pend(u)).map(pub), solicitudes: S.usuarios.filter(pend).map(u => ({ c: u.c, n: u.n, sol: u.sol })) });
  // Dispositivos recordados: se guardan en localStorage para que "Recordarme" funcione también al recargar en modo de prueba.
  const DEVK = 'mij_mock_dev';
  const devs = () => { try { return JSON.parse(localStorage.getItem(DEVK) || '{}'); } catch (e) { return {}; } };
  const saveDevs = d => { try { localStorage.setItem(DEVK, JSON.stringify(d)); } catch (e) { /* sin almacenamiento */ } };
  const revocar = c => { const d = devs(); Object.keys(d).forEach(k => { if (d[k].c === c) delete d[k]; }); saveDevs(d); };
  const hex64 = () => Array.from({ length: 4 }, () => Math.random().toString(16).slice(2, 18).padEnd(16, '0')).join('');
  const DIAS90 = 90 * 86400000;
  const MSG_SOL = 'Si el correo no estaba registrado, tu solicitud quedó enviada. Andrea te avisará cuando esté aprobada.';
  const copy = o => JSON.parse(JSON.stringify(o));

  function fallo(c) { const k = S.fallos[c] || (S.fallos[c] = { n: 0, hasta: 0 }); k.n++; if (k.n >= 5) { k.hasta = Date.now() + 15 * 60000; k.n = 0; } }
  const bloqueado = c => (S.fallos[c] && S.fallos[c].hasta > Date.now());

  function auth(req) {
    const c = S.sesiones[req.token];
    const u = c && S.usuarios.find(x => x.c === c);
    if (!u || !u.a || !u.r) throw fail('Tu sesión expiró. Ingresa de nuevo.', 'AUTH');
    return u;
  }
  function soloAdmin(u) { if (u.r !== 'ADMIN') throw fail('No tienes permiso para hacer esto.', 'PERM'); }
  function aprobar(u, req) {
    if (bloqueado(u.c)) throw fail('Demasiados intentos. Espera 15 minutos e intenta de nuevo.', 'LOCK');
    if (!U.isPin(req.approvalPin) || req.approvalPin !== u.pin) { fallo(u.c); throw fail('PIN incorrecto'); }
    S.fallos[u.c] = { n: 0, hasta: 0 };
  }
  const nAdmins = us => us.filter(u => u.r === 'ADMIN' && u.a).length;

  function validarRegistro(req, previo) {
    const L = S.listas, r = {};
    if (!U.isDate(req.f)) throw fail('La fecha no es válida.');
    if (!U.isTime(req.h)) throw fail('El horario no es válido.');
    r.f = req.f; r.h = req.h; r.i = clean(req.i);
    ['a', 'p', 'g'].forEach(k => { const n = Number(req[k]); if (!Number.isInteger(n) || n < 0 || n > 100000) throw fail('Alumnos, profesores y público general deben ser números enteros desde 0.'); r[k] = n; });
    const val = (k, lista, nombre, obligatorio) => {
      const v = clean(req[k]);
      if (!v) { if (obligatorio) throw fail('Falta elegir: ' + nombre + '.'); return ''; }
      const ok = L[lista].find(x => U.norm(x) === U.norm(v)) || (previo && previo[k] === v ? v : null);
      if (!ok) throw fail('El valor «' + v + '» no está en la lista de ' + nombre + '.');
      return ok;
    };
    r.t = val('t', 'tipo', 'tipo de visita', true); r.l = val('l', 'lugar', 'lugar', true);
    r.r = val('r', 'rec', 'recorrido', true); r.e = val('e', 'est', 'estado', true);
    r.tg = val('tg', 'grupo', 'tipo de grupo', false); r.cs = val('cs', 'supo', '¿cómo supo del museo?', false);
    const gu = Array.isArray(req.gu) ? req.gu.map(g => clean(g)).filter(Boolean) : [];
    if (new Set(gu).size > 4) throw fail('Máximo 4 guías por visita.');
    r.gu = [...new Set(gu)].map(g => { const ok = L.guia.find(x => x === g) || (previo && previo.gu.includes(g) ? g : null); if (!ok) throw fail('El guía «' + g + '» no está en la lista.'); return ok; });
    return r;
  }

  const H = {
    login(req) {
      const c = clean(req.correo).toLowerCase();
      if (bloqueado(c)) throw fail('Demasiados intentos. Espera 15 minutos e intenta de nuevo.', 'LOCK');
      const u = S.usuarios.find(x => x.c === c);
      const okPin = !!u && U.isPin(req.pin) && u.pin === req.pin;
      if (okPin && pend(u)) throw fail('Tu solicitud está pendiente de aprobación', 'PENDING');
      if (!u || !u.a || !u.r || !okPin) { fallo(c); throw fail('Correo o PIN incorrecto'); }
      S.fallos[c] = { n: 0, hasta: 0 };
      const token = hex64(); S.sesiones[token] = c;
      const out = { token, me: { correo: u.c, nombre: u.n, rol: u.r } };
      const d = devs(); const now = Date.now(); Object.keys(d).forEach(k => { if (!(d[k].exp > now)) delete d[k]; });
      if (req.remember === true) {
        const mios = Object.keys(d).filter(k => d[k].c === c).sort((a, b) => d[a].cr - d[b].cr);
        while (mios.length >= 10) delete d[mios.shift()];
        out.deviceToken = hex64(); d[out.deviceToken] = { c, cr: now, exp: now + DIAS90, ua: clean(req.ua, 60) };
      }
      saveDevs(d); return out;
    },
    resume(req) {
      const d = devs(), o = typeof req.deviceToken === 'string' ? d[req.deviceToken] : null, now = Date.now();
      const u = o && S.usuarios.find(x => x.c === o.c);
      if (!o || !(o.exp > now) || !u || !u.a || !u.r) { if (o) { delete d[req.deviceToken]; saveDevs(d); } throw fail('Vuelve a ingresar con tu correo y PIN.', 'RELOGIN'); }
      o.exp = now + DIAS90; saveDevs(d);
      const token = hex64(); S.sesiones[token] = u.c;
      return { token, me: { correo: u.c, nombre: u.n, rol: u.r } };
    },
    logout(req) {
      delete S.sesiones[req.token];
      if (typeof req.deviceToken === 'string') { const d = devs(); delete d[req.deviceToken]; saveDevs(d); }
      return {};
    },
    getData(req) {
      const u = auth(req);
      const d = { me: { correo: u.c, nombre: u.n, rol: u.r }, registros: copy(S.reg), listas: copy(S.listas) };
      if (u.r === 'ADMIN') Object.assign(d, listas());
      return d;
    },
    addRecord(req) {
      const u = auth(req); const r = validarRegistro(req);
      r.id = 'mock-' + (++seq); r.por = u.c; r.en = new Date().toISOString().slice(0, 16).replace('T', ' ');
      S.reg.push(r); return { registro: copy(r) };
    },
    updateRecord(req) {
      const u = auth(req); soloAdmin(u);
      const i = S.reg.findIndex(x => x.id === req.id); if (i < 0) throw fail('No se encontró el registro (puede que ya lo hayan borrado).');
      const r = validarRegistro(req, S.reg[i]); r.id = S.reg[i].id; r.por = S.reg[i].por; r.en = S.reg[i].en;
      S.reg[i] = r; return { registro: copy(r) };
    },
    deleteRecord(req) {
      const u = auth(req); soloAdmin(u);
      const i = S.reg.findIndex(x => x.id === req.id); if (i < 0) throw fail('No se encontró el registro (puede que ya lo hayan borrado).');
      S.reg.splice(i, 1); return { id: req.id };
    },
    saveLists(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const nuevas = {};
      Object.keys(LISTAS0).forEach(k => {
        const a = (req.listas || {})[k]; if (!Array.isArray(a)) throw fail('Falta la lista ' + k + '.');
        const v = a.map(x => clean(x)).filter(Boolean);
        if (v.length > 97) throw fail('Cada lista admite hasta 97 opciones.');
        if (new Set(v.map(U.norm)).size !== v.length) throw fail('Hay opciones repetidas en una lista.');
        if (['tipo', 'rec', 'est', 'lugar'].includes(k) && !v.length) throw fail('La lista «' + k + '» no puede quedar vacía.');
        nuevas[k] = v;
      });
      const map = {};
      (req.renames || []).forEach(x => { if (!nuevas[x.lista]) return; const a = clean(x.viejo), b = clean(x.nuevo); if (a && b && a !== b) (map[x.lista] || (map[x.lista] = {}))[a] = b; });
      const campo = { tipo: 't', rec: 'r', est: 'e', lugar: 'l', grupo: 'tg', supo: 'cs' };
      let n = 0;
      S.reg.forEach(r => {
        Object.keys(map).forEach(l => {
          if (l === 'guia') r.gu = r.gu.map(g => { if (map[l][g]) { n++; return map[l][g]; } return g; });
          else if (map[l][r[campo[l]]]) { r[campo[l]] = map[l][r[campo[l]]]; n++; }
        });
      });
      S.listas = nuevas; return { listas: copy(S.listas), registrosActualizados: n };
    },
    saveUser(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const c = clean(req.correo).toLowerCase(), n = clean(req.nombre), r = req.rol, a = req.activo === true;
      if (!U.isEmail(c)) throw fail('El correo no es válido.'); if (!n) throw fail('Falta el nombre.');
      if (r !== 'ADMIN' && r !== 'USUARIO') throw fail('El rol no es válido.');
      const ex = S.usuarios.find(x => x.c === c && !(pend(x) && !req.crear));
      if (req.crear) {
        if (ex) throw fail('Ese correo ya existe.'); if (!U.isPin(req.pin)) throw fail('El PIN inicial debe tener 4 números.');
        S.usuarios.push({ c, n, r, a, pin: req.pin });
      } else {
        if (!ex) throw fail('No se encontró al usuario.');
        const despues = S.usuarios.map(x => x === ex ? { r, a } : x);
        if (!nAdmins(despues)) throw fail('Debe quedar al menos un ADMIN activo.');
        Object.assign(ex, { n, r, a }); if (!a) revocar(ex.c);
      }
      return listas();
    },
    resetPin(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const ex = S.usuarios.find(x => x.c === clean(req.correo).toLowerCase() && !pend(x)); if (!ex) throw fail('No se encontró al usuario.');
      if (!U.isPin(req.pin)) throw fail('El PIN nuevo debe tener 4 números.');
      ex.pin = req.pin; revocar(ex.c); return listas();
    },
    requestAccess(req) {
      const c = clean(req.correo).toLowerCase(), n = clean(req.nombre);
      if (!U.isEmail(c)) throw fail('El correo no es válido.'); if (!n) throw fail('Falta el nombre.'); if (!U.isPin(req.pin)) throw fail('El PIN debe tener 4 números.');
      const ahora = Date.now(), R = S.solicitudes, hora = 3600000;
      R.global = R.global.filter(t => ahora - t < hora); const mias = (R.porCorreo[c] || []).filter(t => ahora - t < hora);
      if (mias.length >= 3 || R.global.length >= 20) throw fail('Hay demasiadas solicitudes por ahora. Intenta de nuevo más tarde.', 'RATE');
      mias.push(ahora); R.porCorreo[c] = mias; R.global.push(ahora);
      if (!S.usuarios.some(x => x.c === c)) S.usuarios.push({ c, n, r: '', a: false, pin: req.pin, sol: new Date().toISOString().slice(0, 16).replace('T', ' ') });
      return { mensaje: MSG_SOL };
    },
    approveRequest(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const ex = S.usuarios.find(x => x.c === clean(req.correo).toLowerCase() && pend(x)); if (!ex) throw fail('No se encontró la solicitud (puede que ya la hayan resuelto).');
      ex.r = 'USUARIO'; ex.a = true; return listas();
    },
    rejectRequest(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const ex = S.usuarios.find(x => x.c === clean(req.correo).toLowerCase() && pend(x)); if (!ex) throw fail('No se encontró la solicitud (puede que ya la hayan resuelto).');
      S.usuarios = S.usuarios.filter(x => x !== ex); revocar(ex.c); return listas();
    },
    deleteUser(req) {
      const u = auth(req); soloAdmin(u); aprobar(u, req);
      const c = clean(req.correo).toLowerCase(); const ex = S.usuarios.find(x => x.c === c && !pend(x)); if (!ex) throw fail('No se encontró al usuario.');
      if (c === u.c) throw fail('No puedes quitarte a ti mismo.');
      if (!nAdmins(S.usuarios.filter(x => x !== ex))) throw fail('Debe quedar al menos un ADMIN activo.');
      S.usuarios = S.usuarios.filter(x => x !== ex); revocar(ex.c); return listas();
    }
  };

  window.MOCK_API = {
    async handle(req) {
      await delay(60);
      try {
        const f = H[req.action]; if (!f) return fail('Acción no válida');
        return { ok: true, data: f(req) };
      } catch (e) { if (e && e.ok === false) return e; console.error(e); return fail('Error interno del servidor'); }
    }
  };
})();
