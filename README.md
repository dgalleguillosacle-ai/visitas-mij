# Visitas MIJ

App para registrar y revisar las visitas al Museo Judío de Chile. Funciona en computador, Android e iPhone, y guarda los datos en la planilla de Google del Museo.

Tiene dos partes:

- `web/`: la página de la app (se publica en internet y se instala como una aplicación).
- `apps-script/`: el programa que conecta la app con la planilla (se pega dentro de la planilla).

Mientras no hagas los pasos de abajo, la app funciona en **modo de prueba** con datos inventados (nada se guarda). Para probarla: abre `web/index.html` desde un servidor local (`cd web && python3 -m http.server`) y entra con `andrea@ejemplo.cl` / PIN `1234` (ADMIN) o `guia@ejemplo.cl` / PIN `1111` (USUARIO).

## Paso 1. Instalar el programa en la planilla

Hazlo con la cuenta **info@mij.cl**, en la planilla del Museo.

1. Abre la planilla. Menú **Extensiones > Apps Script**.
2. En el archivo `Código.gs` que aparece, borra todo y pega el contenido de `apps-script/Code.gs`.
3. Menú de la izquierda: **Configuración del proyecto** (rueda dentada) y marca **Mostrar el archivo de manifiesto appsscript.json**. Vuelve a **Editor**, abre `appsscript.json`, borra todo y pega el contenido de `apps-script/appsscript.json`. Guarda.
4. Vuelve a la planilla y recárgala (F5). Aparece el menú **App Visitas**.
5. **App Visitas > Instalar / reparar columnas**. Google pedirá permisos la primera vez: elige la cuenta y acepta. Esto agrega las columnas ID, CREADO POR y CREADO EL, y le pone un ID a las filas que ya existen. También prepara la hoja USUARIOS (columna SOLICITADO EL, lista desplegable de ROL y casilla en ACTIVO). Puedes repetirlo cuando quieras, no pierde datos.
6. **App Visitas > Crear o restablecer ADMIN**: escribe tu correo, tu nombre y un PIN de 4 números. Con esto puedes entrar a la app y crear a los demás usuarios desde Configuración.
7. En Apps Script: **Implementar > Nueva implementación**, tipo **Aplicación web**. Configura **Ejecutar como: Yo** y **Quién tiene acceso: Cualquier persona**. Presiona Implementar y copia la **URL de la aplicación web** (termina en `/exec`).

Si más adelante cambias `Code.gs`, hay que publicar de nuevo: **Implementar > Administrar implementaciones > editar (lápiz) > Versión: Nueva versión**. La URL no cambia.

## Solicitudes de acceso (usuarios nuevos)

Cualquier persona puede pedir acceso desde la pantalla de ingreso, con el enlace **¿No tienes acceso? Solicítalo**: escribe su correo, su nombre y elige un PIN de 4 números (lo repite para confirmar). Nadie entra hasta que Andrea lo apruebe.

- La solicitud queda como una fila nueva en la hoja **USUARIOS** con **ROL vacío**, **ACTIVO desactivado (FALSE)** y la fecha en la columna **F SOLICITADO EL**. El PIN se guarda protegido, nunca en claro.
- Para no revelar qué correos ya existen, la respuesta es siempre la misma: «Si el correo no estaba registrado, tu solicitud quedó enviada. Andrea te avisará cuando esté aprobada.» Si el correo ya estaba, no se cambia nada.
- Límite contra abuso: máximo 3 solicitudes por correo por hora y 20 en total por hora.
- Mientras esté pendiente, la persona verá «Tu solicitud está pendiente de aprobación» solo si escribe el PIN correcto. Con cualquier otro dato verá «Correo o PIN incorrecto».

**Aprobar o rechazar, desde la app:** entra como ADMIN, abre **Configuración**. Los pendientes aparecen en **Solicitudes pendientes** (y un número amarillo en la pestaña). **Aprobar** la deja como USUARIO y activa; **Rechazar** borra la solicitud. Ambas piden tu PIN. No se avisa por correo: avísale tú a la persona.

