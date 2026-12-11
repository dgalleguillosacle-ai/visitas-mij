"""Prueba de extremo a extremo en modo mock.

Uso: python3 tests/e2e_mock.py
Sirve web/ con `python3 -m http.server`, abre la app con Chromium (Playwright) y recorre:
login ADMIN, dashboard, agregar, editar y borrar registros, editar listas, crear usuario con PIN
y login USUARIO (sin Configuración ni botones de edición).
Chart.js no carga desde internet en este entorno: se intercepta la URL de cdnjs.
"""
import os, re, subprocess, sys, time, socket, pathlib
from playwright.sync_api import sync_playwright, expect

ROOT = pathlib.Path(__file__).resolve().parent.parent
WEB = ROOT / 'web'
CHARTJS = pathlib.Path(os.environ.get('CHARTJS_LOCAL', '/tmp/cj/node_modules/chart.js/dist/chart.umd.js'))
OUT = ROOT / 'tests' / 'out'; OUT.mkdir(exist_ok=True)

def free_port():
    s = socket.socket(); s.bind(('127.0.0.1', 0)); p = s.getsockname()[1]; s.close(); return p

def pin(page, container, value):
    for i, ch in enumerate(value):
        page.locator(f'{container} input').nth(i).fill(ch)

def login(page, mail, p):
    # Se escribe el PIN como una persona (clic en la primera casilla y teclear): las casillas avanzan solas.
    page.fill('#mail', mail); page.locator('#lpin input').nth(0).click(); page.keyboard.type(p); page.click('#lbtn')

