// Lógica de la interfaz de Visitas MIJ.
(function () {
  'use strict';
  const U = window.MIJU, API = window.API;
  const $ = id => document.getElementById(id), esc = U.esc;
  const LISTAS = ['tipo', 'rec', 'est', 'lugar', 'guia', 'grupo', 'supo'];
  // [clave, título, campo del registro, ubicación en la planilla]
  const CFG = [['tipo', 'Tipo de visita', 't', 'Columna C'], ['rec', 'Recorrido', 'r', 'Columna I'], ['est', 'Estado', 'e', 'Columna J'], ['lugar', 'Lugar', 'l', 'Columna H'], ['guia', 'Guías', 'gu', 'Columnas K a N'], ['grupo', 'Tipo de grupo', 'tg', 'Columna O'], ['supo', '¿Cómo supo del museo?', 'cs', 'Columna P']];
  const COL = Object.fromEntries(CFG.map(c => [c[0], c[2]]));
  const S = { D: [], L: {}, me: null, users: [], sol: [], draft: null, edit: null };
  const isAdmin = () => S.me && S.me.rol === 'ADMIN';

  /* ---------- utilidades de interfaz ---------- */
  let flashT;
  function flash(t) { const f = $('flash'); f.textContent = t; f.style.display = 'block'; clearTimeout(flashT); flashT = setTimeout(() => { f.style.display = 'none'; }, 5000); }

  function pinBoxes(wrap, onEnter) {
    const ins = [...wrap.querySelectorAll('input')];
    ins.forEach((el, i) => {
      el.addEventListener('input', () => { el.value = el.value.replace(/\D/g, '').slice(0, 1); if (el.value && ins[i + 1]) ins[i + 1].focus(); });
      el.addEventListener('keydown', e => {
        if (e.key === 'Backspace' && !el.value && ins[i - 1]) { ins[i - 1].focus(); ins[i - 1].value = ''; }
        if (e.key === 'Enter' && onEnter) { e.preventDefault(); onEnter(); }
      });
      el.addEventListener('paste', e => {
        const t = ((e.clipboardData || window.clipboardData).getData('text') || '').replace(/\D/g, '').slice(0, 4);
        if (!t) return; e.preventDefault(); ins.forEach((x, j) => { x.value = t[j] || ''; }); ins[Math.min(t.length, 3)].focus();
      });
    });
    return { get: () => ins.map(x => x.value).join(''), clear: () => { ins.forEach(x => { x.value = ''; }); ins[0].focus(); } };
  }

  /* ---------- modal propio (reemplaza alert/confirm) ---------- */
  let MOK = null, mBusy = false, mPin;
  function mOpen(o) {
    $('mt').textContent = o.title; $('mbody').innerHTML = o.body || ''; $('merr').textContent = '';
    $('mpinrow').style.display = o.pin ? '' : 'none'; mPin.clear();
    $('mok').textContent = o.okText || (o.pin ? 'Aprobar' : 'Aceptar'); $('mok').disabled = false;
    MOK = o.onOk; mBusy = false; $('mbg').style.display = 'flex';
    const f = $('mbody').querySelector('input:not(:disabled),select') || (o.pin ? $('apin').querySelector('input') : $('mok')); f.focus();
  }
  function mClose() { $('mbg').style.display = 'none'; MOK = null; }
  async function mAccept() {
    if (mBusy || !MOK) return;
    const pinVisible = $('mpinrow').style.display !== 'none', pin = mPin.get();
    if (pinVisible && !U.isPin(pin)) { $('merr').textContent = 'Escribe tu PIN de 4 números.'; return; }
    mBusy = true; $('mok').disabled = true; $('merr').textContent = '';
    let r;
    try { r = await MOK(pin); } catch (e) { r = e.message || 'Error inesperado'; }
    mBusy = false; $('mok').disabled = false;
    if (typeof r === 'string') { $('merr').textContent = r; if (pinVisible) mPin.clear(); return; }
    mClose();
  }

  /* ---------- sesión ---------- */
  // Almacenamiento local (puede fallar en Safari privado o con el almacenamiento bloqueado).
  const LS = {
    get(k) { try { return localStorage.getItem(k) || ''; } catch (e) { return ''; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* sin almacenamiento */ } },
    del(k) { try { localStorage.removeItem(k); } catch (e) { /* sin almacenamiento */ } }
  };
  const K_MAIL = 'mij_email', K_DEV = 'mij_dev';
  const leaveSplash = () => document.documentElement.classList.remove('resuming');
  // Etiqueta corta del equipo para reconocerlo, ej. "Chrome en Windows".
  function deviceLabel() {
    const ua = navigator.userAgent || '';
    const nav = /Edg\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /Firefox\//.test(ua) ? 'Firefox' : /CriOS|Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Navegador';
    const so = /iPhone|iPad|iPod/.test(ua) ? 'iPhone/iPad' : /Android/.test(ua) ? 'Android' : /Windows/.test(ua) ? 'Windows' : /Mac OS X|Macintosh/.test(ua) ? 'Mac' : /Linux/.test(ua) ? 'Linux' : 'otro equipo';
    return (nav + ' en ' + so).slice(0, 60);
  }
  function showLogin(msg) {
    leaveSplash();
    $('app').style.display = 'none'; $('login').style.display = 'flex'; $('lerr').textContent = msg || '';
    $('mail').value = LS.get(K_MAIL); $('lrem').checked = true; lPin.clear(); if (!$('mail').value) $('mail').focus();
    $('lbtn').disabled = false; mClose(); showReq(false);
  }
  async function doLogin(ev) {
    if (ev) ev.preventDefault();
    const m = $('mail').value.trim().toLowerCase(), p = lPin.get();
    if (!U.isEmail(m)) { $('lerr').textContent = 'Escribe un correo válido.'; return; }
    if (!U.isPin(p)) { $('lerr').textContent = 'El PIN debe tener 4 números.'; return; }
    $('lerr').textContent = ''; $('lbtn').disabled = true;
    try {
      const rec = $('lrem').checked;
      const r = await API.call('login', { correo: m, pin: p, remember: rec, ua: rec ? deviceLabel() : '' });
      LS.set(K_MAIL, m); // el correo se recuerda siempre, para dejarlo precargado
      if (rec && r.deviceToken) LS.set(K_DEV, r.deviceToken); else LS.del(K_DEV);
      API.setToken(r.token); await boot();
    } catch (e) { $('lerr').textContent = e.message; lPin.clear(); }
    $('lbtn').disabled = false;
  }
  async function logout() {
    const dev = LS.get(K_DEV);
    try { await API.call('logout', dev ? { deviceToken: dev } : {}); } catch (e) { /* da igual: igual se cierra la sesión local */ }
    LS.del(K_DEV); // el correo puede quedar recordado
    API.setToken(''); S.D = []; S.me = null; S.sol = []; S.users = []; S.draft = null; S.edit = null; showLogin();
  }

  /* ---------- reanudar con el dispositivo recordado ---------- */
  let starting = false;
  function splash(msg, retry) {
    document.documentElement.classList.add('resuming'); $('app').style.display = 'none';
    $('smsg').textContent = msg; $('sretry').style.display = retry ? '' : 'none'; $('spin').style.display = retry ? 'none' : '';
  }
  async function tryResume() {
    const dev = LS.get(K_DEV); if (!dev) { showLogin(); return; }
    splash('Ingresando…', false);
    try {
      const r = await API.call('resume', { deviceToken: dev });
      API.setToken(r.token); await boot(); leaveSplash();
    } catch (e) {
      if (e.code === 'RELOGIN' || e.code === 'AUTH') { LS.del(K_DEV); showLogin(); return; }
      splash(e.code === 'NET' ? e.message : 'No se pudo ingresar ahora. Intenta de nuevo.', true); // no se borra el token
    }
  }
  async function startup() {
    starting = true;
    try {
      if (API.token) { try { await boot(); leaveSplash(); return; } catch (e) { API.setToken(''); } }
      await tryResume();
    } finally { starting = false; }
  }

  const normRec = r => Object.assign({ id: '', f: '', h: '', t: '', i: '', a: 0, p: 0, g: 0, l: '', r: '', e: '', gu: [], tg: '', cs: '' }, r, { gu: Array.isArray(r.gu) ? r.gu : [] });
  function applyData(d) {
    S.me = d.me; S.D = (d.registros || []).map(normRec); S.L = d.listas; S.users = d.usuarios || []; S.sol = d.solicitudes || [];
  }
  async function boot() {
    applyData(await API.call('getData'));
    $('login').style.display = 'none'; $('app').style.display = 'block';
    $('uname').textContent = S.me.nombre || S.me.correo; $('urole').textContent = S.me.rol;
    $('navConf').style.display = isAdmin() ? '' : 'none';
    updBadge();
    document.querySelectorAll('.admin-col').forEach(x => { x.style.display = isAdmin() ? '' : 'none'; });
    S.draft = null; $('q').value = ''; initF(false); refreshLists(); startNew(); go('dash');
  }

  /* ---------- navegación ---------- */
  function go(v) {
    if (v === 'conf' && !isAdmin()) v = 'dash';
    document.querySelectorAll('nav button').forEach(x => x.classList.toggle('on', x.dataset.v === v));
    ['dash', 'reg', 'nuevo', 'conf'].forEach(k => { $('v-' + k).style.display = k === v ? 'block' : 'none'; });
    $('filters').style.display = (v === 'nuevo' || v === 'conf') ? 'none' : 'flex';
    if (v === 'conf') { renderConf(); renderUsers(); }
    if (v === 'dash') render();
    if (v === 'reg') renderTable();
  }

  /* ---------- filtros ---------- */
  function opts(sel, arr, todas) { $(sel).innerHTML = (todas === false ? '' : '<option value="">Todos</option>') + arr.map(v => `<option>${esc(v)}</option>`).join(''); }
  function years() { const s = new Set(S.D.map(d => d.f.slice(0, 4)).filter(Boolean)); s.add(String(new Date().getFullYear())); return [...s].sort(); }
  function initF(keep) {
    const cur = $('fA').value, y = years();
    $('fA').innerHTML = '<option value="">Todos</option>' + y.map(v => `<option>${esc(v)}</option>`).join('');
    $('fA').value = keep && (cur === '' || y.includes(cur)) ? cur : String(new Date().getFullYear());
    ['fT:tipo', 'fL:lugar', 'fR:rec', 'fE:est'].forEach(p => { const [i, k] = p.split(':'); const v = $(i).value; opts(i, S.L[k]); if (S.L[k].includes(v)) $(i).value = v; });
    ['fA', 'fT', 'fL', 'fR', 'fE'].forEach(k => { $(k).onchange = () => { render(); renderTable(); }; });
  }
  function filt(skipYear) {
    const y = $('fA').value, t = $('fT').value, l = $('fL').value, r = $('fR').value, e = $('fE').value;
    return S.D.filter(d => (skipYear || !y || d.f.startsWith(y)) && (!t || d.t === t) && (!l || d.l === l) && (!r || d.r === r) && (!e || d.e === e));
  }
  const sum = (a, k) => a.reduce((s, d) => s + d[k], 0);

  /* ---------- dashboard ---------- */
  function render() {
    if ($('v-dash').style.display === 'none') return;
    const F = filt(), y = $('fA').value, comp = F.filter(d => d.e === 'COMPLETADO');
    const pers = sum(comp, 'a') + sum(comp, 'p') + sum(comp, 'g');
    const cancel = F.filter(d => d.e === 'CANCELADO' || d.e === 'NO LLEGÓ').length;
    let delta = '';
    if (y) {
      const py = String(+y - 1), P = filt(true).filter(d => d.f.startsWith(py) && d.e === 'COMPLETADO'), pp = sum(P, 'a') + sum(P, 'p') + sum(P, 'g');
      if (pp) { const v = Math.round((pers - pp) / pp * 100); delta = `<span class="${v >= 0 ? 'up' : 'dn'}">${v >= 0 ? '▲' : '▼'} ${Math.abs(v)}%</span> vs ${py}`; }
    }
    $('kpis').innerHTML = [
      ['Visitas agendadas', U.fmt(F.length), `${U.fmt(comp.length)} completadas`],
      ['Personas atendidas', U.fmt(pers), delta || 'Solo visitas completadas'],
      ['Alumnos', U.fmt(sum(comp, 'a')), `${U.fmt(sum(comp, 'p'))} profesores`],
      ['Público general', U.fmt(sum(comp, 'g')), 'Particulares y otros'],
      ['Cumplimiento', F.length ? Math.round(comp.length / F.length * 100) + '%' : '—', `${F.length ? Math.round(cancel / F.length * 100) : 0}% cancela o no llega`]
    ].map(k => `<div class="kpi"><div class="lbl">${k[0]}</div><div class="v">${k[1]}</div><div class="d">${k[2]}</div></div>`).join('');
    const ok = window.MIJCharts.render({ F, comp, all: filt(true).filter(d => d.e === 'COMPLETADO'), y, years: years() });
    $('nochart').style.display = ok ? 'none' : 'block';
  }

  /* ---------- tabla de registros ---------- */
  const ESTCLS = { 'COMPLETADO': 'COMPLETADO', 'CANCELADO': 'CANCELADO', 'RECHAZADO': 'RECHAZADO', 'NO LLEGÓ': 'NO', 'PENDIENTE': 'PENDIENTE' };
  const RECCLS = { 'HISTORIA': 'HISTORIA', 'SHOÁ': 'SHOA', 'AMBOS RECORRIDOS': 'AMBOS' };
  function renderTable() {
    const q = $('q').value || '', adm = isAdmin();
    const F = filt().filter(d => !q || U.matchWords(q, d.i + ' ' + d.gu.join(' '))).sort((a, b) => (b.f + b.h).localeCompare(a.f + a.h));
    $('tb').innerHTML = F.slice(0, 300).map(d => `<tr><td>${esc(U.fechaCL(d.f))}</td><td>${esc(d.h)}</td><td>${esc(d.t)}</td><td>${esc(d.i) || '—'}</td><td>${d.a || ''}</td><td>${d.p || ''}</td><td>${d.g || ''}</td><td><span class="st ${d.l === 'EXTENSIÓN' ? 'EXT' : 'MUS'}">${esc(d.l)}</span></td><td><span class="st ${RECCLS[d.r] || 'REC'}">${esc(d.r)}</span></td><td><span class="st ${ESTCLS[d.e] || 'REC'}">${esc(d.e)}</span></td><td>${esc(d.gu.join(', '))}</td>${adm ? `<td class="acts"><button class="rowbtn" data-act="edit" data-id="${esc(d.id)}" type="button">Editar</button><button class="rowbtn del" data-act="del" data-id="${esc(d.id)}" type="button">Borrar</button></td>` : ''}</tr>`).join('');
    $('regc').textContent = `${U.fmt(F.length)} registros${F.length > 300 ? ' · mostrando los 300 más recientes' : ''}`;
  }
  function askDelete(id) {
    const r = S.D.find(d => d.id === id); if (!r) return;
    mOpen({
      title: 'Borrar registro', okText: 'Borrar',
      body: `<p>¿Borrar el registro del <b>${esc(U.fechaCL(r.f))}</b> ${r.h ? 'a las ' + esc(r.h) : ''} de <b>${esc(r.i || 'sin institución')}</b>?</p><p class="sub">Esta acción no se puede deshacer.</p>`,
      onOk: async () => {
        await API.call('deleteRecord', { id });
        S.D = S.D.filter(d => d.id !== id); initF(true); renderTable(); flash('Registro borrado.');
      }
    });
  }

  /* ---------- formulario nuevo / editar ---------- */
  function setSel(id, list, val, vacio) {
    const a = list.slice(); if (val && !a.includes(val)) a.push(val); // valor antiguo que ya no está en la lista
    $(id).innerHTML = (vacio ? '<option value="">—</option>' : '') + a.map(v => `<option>${esc(v)}</option>`).join('');
    $(id).value = val && a.includes(val) ? val : (vacio ? '' : (a[0] || ''));
  }
  function renderChips(sel) {
    const a = S.L.guia.slice(); sel.forEach(g => { if (!a.includes(g)) a.push(g); });
    $('nGu').innerHTML = a.map(g => `<button class="chip${sel.includes(g) ? ' on' : ''}" type="button" aria-pressed="${sel.includes(g)}">${esc(g)}</button>`).join('');
  }
  const chipsSel = () => [...$('nGu').querySelectorAll('.on')].map(b => b.textContent);
  function buildSelects(v) {
    v = v || {};
    setSel('nT', S.L.tipo, v.t !== undefined ? v.t : $('nT').value); setSel('nL', S.L.lugar, v.l !== undefined ? v.l : $('nL').value);
    setSel('nR', S.L.rec, v.r !== undefined ? v.r : $('nR').value); setSel('nE', S.L.est, v.e !== undefined ? v.e : $('nE').value);
    setSel('nTG', S.L.grupo, v.tg !== undefined ? v.tg : $('nTG').value, true); setSel('nCS', S.L.supo, v.cs !== undefined ? v.cs : $('nCS').value, true);
  }
  function refreshLists() { // tras cambiar las listas
    buildSelects(S.edit ? S.edit : undefined); renderChips(S.edit ? S.edit.gu : chipsSel());
    [['fT', 'tipo'], ['fL', 'lugar'], ['fR', 'rec'], ['fE', 'est']].forEach(([i, k]) => { const v = $(i).value; opts(i, S.L[k]); if (S.L[k].includes(v)) $(i).value = v; });
  }
  function startNew() {
    S.edit = null; $('ftitle').textContent = 'Nuevo registro'; $('btnGuardar').textContent = 'Guardar registro'; $('btnCancelEdit').style.display = 'none'; $('nerr').textContent = '';
    $('nF').value = U.todayLocal(); $('nH').value = '10:00'; $('nI').value = ''; $('nA').value = $('nP').value = $('nG').value = 0;
    buildSelects({ t: S.L.tipo[0], l: S.L.lugar[0], r: S.L.rec[0], e: S.L.est[0], tg: '', cs: '' }); renderChips([]); $('ac').style.display = 'none';
  }
  function startEdit(id) {
    const r = S.D.find(d => d.id === id); if (!r) return;
    S.edit = r; $('ftitle').textContent = 'Editar registro'; $('btnGuardar').textContent = 'Guardar cambios'; $('btnCancelEdit').style.display = ''; $('nerr').textContent = '';
    $('nF').value = r.f; $('nH').value = r.h || '10:00'; $('nI').value = r.i; $('nA').value = r.a; $('nP').value = r.p; $('nG').value = r.g;
    buildSelects(r); renderChips(r.gu); go('nuevo');
  }
  function readForm() {
    const num = id => { const v = $(id).value.trim(); return v === '' ? 0 : Number(v); };
    return { f: $('nF').value, h: $('nH').value, t: $('nT').value, i: $('nI').value.trim(), a: num('nA'), p: num('nP'), g: num('nG'), l: $('nL').value, r: $('nR').value, e: $('nE').value, tg: $('nTG').value, cs: $('nCS').value, gu: chipsSel() };
  }
  async function guardar() {
    const r = readForm(), er = $('nerr'); er.textContent = '';
    if (!U.isDate(r.f)) { er.textContent = 'Falta la fecha.'; return; }
    if (!U.isTime(r.h)) { er.textContent = 'Falta el horario.'; return; }
    if (![r.a, r.p, r.g].every(n => Number.isInteger(n) && n >= 0)) { er.textContent = 'Alumnos, profesores y público general deben ser números enteros desde 0.'; return; }
    $('btnGuardar').disabled = true;
    try {
      if (S.edit) {
        const res = await API.call('updateRecord', Object.assign({ id: S.edit.id }, r));
        const i = S.D.findIndex(d => d.id === S.edit.id); if (i > -1) S.D[i] = normRec(res.registro);
        startNew(); initF(true); go('reg'); flash('Registro actualizado.');
      } else {
        const res = await API.call('addRecord', r); const rec = normRec(res.registro); S.D.push(rec);
        initF(true); if ($('fA').value) $('fA').value = rec.f.slice(0, 4);
        $('nI').value = ''; $('nA').value = $('nP').value = $('nG').value = 0; renderChips([]); flash('Registro guardado.');
      }
    } catch (e) { er.textContent = e.message; }
    $('btnGuardar').disabled = false;
  }

  /* ---------- autocompletado de institución ---------- */
  let ACI = -1, ACL = [];
  function insts() { const m = {}; S.D.forEach(d => { const k = d.i.trim(); if (!k) return; const n = U.norm(k).replace(/\s+/g, ' '); if (!m[n]) m[n] = { v: k, c: 0 }; m[n].c++; }); return Object.values(m); }
  function acShow() {
    const q = $('nI').value, box = $('ac');
    if (!U.norm(q).trim()) { box.style.display = 'none'; return; }
    ACL = insts().filter(o => U.matchWords(q, o.v)).sort((a, b) => b.c - a.c).slice(0, 10); ACI = -1;
    if (!ACL.length) { box.innerHTML = '<div class="nu">Sin coincidencias: se guardará como institución nueva</div>'; box.style.display = 'block'; return; }
    box.innerHTML = ACL.map((o, i) => `<div data-i="${i}">${U.highlight(o.v, q)} <span class="nu">· ${o.c} visita${o.c > 1 ? 's' : ''}</span></div>`).join(''); box.style.display = 'block';
  }
  function acPick(i) { if (ACL[i]) $('nI').value = ACL[i].v; $('ac').style.display = 'none'; }
  function acInit() {
    const el = $('nI'); el.oninput = acShow; el.onfocus = acShow; el.onblur = () => setTimeout(() => { $('ac').style.display = 'none'; }, 150);
    $('ac').onmousedown = e => { const d = e.target.closest('[data-i]'); if (d) acPick(+d.dataset.i); };
    el.onkeydown = e => {
      const it = $('ac').querySelectorAll('[data-i]'); if (!it.length) return;
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); ACI = (ACI + (e.key === 'ArrowDown' ? 1 : -1) + it.length) % it.length; it.forEach((x, j) => x.classList.toggle('sel', j === ACI)); it[ACI].scrollIntoView({ block: 'nearest' }); }
      else if (e.key === 'Enter' && ACI > -1) { e.preventDefault(); acPick(ACI); }
      else if (e.key === 'Escape') $('ac').style.display = 'none';
    };
  }

  /* ---------- configuración: listas (borrador hasta "Guardar cambios") ---------- */
  const useCount = (k, v) => S.D.filter(d => k === 'gu' ? d.gu.includes(v) : d[k] === v).length;
  function ensureDraft() { if (!S.draft) { S.draft = {}; LISTAS.forEach(k => { S.draft[k] = S.L[k].map(v => ({ o: v, v })); }); } }
  const draftVals = () => LISTAS.reduce((m, k) => { m[k] = S.draft[k].map(x => x.v); return m; }, {});
  const isDirty = () => !!S.draft && JSON.stringify(draftVals()) !== JSON.stringify(LISTAS.reduce((m, k) => { m[k] = S.L[k]; return m; }, {}));
  function updDirty() { const d = isDirty(); $('btnSaveLists').disabled = !d; $('btnDiscard').disabled = !d; $('dirty').textContent = d ? 'Hay cambios sin guardar.' : ''; }
  function renderConf() {
    ensureDraft();
    $('cfgrid').innerHTML = CFG.map(([k, t, col, c]) => { const a = S.draft[k]; return `<div class="cfc"><h3>${esc(t)}</h3><div class="sub">${esc(c)} de REGISTRO · ${a.length} opciones</div>
 ${a.map((it, i) => `<div class="cfr"><input value="${esc(it.v)}" maxlength="200" data-k="${k}" data-i="${i}" aria-label="Editar opción"><span class="n" title="Registros que la usan">${it.o === null ? 0 : useCount(col, it.o)}</span>
 <button class="ib" data-a="up" data-k="${k}" data-i="${i}" type="button" title="Subir" ${i ? '' : 'disabled'}>↑</button><button class="ib" data-a="dn" data-k="${k}" data-i="${i}" type="button" title="Bajar" ${i < a.length - 1 ? '' : 'disabled'}>↓</button><button class="ib del" data-a="del" data-k="${k}" data-i="${i}" type="button" title="Quitar">✕</button></div>`).join('')}
 <div class="cfadd"><input class="in" maxlength="200" placeholder="Nueva opción" data-add="${k}"><button data-a="add" data-k="${k}" type="button">Agregar</button></div></div>`; }).join('');
    updDirty();
  }
  function cfInit() {
    const g = $('cfgrid');
    g.addEventListener('click', e => {
      const b = e.target.closest('button[data-a]'); if (!b) return;
      const k = b.dataset.k, i = +b.dataset.i, a = S.draft[k];
      if (b.dataset.a === 'up') [a[i - 1], a[i]] = [a[i], a[i - 1]];
      else if (b.dataset.a === 'dn') [a[i + 1], a[i]] = [a[i], a[i + 1]];
      else if (b.dataset.a === 'del') { const it = a[i], n = it.o === null ? 0 : useCount(COL[k], it.o); a.splice(i, 1); flash(n ? `"${it.v}" quitado de la lista. Sus ${n} registros antiguos lo conservan.` : `"${it.v}" quitado de la lista.`); }
      else if (b.dataset.a === 'add') {
        const inp = g.querySelector(`[data-add="${k}"]`), v = inp.value.trim(); if (!v) return;
        if (a.some(x => U.norm(x.v) === U.norm(v))) { flash(`"${v}" ya existe.`); return; }
        if (a.length >= 97) { flash('Cada lista admite hasta 97 opciones.'); return; }
        a.push({ o: null, v }); flash(`"${v}" agregado. Falta guardar los cambios.`);
      }
      renderConf();
    });
    g.addEventListener('keydown', e => {
      if (e.key === 'Enter' && e.target.dataset.add) { e.preventDefault(); g.querySelector(`button[data-a="add"][data-k="${e.target.dataset.add}"]`).click(); }
      else if (e.key === 'Enter' && e.target.dataset.k) e.target.blur();
    });
    g.addEventListener('change', e => {
      const t = e.target; if (!t.dataset.k || t.dataset.add) return;
      const k = t.dataset.k, i = +t.dataset.i, it = S.draft[k][i], v = t.value.trim();
      if (!v || v === it.v) { t.value = it.v; return; }
      if (S.draft[k].some((x, j) => j !== i && U.norm(x.v) === U.norm(v))) { flash(`"${v}" ya existe.`); t.value = it.v; return; }
      it.v = v; renderConf();
    });
    $('btnDiscard').onclick = () => { S.draft = null; renderConf(); flash('Se descartaron los cambios.'); };
    $('btnSaveLists').onclick = saveListsAsk;
  }
  function saveListsAsk() {
    const vals = draftVals(); const falta = ['tipo', 'rec', 'est', 'lugar'].find(k => !vals[k].length);
    if (falta) { flash('Las listas de tipo de visita, recorrido, estado y lugar no pueden quedar vacías.'); return; }
    const renames = []; LISTAS.forEach(k => S.draft[k].forEach(it => { if (it.o !== null && it.o !== it.v) renames.push({ lista: k, viejo: it.o, nuevo: it.v }); }));
    mOpen({
      title: 'Guardar cambios en las listas', pin: true, okText: 'Guardar',
      body: `<p>Se actualizará la hoja LISTAS.${renames.length ? ` ${renames.length} opción(es) renombrada(s): los registros que las usan también cambiarán.` : ''}</p>`,
      onOk: async pin => {
        const res = await API.call('saveLists', { listas: vals, renames, approvalPin: pin });
        renames.forEach(r => S.D.forEach(d => { if (r.lista === 'guia') { d.gu = d.gu.map(g => g === r.viejo ? r.nuevo : g); } else if (d[COL[r.lista]] === r.viejo) d[COL[r.lista]] = r.nuevo; }));
        S.L = res.listas; S.draft = null; refreshLists(); initF(true); renderConf(); flash('Listas guardadas.');
      }
    });
  }

  /* ---------- configuración: usuarios ---------- */
  function updBadge() { const n = isAdmin() ? S.sol.length : 0, b = $('navBadge'); b.textContent = n; b.style.display = n ? '' : 'none'; b.setAttribute('aria-label', n + ' solicitudes pendientes'); }
  function renderPend() {
    $('pendCard').style.display = S.sol.length ? '' : 'none';
    $('pb').innerHTML = S.sol.map(u => `<tr><td>${esc(u.c)}</td><td>${esc(u.n)}</td><td>${esc(u.sol)}</td><td><div class="ua"><button data-act="papr" data-c="${esc(u.c)}" type="button">Aprobar</button><button class="del" data-act="prej" data-c="${esc(u.c)}" type="button">Rechazar</button></div></td></tr>`).join('');
  }
  function pendAsk(correo, aprobar) {
    const u = S.sol.find(x => x.c === correo); if (!u) return;
    mOpen({
      title: aprobar ? 'Aprobar solicitud' : 'Rechazar solicitud', pin: true, okText: aprobar ? 'Aprobar' : 'Rechazar',
      body: aprobar ? `<p><b>${esc(u.n)}</b> (${esc(u.c)}) quedará como USUARIO y podrá ingresar con el PIN que eligió.</p>` : `<p>Se borrará la solicitud de <b>${esc(u.n)}</b> (${esc(u.c)}). No se le avisará.</p>`,
      onOk: userCall(aprobar ? 'approveRequest' : 'rejectRequest', () => ({ correo: u.c }), () => aprobar ? `Solicitud de ${u.c} aprobada.` : `Solicitud de ${u.c} rechazada.`)
    });
  }
  function renderUsers() {
    renderPend();
    $('ub').innerHTML = S.users.map(u => `<tr><td>${esc(u.c)}</td><td>${esc(u.n)}</td><td><span class="rl ${u.r === 'ADMIN' ? 'ADMIN' : ''}">${esc(u.r)}</span></td><td class="${u.a ? '' : 'off'}">${u.a ? 'Activo' : 'Inactivo'}</td><td><div class="ua"><button data-act="uedit" data-c="${esc(u.c)}" type="button">Editar</button><button data-act="upin" data-c="${esc(u.c)}" type="button">PIN</button><button class="del" data-act="udel" data-c="${esc(u.c)}" type="button">Quitar</button></div></td></tr>`).join('');
  }
  const admins = () => S.users.filter(u => u.r === 'ADMIN' && u.a).length;
  function userCall(action, data, ok) { return async pin => { const d = await API.call(action, Object.assign({ approvalPin: pin }, data())); S.users = d.usuarios; S.sol = d.solicitudes || []; renderUsers(); updBadge(); flash(ok()); }; }
  function uForm(correo) {
    const e = !!correo, u = e ? S.users.find(x => x.c === correo) : { c: '', n: '', r: 'USUARIO', a: true }; if (!u) return;
    mOpen({
      title: e ? 'Editar usuario' : 'Nuevo usuario', pin: true, okText: 'Guardar',
      body: `<div class="f"><label class="lbl" for="uc">Correo</label><input class="in" id="uc" type="email" value="${esc(u.c)}" ${e ? 'disabled' : ''} autocapitalize="off"></div>
 <div class="f"><label class="lbl" for="un">Nombre</label><input class="in" id="un" maxlength="200" value="${esc(u.n)}"></div>
 <div style="display:grid;grid-template-columns:1fr 1fr;gap:12px"><div class="f"><label class="lbl" for="ur">Rol</label><select class="in" id="ur"><option ${u.r === 'USUARIO' ? 'selected' : ''}>USUARIO</option><option ${u.r === 'ADMIN' ? 'selected' : ''}>ADMIN</option></select></div>
 <div class="f"><label class="lbl" for="ua">Estado</label><select class="in" id="ua"><option value="1" ${u.a ? 'selected' : ''}>Activo</option><option value="0" ${u.a ? '' : 'selected'}>Inactivo</option></select></div></div>
 ${e ? '' : '<div class="f"><label class="lbl" for="up">PIN inicial (4 números)</label><input class="in" id="up" maxlength="4" inputmode="numeric" pattern="[0-9]*" type="password" autocomplete="new-password"></div>'}`,
      onOk: pin => {
        const c = $('uc').value.trim().toLowerCase(), n = $('un').value.trim(), r = $('ur').value, a = $('ua').value === '1', p = e ? '' : $('up').value;
        if (!U.isEmail(c)) return 'Correo no válido'; if (!n) return 'Falta el nombre';
        if (!e && S.users.some(x => x.c === c)) return 'Ese correo ya existe';
        if (!e && !U.isPin(p)) return 'El PIN inicial debe tener 4 números';
        if (e && u.r === 'ADMIN' && u.a && (r !== 'ADMIN' || !a) && admins() === 1) return 'Debe quedar al menos un ADMIN activo';
        return userCall('saveUser', () => ({ correo: c, nombre: n, rol: r, activo: a, pin: p, crear: !e }), () => e ? `Usuario ${c} actualizado.` : `Usuario ${c} creado.`)(pin);
      }
    });
  }
  function uPin(correo) {
    const u = S.users.find(x => x.c === correo); if (!u) return;
    mOpen({
      title: 'Reiniciar PIN', pin: true, okText: 'Reiniciar',
      body: `<p class="sub" style="margin-bottom:12px">${esc(u.c)}</p><div class="f"><label class="lbl" for="np">PIN nuevo (4 números)</label><input class="in" id="np" maxlength="4" inputmode="numeric" pattern="[0-9]*" type="password" autocomplete="new-password"></div>`,
      onOk: pin => { const np = $('np').value; if (!U.isPin(np)) return 'El PIN nuevo debe tener 4 números'; return userCall('resetPin', () => ({ correo: u.c, pin: np }), () => `PIN de ${u.c} reiniciado.`)(pin); }
    });
  }
  function uDel(correo) {
    const u = S.users.find(x => x.c === correo); if (!u) return;
    mOpen({
      title: 'Quitar usuario', pin: true, okText: 'Quitar', body: `<p>Se quitará el acceso de <b>${esc(u.c)}</b>. Sus registros se mantienen.</p>`,
      onOk: pin => {
        if (u.c === S.me.correo) return 'No puedes quitarte a ti mismo';
        if (u.r === 'ADMIN' && u.a && admins() === 1) return 'Debe quedar al menos un ADMIN activo';
        return userCall('deleteUser', () => ({ correo: u.c }), () => `Usuario ${u.c} quitado.`)(pin);
      }
    });
  }

  /* ---------- arranque ---------- */
  let lPin, rPin1, rPin2;
  function showReq(on) { $('lform').style.display = on ? 'none' : ''; $('rform').style.display = on ? '' : 'none'; if (on) { $('rerr').textContent = ''; $('rok').style.display = 'none'; $('rfields').style.display = ''; $('rmail').focus(); } else $('mail').focus(); }
  async function doRequest(ev) {
    ev.preventDefault();
    const m = $('rmail').value.trim().toLowerCase(), n = $('rname').value.trim(), p = rPin1.get(), p2 = rPin2.get(), er = $('rerr');
    if (!U.isEmail(m)) { er.textContent = 'Escribe un correo válido.'; return; }
    if (!n) { er.textContent = 'Escribe tu nombre.'; return; }
    if (!U.isPin(p)) { er.textContent = 'El PIN debe tener 4 números.'; return; }
    if (p !== p2) { er.textContent = 'Los dos PIN no coinciden.'; rPin2.clear(); return; }
    er.textContent = ''; $('rbtn').disabled = true;
    try {
      const r = await API.call('requestAccess', { correo: m, nombre: n, pin: p });
      $('rfields').style.display = 'none'; $('rok').textContent = r.mensaje; $('rok').style.display = 'block';
      $('rmail').value = ''; $('rname').value = ''; rPin1.clear(); rPin2.clear();
    } catch (e) { er.textContent = e.message; }
    $('rbtn').disabled = false;
  }
  function init() {
    rPin1 = pinBoxes($('rpin1')); rPin2 = pinBoxes($('rpin2'), () => $('rform').requestSubmit());
    $('rform').addEventListener('submit', doRequest);
    $('mail').value = LS.get(K_MAIL); // correo precargado desde el primer pintado
    $('lreq').onclick = e => { e.preventDefault(); showReq(true); }; $('rback').onclick = e => { e.preventDefault(); showReq(false); };
    lPin = pinBoxes($('lpin'), () => doLogin()); mPin = pinBoxes($('apin'), mAccept);
    $('lform').addEventListener('submit', doLogin);
    if (API.isMock) { const h = $('lhint'); h.style.display = 'block'; h.textContent = 'Modo de prueba con datos inventados. ADMIN: andrea@ejemplo.cl y PIN 1234. USUARIO: guia@ejemplo.cl y PIN 1111.'; }
    API.onAuthLost = () => { if (starting) return; if (LS.get(K_DEV)) tryResume(); else showLogin('Tu sesión expiró. Ingresa de nuevo.'); };
    $('sretry').onclick = () => { starting = true; tryResume().finally(() => { starting = false; }); };
    document.querySelectorAll('nav button').forEach(b => { b.onclick = () => { if (b.dataset.v === 'nuevo' && S.edit) startNew(); go(b.dataset.v); }; });
    $('btnSalir').onclick = logout; $('q').oninput = renderTable;
    $('mok').onclick = mAccept; $('mcancel').onclick = mClose;
    document.addEventListener('keydown', e => { if (e.key === 'Escape' && $('mbg').style.display === 'flex') mClose(); });
    $('tb').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (!b || !isAdmin()) return; if (b.dataset.act === 'edit') startEdit(b.dataset.id); else askDelete(b.dataset.id); });
    $('pb').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (b && isAdmin()) pendAsk(b.dataset.c, b.dataset.act === 'papr'); });
    $('ub').addEventListener('click', e => { const b = e.target.closest('button[data-act]'); if (!b) return; ({ uedit: uForm, upin: uPin, udel: uDel })[b.dataset.act](b.dataset.c); });
    $('btnNewUser').onclick = () => uForm();
    $('btnGuardar').onclick = guardar; $('btnCancelEdit').onclick = () => { startNew(); go('reg'); };
    $('nGu').onclick = e => { const c = e.target.closest('.chip'); if (!c) return; if (!c.classList.contains('on') && $('nGu').querySelectorAll('.on').length >= 4) { $('nerr').textContent = 'Máximo 4 guías por visita.'; return; } $('nerr').textContent = ''; c.classList.toggle('on'); c.setAttribute('aria-pressed', c.classList.contains('on')); };
    acInit(); cfInit();
    startup();
  }
  init();
})();