**Aprobar desde la planilla:** en la hoja USUARIOS, en la fila de la persona, elige **USUARIO** (o **ADMIN**) en la columna D y marca la casilla de la columna E. Para rechazar, borra la fila. «Instalar / reparar columnas» deja listas esas dos columnas (lista desplegable y casilla) sin tocar los datos. Solo entra quien tiene ACTIVO marcado y un ROL válido.

## Recordar el ingreso en el dispositivo

En la pantalla de ingreso hay una casilla **Recordarme en este dispositivo** (marcada por defecto). Si queda marcada, la próxima vez que se abra la app entra directo, sin escribir correo ni PIN.

**Qué guarda el dispositivo:** el correo (siempre, para dejarlo escrito en el formulario, aunque se desmarque la casilla) y, si se recuerda, un código aleatorio de 32 bytes. **El PIN nunca se guarda.** En la planilla/Apps Script solo queda un resumen irreversible (SHA-256) de ese código, con el correo, la fecha de vencimiento y una etiqueta del equipo (por ejemplo «Chrome en Windows»), en las propiedades del script con prefijo `dev_`. Un respaldo de esa información no permite entrar.

**Cuánto dura:** 90 días, y se renueva cada vez que se usa. Si pasan 90 días sin abrir la app en ese equipo, vuelve a pedir el PIN. Cada persona puede tener hasta 10 dispositivos recordados; al pasar el límite se descarta el más antiguo.

**Cómo se revoca:**
- **Salir** en la app borra el recuerdo de ese dispositivo.
- Se cierran **todos** los dispositivos de una persona cuando un ADMIN le reinicia el PIN, le quita el acceso, la desactiva (ACTIVO desmarcado), rechaza su solicitud, o se usa **App Visitas > Crear o restablecer ADMIN** con su correo.
- Si desactivas a alguien directamente en la planilla (ACTIVO desmarcado o ROL vacío), el dispositivo deja de servirle la próxima vez que lo use.
- El código vencido se elimina solo.

**Riesgo:** quien tenga el celular o el computador **desbloqueado** y con la app abierta o instalada entra sin PIN. Para equipos compartidos o prestados, desmarca la casilla o usa **Salir**. Si pierdes un equipo, pide a un ADMIN que reinicie tu PIN: eso cierra todos tus dispositivos.

**iPhone:** la app instalada en la pantalla de inicio tiene un almacenamiento propio, separado de Safari. Hay que ingresar una vez **dentro de la app instalada** (con la casilla marcada) para que quede recordada. En Safari privado no se puede recordar el ingreso.

## Paso 2. Conectar la app con la planilla

Abre `web/js/config.js` y reemplaza `'mock'` por la URL copiada:

```js
window.APP_CONFIG = { API_URL: 'https://script.google.com/macros/s/XXXXXXXX/exec' };
```

También falta poner el logo oficial en `web/assets/logo-blanco.svg` (hoy es un archivo vacío de reemplazo) y, si quieres, íconos definitivos en `web/icons/` (192 y 512 px, más `apple-touch-icon.png` de 180 px).

## Paso 3. Publicar en GitHub Pages

1. Sube este repositorio a GitHub.
2. En el repositorio: **Settings > Pages**. En **Source** elige **GitHub Actions** y usa el flujo «Static HTML» publicando la carpeta `web/` (GitHub Pages desde una rama solo ofrece la raíz o `/docs`; si prefieres eso, copia el contenido de `web/` a `docs/`).
3. La app queda en `https://USUARIO.github.io/NOMBRE-DEL-REPO/`.

Todas las rutas de la app son relativas, así que funciona en cualquier subcarpeta sin cambiar código.

## Paso 4. Instalar en los dispositivos

- **PC / Mac (Chrome o Edge):** abre la dirección de la app y haz clic en el ícono de instalar que aparece a la derecha de la barra de direcciones. 
- **Android (Chrome):** menú de los tres puntos > **Agregar a la pantalla de inicio** (o **Instalar aplicación**).
- **iPhone (Safari):** botón **Compartir** > **Agregar a inicio**. Debe hacerse desde Safari.