def main():
    port = free_port()
    srv = subprocess.Popen([sys.executable, '-m', 'http.server', str(port), '--bind', '127.0.0.1'], cwd=WEB, stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    time.sleep(0.8)
    base = f'http://127.0.0.1:{port}/index.html'
    results = []
    def step(name):
        results.append(name); print('  ok  ', name)
    errors = []
    try:
        with sync_playwright() as pw:
            br = pw.chromium.launch()
            ctx = br.new_context(viewport={'width': 1400, 'height': 1000}, service_workers='block')
            # config.js real apunta a la planilla: el test fuerza el modo mock
            ctx.route(re.compile(r'.*/js/config\.js$'), lambda r: r.fulfill(body="window.APP_CONFIG={API_URL:'mock'};", content_type='application/javascript'))
            # permite simular una caída de red solo en `resume` (bandera en localStorage)
            ctx.add_init_script("""Object.defineProperty(window,'MOCK_API',{configurable:true,set(v){const h=v.handle;v.handle=async r=>{if(r.action==='resume'&&localStorage.getItem('x_net')==='1')return {ok:false,error:'No se pudo conectar con el servidor. Revisa tu conexión a internet.',code:'NET'};return h.call(v,r)};Object.defineProperty(window,'MOCK_API',{value:v,writable:true,configurable:true})}})""")
            ctx.route(re.compile(r'https://cdnjs\.cloudflare\.com/.*chart.*\.js'), lambda r: r.fulfill(path=str(CHARTJS), content_type='application/javascript'))
            ctx.route(re.compile(r'https://fonts\.(googleapis|gstatic)\.com/.*'), lambda r: r.fulfill(status=200, body='', content_type='text/css'))
            page = ctx.new_page()
            page.on('pageerror', lambda e: errors.append('pageerror: ' + str(e)))
            page.on('console', lambda m: errors.append('console.error: ' + m.text) if m.type == 'error' else None)
            page.goto(base)

            # --- login: error con PIN malo, luego ADMIN ---
            login(page, 'andrea@ejemplo.cl', '9999')
            expect(page.locator('#lerr')).to_have_text('Correo o PIN incorrecto'); step('login con PIN malo muestra error genérico')

            # --- solicitud de acceso ---
            MSG = 'Si el correo no estaba registrado, tu solicitud quedó enviada. Andrea te avisará cuando esté aprobada.'
            def solicitar(mail, nombre, p1, p2):
                page.fill('#rmail', mail); page.fill('#rname', nombre); pin(page, '#rpin1', p1); pin(page, '#rpin2', p2); page.click('#rbtn')
            page.click('#lreq'); expect(page.locator('#rform')).to_be_visible(); expect(page.locator('#lform')).to_be_hidden()
            solicitar('nueva2@ejemplo.cl', 'Nueva Persona', '4321', '4322')
            expect(page.locator('#rerr')).to_have_text('Los dos PIN no coinciden.'); step('solicitud: los PIN deben coincidir')
            pin(page, '#rpin2', '4321'); page.click('#rbtn')
            expect(page.locator('#rok')).to_have_text(MSG); expect(page.locator('#rfields')).to_be_hidden(); step('solicitud de acceso enviada')
            page.click('#rback'); page.click('#lreq')
            solicitar('andrea@ejemplo.cl', 'Intrusa', '0000', '0000')   # correo que ya existe
            expect(page.locator('#rok')).to_have_text(MSG); step('correo existente: mismo mensaje (no se revela quién existe)')
            page.click('#rback'); page.click('#lreq')
            for _ in range(2): solicitar('rate@ejemplo.cl', 'R', '1111', '1111'); expect(page.locator('#rok')).to_have_text(MSG); page.click('#rback'); page.click('#lreq')
            solicitar('rate@ejemplo.cl', 'R', '1111', '1111'); expect(page.locator('#rok')).to_have_text(MSG); page.click('#rback'); page.click('#lreq')
            solicitar('rate@ejemplo.cl', 'R', '1111', '1111')
            expect(page.locator('#rerr')).to_contain_text('demasiadas solicitudes'); step('límite anti-abuso: la 4.ª solicitud del mismo correo en una hora se rechaza')
            page.click('#rback')
            login(page, 'nueva2@ejemplo.cl', '4321'); expect(page.locator('#lerr')).to_have_text('Tu solicitud está pendiente de aprobación')
            login(page, 'nueva2@ejemplo.cl', '0000'); expect(page.locator('#lerr')).to_have_text('Correo o PIN incorrecto')
            login(page, 'inexistente@ejemplo.cl', '4321'); expect(page.locator('#lerr')).to_have_text('Correo o PIN incorrecto')
            expect(page.locator('#app')).to_be_hidden(); step('login pendiente: solo dice "pendiente" con el PIN correcto; si no, mensaje genérico')

            login(page, 'andrea@ejemplo.cl', '1234')
            expect(page.locator('#app')).to_be_visible(); expect(page.locator('#urole')).to_have_text('ADMIN')
            expect(page.locator('#navConf')).to_be_visible(); step('login ADMIN y pestaña Configuración visible')
            expect(page.locator('#navBadge')).to_have_text('3'); step('contador de solicitudes pendientes en la pestaña Configuración')

            # --- dashboard ---
            expect(page.locator('#kpis .kpi')).to_have_count(5)
            charts = page.evaluate("Object.keys(Chart.instances).length"); assert charts == 10, charts
            labels = page.evaluate("Chart.getChart('ch1').data.labels")
            assert labels == ['ene','feb','mar','abr','may','jun','jul','ago','sep','oct','nov','dic'], labels  # año actual: 12 meses, incluso vacíos
            page.select_option('#fA', '')
            labels = page.evaluate("Chart.getChart('ch1').data.labels")
            assert labels[0] == 'ene 25' and labels[-1] == 'nov 26' or labels[-1].endswith('26'), labels
            assert len(labels) >= 20, labels
            col = page.evaluate("Chart.getChart('ch5').data.datasets[0].backgroundColor")
            assert '#FF783F' in col or '#381245' in col, col
            page.screenshot(path=str(OUT / 'dashboard.png'), full_page=True)
            step('dashboard: 5 KPIs, 10 gráficos, eje de meses con "Todos" y colores')
            page.select_option('#fA', '2026')

            # --- Registros ---
            page.click('nav button[data-v=reg]')
            n0 = page.locator('#tb tr').count(); assert n0 > 10, n0
            expect(page.locator('#tb tr').first.locator('button[data-act=edit]')).to_be_visible()
            expect(page.locator('#tb tr').first.locator('button[data-act=del]')).to_be_visible()
            step('Registros: ADMIN ve botones Editar y Borrar')

            # --- Nuevo registro (con autocompletado sin tildes) ---
            page.click('nav button[data-v=nuevo]')
            page.fill('#nF', '2026-11-20'); page.fill('#nH', '14:30')
            page.type('#nI', 'nunoa', delay=20)  # "Instituto Ñandú" no coincide con 'nunoa'; probamos 'nandu'
            page.fill('#nI', ''); page.type('#nI', 'nandu prueba', delay=20)
            expect(page.locator('#ac [data-i]').first).to_contain_text('Ñandú'); step('autocompletado: "nandu prueba" encuentra "Ñandú de Prueba"')
            page.locator('#ac [data-i]').first.dispatch_event('mousedown')
            assert 'Ñandú' in page.input_value('#nI')
            page.select_option('#nTG', 'Colegio Municipal'); page.select_option('#nCS', 'Prensa')
            page.fill('#nA', '33'); page.fill('#nP', '2'); page.select_option('#nE', 'COMPLETADO')
            page.locator('#nGu .chip', has_text='AA').click(); page.locator('#nGu .chip', has_text='BB').click()
            # máximo 4 guías
            for g in ['CC', 'DD', 'EE']: page.locator('#nGu .chip', has_text=g).click()
            assert page.locator('#nGu .chip.on').count() == 4
            expect(page.locator('#nerr')).to_have_text('Máximo 4 guías por visita.'); step('máximo 4 guías')
            page.locator('#nGu .chip', has_text='EE').click(); page.locator('#nGu .chip', has_text='DD').click()
            page.fill('#nA', '-3'); page.click('#btnGuardar')
            expect(page.locator('#nerr')).to_contain_text('números enteros'); step('validación de números negativos en el formulario')
            page.fill('#nA', '33'); page.click('#btnGuardar')
            expect(page.locator('#flash')).to_have_text('Registro guardado.'); step('agregar registro')
            page.click('nav button[data-v=reg]'); page.fill('#q', 'nandu')
            row = page.locator('#tb tr', has_text='20-11-2026'); expect(row).to_have_count(1)
            expect(row).to_contain_text('14:30'); expect(row).to_contain_text('AA, BB, CC'); step('el registro aparece en la tabla con fecha dd-mm-aaaa')

            # --- Editar ---
            row.locator('button[data-act=edit]').click()
            expect(page.locator('#ftitle')).to_have_text('Editar registro')
            assert page.input_value('#nA') == '33' and page.input_value('#nH') == '14:30' and page.input_value('#nTG') == 'Colegio Municipal'
            assert page.locator('#nGu .chip.on').count() == 3
            page.fill('#nA', '41'); page.select_option('#nE', 'CANCELADO'); page.click('#btnGuardar')
            expect(page.locator('#flash')).to_have_text('Registro actualizado.')
            row = page.locator('#tb tr', has_text='20-11-2026'); expect(row).to_contain_text('41'); expect(row).to_contain_text('CANCELADO')
            step('editar registro (formulario precargado)')

            # --- Borrar con modal ---
            row.locator('button[data-act=del]').click()
            expect(page.locator('#mt')).to_have_text('Borrar registro')
            page.click('#mcancel'); expect(page.locator('#tb tr', has_text='20-11-2026')).to_have_count(1)
            row.locator('button[data-act=del]').click(); page.click('#mok')
            expect(page.locator('#tb tr', has_text='20-11-2026')).to_have_count(0)
            expect(page.locator('#flash')).to_have_text('Registro borrado.'); step('borrar registro con modal de confirmación (cancelar y confirmar)')

            # --- Configuración: listas ---
            page.click('nav button[data-v=conf]')
            tipo = page.locator('.cfc', has=page.locator('h3', has_text='Tipo de visita')).first
            tipo.locator('[data-add=tipo]').fill('Visita Especial'); tipo.locator('button[data-a=add]').click()
            expect(page.locator('#dirty')).to_have_text('Hay cambios sin guardar.')
            # renombrar guía AA -> AX
            gcard = page.locator('.cfc', has=page.locator('h3', has_text='Guías')).first
            inp = gcard.locator('input[data-k=guia][data-i="0"]'); inp.fill('AX'); inp.dispatch_event('change')
            page.click('#btnSaveLists'); expect(page.locator('#mt')).to_have_text('Guardar cambios en las listas')
            pin(page, '#apin', '0000'); page.click('#mok'); expect(page.locator('#merr')).to_have_text('PIN incorrecto')
            pin(page, '#apin', '1234'); page.click('#mok'); expect(page.locator('#flash')).to_have_text('Listas guardadas.')
            assert 'Visita Especial' in page.locator('#nT').inner_text(); assert 'AX' in page.locator('#nGu').inner_text()
            page.click('nav button[data-v=reg]'); page.fill('#q', 'AX')
            assert page.locator('#tb tr').count() > 0
            page.fill('#q', 'AA'); assert page.locator('#tb tr').count() == 0
            step('listas: agregar y renombrar con PIN (propaga el renombre a los registros)')

            # --- Solicitudes pendientes: aprobar y rechazar ---
            page.click('nav button[data-v=conf]'); expect(page.locator('#pb tr')).to_have_count(3)
            page.locator('#pb tr', has_text='nueva2@ejemplo.cl').locator('button[data-act=papr]').click()
            pin(page, '#apin', '0000'); page.click('#mok'); expect(page.locator('#merr')).to_have_text('PIN incorrecto')
            pin(page, '#apin', '1234'); page.click('#mok'); expect(page.locator('#pb tr')).to_have_count(2)
            expect(page.locator('#ub tr', has_text='nueva2@ejemplo.cl')).to_have_count(1); expect(page.locator('#navBadge')).to_have_text('2'); step('aprobar solicitud desde la app (con PIN de aprobación)')
            page.locator('#pb tr', has_text='pendiente@ejemplo.cl').locator('button[data-act=prej]').click(); pin(page, '#apin', '1234'); page.click('#mok')
            expect(page.locator('#pb tr', has_text='pendiente@ejemplo.cl')).to_have_count(0); step('rechazar solicitud')
            page.locator('#pb tr', has_text='rate@ejemplo.cl').locator('button[data-act=prej]').click(); pin(page, '#apin', '1234'); page.click('#mok')
            expect(page.locator('#pendCard')).to_be_hidden(); expect(page.locator('#navBadge')).to_be_hidden()

            # --- Usuarios ---
            page.click('#btnNewUser')
            page.fill('#uc', 'nuevo@ejemplo.cl'); page.fill('#un', 'Persona Nueva'); page.fill('#up', '5555')
            pin(page, '#apin', '1234'); page.click('#mok')
            expect(page.locator('#ub tr', has_text='nuevo@ejemplo.cl')).to_have_count(1); step('crear usuario con PIN inicial y aprobación')
            page.click('#btnNewUser'); page.fill('#uc', 'nuevo@ejemplo.cl'); page.fill('#un', 'Dup'); page.fill('#up', '1212'); pin(page, '#apin', '1234'); page.click('#mok')
            expect(page.locator('#merr')).to_have_text('Ese correo ya existe'); page.click('#mcancel')
            # no se puede quitar al único admin
            page.locator('#ub tr', has_text='andrea@ejemplo.cl').locator('button[data-act=udel]').click(); pin(page, '#apin', '1234'); page.click('#mok')
            expect(page.locator('#merr')).to_have_text('No puedes quitarte a ti mismo'); page.click('#mcancel'); step('reglas: correo único y no quitarse a sí mismo')

            # --- Salir y entrar como USUARIO ---
            page.click('#btnSalir'); expect(page.locator('#login')).to_be_visible()
            login(page, 'guia@ejemplo.cl', '1111')
            expect(page.locator('#urole')).to_have_text('USUARIO'); expect(page.locator('#navConf')).to_be_hidden()
            page.click('nav button[data-v=reg]'); assert page.locator('#tb tr').count() > 5
            assert page.locator('button[data-act=edit], button[data-act=del]').count() == 0
            assert not page.locator('th.admin-col').is_visible()
            step('USUARIO: sin Configuración ni botones de edición')
            page.click('nav button[data-v=nuevo]'); page.fill('#nA', '10'); page.fill('#nI', 'Colegio Ejemplo Norte'); page.click('#btnGuardar')
            expect(page.locator('#flash')).to_have_text('Registro guardado.'); step('USUARIO puede agregar registros')
            # el servidor (mock) también rechaza acciones de admin con token de USUARIO
            r = page.evaluate("API.call('deleteRecord',{id:'mock-001'}).then(()=>'ok',e=>e.message)")
            assert r == 'No tienes permiso para hacer esto.', r; step('el servidor rechaza borrar con rol USUARIO')
            page.click('#btnSalir')

            # --- USUARIO no accede a Configuración por hash, consola ni API ---
            login(page, 'nueva2@ejemplo.cl', '4321'); expect(page.locator('#urole')).to_have_text('USUARIO'); step('la persona aprobada inicia sesión con el PIN que eligió')
            page.evaluate("location.hash='#conf'"); page.wait_for_timeout(150)
            expect(page.locator('#v-conf')).to_be_hidden(); expect(page.locator('#navConf')).to_be_hidden(); expect(page.locator('#navBadge')).to_be_hidden()
            res = page.evaluate('''Promise.all([['saveLists',{listas:{},approvalPin:'4321'}],['saveUser',{correo:'x@y.cl',nombre:'X',rol:'ADMIN',activo:true,crear:true,pin:'1111',approvalPin:'4321'}],['approveRequest',{correo:'a@b.cl',approvalPin:'4321'}],['deleteRecord',{id:'mock-001'}]].map(([a,d])=>API.call(a,d).then(()=>'ok',e=>e.message)))''')
            assert res == ['No tienes permiso para hacer esto.'] * 4, res
            d = page.evaluate("API.call('getData')"); assert 'usuarios' not in d and 'solicitudes' not in d
            step('USUARIO: sin Configuración (hash, DOM) y el servidor rechaza listas, usuarios, solicitudes y borrado')
            page.click('#btnSalir')

            # --- Usuario creado puede entrar con su PIN ---
            login(page, 'nuevo@ejemplo.cl', '5555'); expect(page.locator('#urole')).to_have_text('USUARIO'); step('el usuario recién creado inicia sesión con su PIN')
            page.click('#btnSalir')

            # --- Recordar el ingreso en este dispositivo ---
            assert page.is_checked('#lrem'); assert page.input_value('#mail') == 'nuevo@ejemplo.cl'  # el correo quedó precargado
            login(page, 'andrea@ejemplo.cl', '1234'); expect(page.locator('#app')).to_be_visible()
            assert page.evaluate("localStorage.getItem('mij_dev')"); assert page.evaluate("localStorage.getItem('mij_email')") == 'andrea@ejemplo.cl'
            page.reload(wait_until='domcontentloaded')
            assert not page.locator('#login').is_visible()  # sin flash del formulario
            expect(page.locator('#app')).to_be_visible(); expect(page.locator('#urole')).to_have_text('ADMIN'); assert not page.locator('#login').is_visible()
            step('recordarme: al recargar entra directo, sin formulario')
            page.click('#btnSalir'); expect(page.locator('#login')).to_be_visible(); assert page.evaluate("localStorage.getItem('mij_dev')") is None
            page.reload(); expect(page.locator('#login')).to_be_visible(); assert page.input_value('#mail') == 'andrea@ejemplo.cl'; expect(page.locator('#app')).to_be_hidden()
            step('Salir borra el dispositivo; al recargar sale el formulario con el correo precargado')
            page.uncheck('#lrem'); login(page, 'andrea@ejemplo.cl', '1234'); expect(page.locator('#app')).to_be_visible()
            assert page.evaluate("localStorage.getItem('mij_dev')") is None
            page.reload(); expect(page.locator('#login')).to_be_visible(); assert page.input_value('#mail') == 'andrea@ejemplo.cl'
            step('sin la casilla: al recargar pide el PIN otra vez (correo precargado)')
            page.check('#lrem'); login(page, 'andrea@ejemplo.cl', '1234'); expect(page.locator('#app')).to_be_visible()
            page.evaluate("localStorage.setItem('x_net','1')"); page.reload()
            expect(page.locator('#sretry')).to_be_visible(); expect(page.locator('#smsg')).to_contain_text('No se pudo conectar')
            assert page.evaluate("localStorage.getItem('mij_dev')"); expect(page.locator('#login')).to_be_hidden()
            page.evaluate("localStorage.removeItem('x_net')"); page.click('#sretry'); expect(page.locator('#app')).to_be_visible()
            step('sin red: pantalla con Reintentar (no borra el token) y luego entra')
            page.evaluate("localStorage.setItem('mij_dev','f'.repeat(64))"); page.reload()
            expect(page.locator('#login')).to_be_visible(); assert page.evaluate("localStorage.getItem('mij_dev')") is None
            step('token inválido o vencido (RELOGIN): se borra y muestra el formulario')

            # --- Escape de HTML: texto malicioso en institución ---
            login(page, 'andrea@ejemplo.cl', '1234'); page.click('nav button[data-v=nuevo]')
            page.fill('#nI', '<img src=x onerror="window.__xss=1">Colegio'); page.fill('#nF', '2026-10-10'); page.click('#btnGuardar')
            page.click('nav button[data-v=reg]'); page.fill('#q', 'colegio'); page.wait_for_timeout(200)
            assert page.evaluate('window.__xss') is None; assert page.locator('#tb img').count() == 0; step('texto con HTML se muestra escapado (sin ejecutar)')
            page.click('nav button[data-v=nuevo]'); page.type('#nI', 'img src', delay=10)
            assert page.locator('#ac img').count() == 0
            page.set_viewport_size({'width': 390, 'height': 800}); page.click('nav button[data-v=dash]'); page.wait_for_timeout(300)
            page.screenshot(path=str(OUT / 'movil.png')); step('vista móvil carga sin errores')
            br.close()
    finally:
        srv.terminate()
    bad = [e for e in errors if 'favicon' not in e and 'ERR_' not in e and 'Failed to load resource' not in e]
    if bad:
        print('Errores de consola/página:'); [print('  ', b) for b in bad]; sys.exit(1)
    print(f'\n{len(results)} pasos pasaron.')

if __name__ == '__main__':
    main()
