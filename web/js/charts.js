// Gráficos del dashboard (Chart.js 4.4.1). Colores y estilo de la vista previa aprobada.
(function () {
  const U = window.MIJU;
  const PAL = ['#1B7AA3', '#FF783F', '#381245', '#8294D3', '#FDB500', '#999999'];
  const YPAL = ['#1B7AA3', '#FF783F', '#8294D3', '#FDB500', '#999999', '#6fcf97'];
  const RC = { 'HISTORIA': '#FF783F', 'SHOÁ': '#381245' };
  const ESTC = { COMPLETADO: '#1B7AA3', CANCELADO: '#999999', 'NO LLEGÓ': '#FDB500', RECHAZADO: '#F32828', PENDIENTE: '#8294D3' };
  const CH = {};
  let ready = false;

  function setup() {
    if (ready) return true;
    if (typeof Chart === 'undefined') return false;
    // Línea divisoria entre años (con "Todos"): lee el año de la etiqueta "ene 25".
    Chart.register({
      id: 'bands',
      afterDatasetsDraw(c) {
        const o = c.options.plugins.bands; if (!o || !o.on) return;
        const x = c.scales.x, a = c.chartArea, ctx = c.ctx, L = c.data.labels;
        ctx.save(); ctx.strokeStyle = '#E6E6E6'; ctx.lineWidth = 1; ctx.setLineDash([4, 4]); ctx.fillStyle = '#E6E6E6'; ctx.font = '500 12px Poppins';
        L.forEach((l, i) => {
          const yy = '20' + l.slice(-2);
          if (i == 0) { ctx.fillText(yy, x.getPixelForValue(0) + 4, a.top + 12); return; }
          if (yy !== '20' + L[i - 1].slice(-2)) {
            const px = (x.getPixelForValue(i) + x.getPixelForValue(i - 1)) / 2;
            ctx.beginPath(); ctx.moveTo(px, a.top); ctx.lineTo(px, a.bottom); ctx.stroke(); ctx.fillText(yy, px + 6, a.top + 12);
          }
        });
        ctx.restore();
      }
    });
    Chart.defaults.color = '#999'; Chart.defaults.font.family = 'Poppins'; Chart.defaults.borderColor = '#3a3a3a';
    Chart.defaults.plugins.legend.labels.boxWidth = 10;
    ready = true; return true;
  }

  const XT = { x: { ticks: { autoSkip: false, maxRotation: 90, minRotation: 0, font: { size: 10 } } } };
  function mk(id, cfg) { if (CH[id]) CH[id].destroy(); CH[id] = new Chart(document.getElementById(id), cfg); }
  function count(a, fn) { const m = {}; a.forEach(d => { const k = fn(d); if (k) m[k] = (m[k] || 0) + 1; }); return m; }
  function topN(m, n) { return Object.entries(m).sort((a, b) => b[1] - a[1]).slice(0, n); }

  // s = { F: filtrados, comp: completados filtrados, all: completados de todos los años, y: año o '', years: [..] }
  function render(s) {
    if (!setup()) return false;
    const { F, comp, all, y, years } = s;
    const keys = U.buildMonthKeys(F.map(d => d.f), y), lab = U.monthLabels(keys, y);
    const by = (arr, fn) => keys.map(k => arr.filter(d => d.f.startsWith(k)).reduce((t, d) => t + fn(d), 0));
    const noLeg = { legend: { display: false } };

    mk('ch1', { type: 'bar', data: { labels: lab, datasets: [{ label: 'Visitas', data: by(F, () => 1), backgroundColor: '#1B7AA3' }] }, options: { maintainAspectRatio: false, scales: XT, plugins: { bands: { on: !y }, legend: { display: false } } } });
    const est = count(F, d => d.e);
    mk('ch2', { type: 'doughnut', data: { labels: Object.keys(est), datasets: [{ data: Object.values(est), backgroundColor: Object.keys(est).map(k => ESTC[k] || '#555'), borderColor: '#292929' }] }, options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } } });
    mk('ch3', { type: 'line', data: { labels: lab, datasets: [['Público general', 'g', '#FDB500'], ['Alumnos', 'a', '#1B7AA3'], ['Profesores', 'p', '#8294D3']].map(([n, k, c]) => ({ label: n, data: by(comp, d => d[k]), borderColor: c, backgroundColor: c, tension: .3, pointRadius: 3 })) }, options: { maintainAspectRatio: false, scales: XT, plugins: { bands: { on: !y }, legend: { position: 'top', align: 'end' } } } });
    const tp = count(F, d => d.t);
    mk('ch4', { type: 'doughnut', data: { labels: Object.keys(tp), datasets: [{ data: Object.values(tp), backgroundColor: PAL, borderColor: '#292929' }] }, options: { maintainAspectRatio: false, cutout: '62%', plugins: { legend: { position: 'bottom' } } } });
    const rc = topN(count(F, d => d.r), 8);
    mk('ch5', { type: 'bar', data: { labels: rc.map(x => x[0]), datasets: [{ data: rc.map(x => x[1]), backgroundColor: rc.map(x => RC[x[0]] || '#1B7AA3') }] }, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: noLeg } });
    const gm = {}; comp.forEach(d => d.gu.forEach(g => gm[g] = (gm[g] || 0) + 1)); const gt = topN(gm, 10);
    mk('ch6', { type: 'bar', data: { labels: gt.map(x => x[0]), datasets: [{ data: gt.map(x => x[1]), backgroundColor: '#8294D3' }] }, options: { maintainAspectRatio: false, plugins: noLeg } });
    const am = {}; comp.forEach(d => { if (d.i && d.a) am[d.i] = (am[d.i] || 0) + d.a; }); const at = topN(am, 10);
    mk('ch7', { type: 'bar', data: { labels: at.map(x => x[0].slice(0, 34)), datasets: [{ data: at.map(x => x[1]), backgroundColor: '#1B7AA3' }] }, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: noLeg } });
    const vt = topN(count(comp, d => d.i), 10);
    mk('ch8', { type: 'bar', data: { labels: vt.map(x => x[0].slice(0, 34)), datasets: [{ data: vt.map(x => x[1]), backgroundColor: '#999999' }] }, options: { indexAxis: 'y', maintainAspectRatio: false, plugins: noLeg } });
    mk('ch9', { type: 'bar', data: { labels: U.MES, datasets: years.map((yy, i) => ({ label: yy, data: U.MES.map((m, mi) => all.filter(d => d.f.startsWith(yy + '-' + String(mi + 1).padStart(2, '0'))).reduce((t, d) => t + d.a + d.p + d.g, 0)), backgroundColor: YPAL[i % YPAL.length] })) }, options: { maintainAspectRatio: false, scales: XT, plugins: { legend: { position: 'top', align: 'end' } } } });
    const DS = ['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'], tot = Array(7).fill(0), can = Array(7).fill(0);
    F.forEach(d => { const w = (new Date(d.f + 'T12:00').getDay() + 6) % 7; tot[w]++; if (d.e == 'CANCELADO' || d.e == 'NO LLEGÓ') can[w]++; });
    const idx = [0, 1, 2, 3, 4, 6].filter(i => tot[i]);
    mk('ch10', { type: 'bar', data: { labels: idx.map(i => DS[i]), datasets: [{ data: idx.map(i => Math.round(can[i] / tot[i] * 100)), backgroundColor: '#FDB500' }] }, options: { maintainAspectRatio: false, plugins: noLeg, scales: { y: { ticks: { callback: v => v + '%' } } } } });
    return true;
  }
  window.MIJCharts = { render };
})();