## Migrar al hosting del Museo

Cuando la app pase de GitHub Pages al sitio del Museo (por ejemplo `museojudio.cl/visitas/`):

1. Sube **el contenido** de la carpeta `web/` (no la carpeta en sí) por SFTP a `public/visitas` del hosting. No hay que cambiar ningún archivo: las rutas son relativas, el manifiesto usa `start_url` y `scope` `./` y el service worker se registra con ruta relativa.
2. El sitio debe abrirse con **HTTPS**. Sin HTTPS no se puede instalar ni funciona el modo sin conexión.
3. **Dispositivos que ya la instalaron desde GitHub Pages:** el ícono instalado desde otra dirección es *otra aplicación* distinta. Hay que desinstalar la antigua (borrar el ícono) e instalar de nuevo desde la dirección nueva. Las personas tendrán que volver a iniciar sesión.
4. Para forzar que los navegadores bajen una versión nueva en cualquier publicación, sube el número `CACHE_VERSION` al comienzo de `web/sw.js`.
5. **El backend de Apps Script no cambia:** la misma URL `/exec` sirve desde cualquier dirección. No hay que volver a implementar nada en la planilla.

## Seguridad: qué protege y qué no

Protege:
- Los PIN no se guardan: en la hoja USUARIOS queda solo un resumen irreversible con sal (`salt:hash`, SHA-256 repetido 1000 veces). El resumen nunca se envía a la app.
- Después de 5 intentos fallidos con un correo, ese correo queda bloqueado 15 minutos. El mensaje de error es el mismo exista o no el correo.
- La sesión dura 6 horas. En cada acción el servidor vuelve a revisar en la hoja que el usuario siga activo y cuál es su rol: ser ADMIN no depende de lo que diga la app.
- Editar y borrar registros (borrar pide solo confirmación en pantalla), cambiar listas, gestionar usuarios y resolver solicitudes de acceso son solo para ADMIN, y el servidor lo exige aunque alguien manipule la app desde el navegador. Cambiar listas, usuarios y solicitudes además exige el PIN del ADMIN, verificado en el servidor. No se puede dejar el sistema sin un ADMIN activo.
- Los textos se limpian y los que empiezan con `=`, `+`, `-` o `@` se guardan como texto para que no se ejecuten como fórmulas. En pantalla todo texto se escapa.
- Las escrituras usan un bloqueo para que dos personas no se pisen.
- No hay datos reales dentro del repositorio.

No protege (hay que saberlo):
- Un PIN de 4 números es débil por naturaleza (10.000 combinaciones). El bloqueo lo hace difícil de adivinar por internet, pero no equivale a una contraseña larga. No lo uses para nada más importante que esta app.
- La dirección `/exec` es pública: cualquiera puede enviarle solicitudes, aunque sin correo y PIN válidos no obtiene datos.
- Quien tenga acceso de edición a la planilla de Google ve y puede cambiar todo, incluida la hoja USUARIOS. Compártela solo con quien corresponda.
- El bloqueo por intentos se guarda en una memoria temporal de Google; si Google la vacía, el contador se reinicia.
- Alguien que mire por encima del hombro o tenga el teléfono desbloqueado puede usar la sesión abierta. Usa **Salir** en equipos compartidos.
- Los datos de visitantes (nombres de instituciones, cantidades) se ven en la app a cualquier usuario con cuenta. La app no guarda documentos ni cédulas.

## Pruebas

```bash
node tests/run.mjs          # funciones puras y backend (Code.gs) sobre una planilla simulada
python3 tests/e2e_mock.py   # recorrido completo en el navegador, modo mock (necesita Playwright)
```

El test del navegador usa Chart.js local (`/tmp/cj/node_modules/chart.js/dist/chart.umd.js`, o la ruta de la variable `CHARTJS_LOCAL`) porque intercepta la descarga desde cdnjs.
