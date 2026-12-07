// Capa de comunicación con el servidor (Apps Script) o con el modo de prueba (mock).
(function () {
  const cfg = window.APP_CONFIG || {};
  const MOCK = cfg.API_URL === 'mock' || !cfg.API_URL;
  const KEY = 'mij_token';

  function apiError(msg, code) { const e = new Error(msg); e.code = code || ''; return e; }

  const API = {
    isMock: MOCK,
    onAuthLost: null,
    get token() { try { return sessionStorage.getItem(KEY) || ''; } catch (e) { return ''; } },
    setToken(t) { try { t ? sessionStorage.setItem(KEY, t) : sessionStorage.removeItem(KEY); } catch (e) { /* sin sessionStorage */ } },

    // Llama a una acción. Devuelve `data` o lanza Error con message en español.
    async call(action, data) {
      const body = Object.assign({}, data || {}, { action, token: API.token });
      let res;
      if (MOCK) {
        res = await window.MOCK_API.handle(body);
      } else {
        const ctl = new AbortController();
        const to = setTimeout(() => ctl.abort(), 45000);
        try {
          // text/plain evita el preflight CORS que Apps Script no soporta.
          const r = await fetch(cfg.API_URL, {
            method: 'POST', redirect: 'follow', credentials: 'omit', cache: 'no-store',
            headers: { 'Content-Type': 'text/plain;charset=utf-8' },
            body: JSON.stringify(body), signal: ctl.signal
          });
          res = await r.json();
        } catch (e) {
          throw apiError(e && e.name === 'AbortError' ? 'El servidor tardó demasiado en responder. Intenta de nuevo.' : 'No se pudo conectar con el servidor. Revisa tu conexión a internet.', 'NET');
        } finally { clearTimeout(to); }
      }
      if (!res || res.ok !== true) {
        const code = res && res.code || '';
        if (code === 'AUTH' && action !== 'login') { API.setToken(''); if (API.onAuthLost) API.onAuthLost(); }
        throw apiError((res && res.error) || 'Error inesperado del servidor', code);
      }
      return res.data;
    }
  };
  window.API = API;
})();
