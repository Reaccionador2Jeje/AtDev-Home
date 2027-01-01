# AtDev Home

Tecnología para toda la familia. Un portal web en español, ligero y clásico, con HTML, CSS y JavaScript nativos, sin CLI para las familias ni dependencias de frontend.

## Versión 0.6.2

Incluye una edición local híbrida PHP + SQLite, detección opcional de la red local para Windows y Linux, y el asistente de IA habilitado. Conserva las correcciones de los formularios de familia y del asistente.

- Dirección opcional del hogar y ficha privada de red, exclusivos del administrador. Datos cifrados con AES-256-GCM y clave de servidor. No se almacenan contraseñas del router ni se envían datos a IA.
- Portal local del router mediante una IP privada IPv4 introducida manualmente, estimación básica de conexión y registro manual de mediciones. El detector opcional lee vecinos locales y puede actualizar la lista con autorización. No cambia el router.
- Inicio y vista general, calendario mensual, tareas y lista de compras.
- Registro de ingresos/gastos (CLP), saldo mensual, despensa con vencimientos, recetas, menú por fecha y notas.
- Inventario manual de dispositivos y habitaciones (no control domótico).
- Hogares privados y compartidos, invitaciones de un solo uso por 24 h, administrador y miembros.
- Inicio de sesión central con AtDev Accounts mediante OAuth 2.0/OIDC, PKCE S256, state y nonce; sesiones HttpOnly con duración máxima de una hora.
- Asistente doméstico opcional con Cloudflare Workers AI, sujeto a consentimiento y límites de uso. No recibe datos familiares automáticamente.
- Exportación de registros, modo de prueba local sin cuenta, vistas para teléfono y computador.

## Probar sin cuenta (sin backend)

Abre la carpeta `public` con cualquier servidor HTTP estático. Por ejemplo, para quien desarrolla:

```sh
python3 -m http.server 8765 --directory public
```

Visita http://localhost:8765 y pulsa **Probar sin cuenta**. Los cambios se guardan únicamente en localStorage del navegador; no se comparten ni se importan a una cuenta. No pongas datos privados en el modo de prueba. La familia usa solamente la página, sin comandos.

## Despliegue en Cloudflare Workers

El Worker sirve tanto el sitio como la API, con el mismo origen. No requiere VPS ni un computador encendido permanentemente. La instancia oficial está publicada en [AtDev Home](https://atdev-home.cristopheriguaran-7.workers.dev/). D1 y Accounts están configurados en producción. No se incluyen credenciales. Las instrucciones siguientes sirven para mantener el despliegue o crear otro independiente.

1. Instala Node.js 24 y ejecuta `npm install`, `npx wrangler login`.
2. Para otra instancia, crea otro almacenamiento (la instancia oficial ya existe): `npx wrangler d1 create atdev-home`. Copia el UUID real a `database_id` en `wrangler.toml`.
3. Para desarrollo, ejecuta `npm run db:local` y `npm run dev`. El modo de prueba no requiere OAuth. No uses datos privados en la base de desarrollo.
4. En una instalación diferente, ajusta `APP_ORIGIN` a la URL HTTPS exacta de Home, sin barra final, y conserva `ACCOUNTS_ISSUER` si usas el Worker oficial de AtDev Accounts.
5. Registra el cliente OIDC si creas otra instancia (ver abajo), configura un secreto de 32 bytes en formato base64url sin padding con `npx wrangler secret put HOME_PRIVATE_KEY` y conserva el mismo secreto en siguientes despliegues. La pérdida de la clave impide descifrar fichas existentes. En producción oficial ya está configurado. Ejecuta `npm run db:remote` y `npm run deploy`.
6. Abre `/api/health` y comprueba acceso, creación de dos hogares, aislamiento, invitación, cierre de sesión y expiración.
7. Revisa los términos, cuotas y costes de Workers AI. La instancia oficial tiene `AI_ENABLED=true`; puedes desactivarlo y redesplegar. Tiene límite inicial de 10 preguntas por usuario y 30 globales por día UTC; no es garantía de gratuidad. Revisa y ajusta estos valores conforme al presupuesto. Puedes retirar la sección `[ai]` si no usarás IA.

### Registrar AtDev Accounts

El proveedor implementa los endpoints `/oauth/authorize`, `/oauth/token`, `/oauth/userinfo` y `/.well-known/jwks.json`. Este proyecto usa el flujo de código, un backend del mismo origen y únicamente los scopes `openid profile`. No pide correo ni ejecuta peticiones OAuth desde JavaScript del navegador.

En el servidor AtDev Accounts, un administrador registra **un cliente público** con estos valores (reemplaza la URL con la URL real):

```json
{
  "client_id": "atdev-home",
  "name": "AtDev Home",
  "redirect_uris": ["https://atdev-home.cristopheriguaran-7.workers.dev/auth/callback"],
  "scopes": ["openid", "profile"],
  "public": true
}
```

Usa el mecanismo protegido `SEED_CLIENTS` o la API administrativa según la documentación de [AtDev Accounts](https://github.com/Reaccionador2Jeje/atdev-accounts). Para pruebas OAuth locales, registra también `http://localhost:8787/auth/callback` (solo en el cliente de desarrollo). Si la administración genera un client ID distinto, configura ese valor en Home. No coloques secretos de administrador en este repositorio. El cliente público atdev-home se registró en la base de datos de producción de AtDev Accounts con la URL oficial; los demás clientes no se modificaron. No es necesario registrarlo de nuevo en producción.

### Seguridad y funcionamiento

La cookie no contiene el token del proveedor; Home valida firma RS256, issuer, audiencia, expiración y nonce del ID token, consulta UserInfo, comprueba que coincida el subject y crea una sesión local opaca con hash en D1. La sesión no dura más que el acceso del proveedor ni más de una hora; no hay refresh token. El cierre de sesión es local a Home, no cierra sesión en Accounts. Cambios o revocaciones en Accounts después del login pueden tardar hasta que expire la sesión local.

Las operaciones de escritura requieren origen idéntico y todas las rutas de datos verifican pertenencia al hogar. Solamente un administrador invita o quita miembros. Los usuarios con acceso al hogar pueden editar todos sus registros, incluyendo economía y notas; no hay permisos por herramienta. Las invitaciones son códigos aleatorios, se guardan con hash y son de un uso. Los registros se editan con comprobación de versión y el botón Actualizar sincroniza los cambios. Se establecen límites de registros e invitaciones. Los datos de la ficha privada se almacenan cifrados en D1. No son cifrado de extremo a extremo: el Worker autorizado puede descifrarlos. Solo el administrador del hogar puede acceder, modificar o borrar esta ficha. No se adjunta en exportaciones ni consultas del asistente. No hay notificaciones push, control de dispositivos, cifrado de extremo a extremo ni sincronización sin conexión en la versión inicial. No usar para información crítica; antes de ofrecer el servicio al público, revisar privacidad, eliminación de cuentas, mecanismos de soporte, seguridad, copias y cuotas.

## Pruebas

```sh
npm run check
npm test
```

Las pruebas usan SQLite de Node como sustituto local de la interfaz D1 y cubren validación, autorización, invitaciones, conflictos, límites de IA, firma OIDC, callback completo simulado, validación de IP privada, cifrado y permisos de la ficha. GitHub Actions también ejecuta una prueba de navegador con Chromium para el sitio local. Se comprobó el endpoint /api/health y la redirección de OAuth al portal real. La prueba con un usuario real requiere que la persona inicie sesión; no se utilizaron credenciales de prueba en producción. Workers AI está habilitado.

## Estructura

- `public/`: HTML, CSS, modelos de validación e interfaz web.
- `src/worker.js`: API, OAuth, sesiones, hogares, miembros y asistente.
- `migrations/`: esquema D1.
- `tests/`: pruebas automáticas de API e interfaz.
- `wrangler.toml`: configuración del despliegue.

Licencia MIT (ver LICENSE).

## 0.3.0 — Detección local y asistente

El administrador del hogar puede descargar el detector opcional para Linux desde
Dirección y red del hogar. Ejecutar `python3 atdev-home-local.py` sin sudo abre
una página en localhost. El detector lee la tabla de vecinos IPv4 del sistema;
con autorización explícita puede actualizarla con un ping por IP de la red privada
directamente conectada (/24 o menor), usando una interfaz física. Requiere
Python 3, iproute2 y, para la actualización, ping. No captura tráfico, MAC ni
credenciales, no controla el router y no conecta a Internet. Su informe JSON se
importa explícitamente en Home. El informe se cifra con la clave privada del servidor y un contexto
autenticado propio del hogar, en una tabla separada de la ficha de dirección.
Solo el administrador accede o elimina dicho informe. La lista es una observación,
no la tabla DHCP oficial ni una garantía de presencia en tiempo real.

Para TP-Link, abrir la interfaz local desde la IP detectada o guardada para
consultar la lista oficial, según modelo. No se automatizan credenciales.

Workers AI está habilitado mediante `AI_ENABLED=true` y el binding AI, con
un máximo de 10 consultas/día por cuenta y 30/día en Home, compartiendo la
cuota de Cloudflare con el resto de proyectos de la cuenta. No se cambia de plan.
El asistente recibe únicamente el texto explícito de la consulta con consentimiento.


## 0.3.1 — Windows

En Windows 10 y 11, descarga `public/downloads/atdev-home-windows.cmd` desde
Dirección y red del hogar y ábrelo con doble clic. Utiliza Windows PowerShell 5.1
y Windows Forms integrados en el sistema, no Python ni permisos de administrador.
Elige lectura pasiva o actualización explícitamente autorizada; guarda el JSON
con el selector de archivos e impórtalo en Home. Solo inspecciona la interfaz
física conectada a una red privada IPv4; rechaza ambigüedad entre interfaces,
rutas superpuestas o redes mayores de /24 en el modo de búsqueda. No cambia la
configuración de PowerShell, el firewall ni el router.

El código revisable está en `tools/windows-detector.ps1`. Regenera el lanzador
con `python3 tools/build-windows-detector.py`. El comando de autoprueba
`powershell -NoProfile -File tools/windows-detector.ps1 -SelfTest` no genera
tráfico de red. Si una política o protección de Windows bloquea el archivo,
consulta al administrador del equipo en vez de desactivar la protección.

## 0.4.0 — Edición híbrida PHP

La [edición PHP](php/README.md) cuenta con una interfaz renderizada en servidor, almacenamiento SQLite local cifrado, nueve módulos, importación y exportación y detección importada. Conserva el despliegue Cloudflare tal como está: Accounts, D1 y Workers AI continúan siendo los servicios en línea. El almacenamiento PHP es independiente y no se sincroniza automáticamente.

## 0.4.1 — Asistente accesible sin cuenta

El acceso de invitado se controla con `AI_GUEST_ENABLED=true`: hasta 2 consultas diarias por conexión y 6 para el conjunto de invitados (incluidas en el límite combinado de 30 por día UTC), con consentimiento. El contador utiliza un HMAC con clave derivada y rotación diaria; no registra IP originales ni texto de la consulta. La pantalla distingue conexión, sesión y habilitación del modelo. El inicio de sesión desde el asistente vuelve directamente a él. Los registros del hogar nunca se envían a Workers AI.

## 0.4.2 — Compatibilidad de respuestas de Workers AI

El servidor procesa tanto la respuesta clásica como el formato OpenAI de opciones de chat, incluso dentro del sobre JSON de la API. Los diagnósticos registran únicamente categorías de errores, sin el texto de la consulta ni la respuesta.

## 0.4.3 — Migración del modelo de IA

Llama 4 Scout es el modelo predeterminado, con IBM Granite 4 Micro como respaldo para errores de disponibilidad del modelo. Cada intento cuenta dentro del cupo global.

## 0.5.0 — Organizador rápido

Prepara tareas y compras iniciales, repite compras anteriores, genera un menú de siete almuerzos a partir de recetas propias o sugerencias y crea tareas para revisar vencimientos. Extrae ingredientes anotados del menú. También interpreta entradas breves y recupera exportaciones JSON por lotes de hasta 40 registros, con vista previa y guardado explícito. No inventa transacciones, aparatos ni cantidades de despensa. El análisis se realiza en el navegador, sin enviar los datos a Workers AI. Los registros seleccionados se guardan en una operación atómica autenticada o localmente en el modo de prueba.

## 0.5.1 — AtDev Accounts en Workers

Home redirige al proveedor OIDC oficial https://atdev-accounts.cristopheriguaran-7.workers.dev. Ambos runtimes de Accounts comparten la misma identidad de firma RSA y base de cuentas; únicamente el nuevo emisor oficial puede reutilizar un identificador local existente del emisor anterior con el mismo subject, después de verificar firma, audiencia, nonce y UserInfo. Así se conservan hogares, miembros y sesiones locales sin copiar datos o duplicar cuentas. No se cambia el registro de otros clientes OAuth.

## 0.6.2 — Transferencia de administración

En Mi familia, el administrador puede pulsar Hacer administrador junto al nombre de un miembro con AtDev Accounts. El cambio requiere confirmación, es atómico y conserva los registros y perfiles. La persona anterior pasa a ser miembro sin acceso a la ficha privada. Los perfiles con PIN no pueden recibir el cargo.

## 0.6.1 — Reparación del acceso OAuth

- Conexión interna entre Home y Accounts mediante Service Binding de Workers.
- Cookies independientes por intento, hasta 30 minutos para completar el acceso.
- Diagnósticos de OAuth sin registrar credenciales, códigos, tokens, ni datos personales.
- Se conservan PKCE, state, nonce, firma OIDC y hogares existentes.

## 0.6.0 — Perfiles familiares con PIN

El administrador con AtDev Accounts genera un enlace privado que caduca en 24 horas si no se activa. La persona invitada elige nombre y PIN de 6–8 dígitos; el enlace activado se reutiliza para futuros ingresos, junto con su PIN. Los perfiles solo son miembros del hogar invitado: no pueden crear otros hogares, invitar ni consultar la ficha privada. PIN protegido con PBKDF2-SHA256 (100.000 iteraciones), salt aleatorio y secreto de servidor derivado; cinco intentos por ventana de 15 minutos. Sesiones opacas HttpOnly de hasta siete días y revocación o restablecimiento por el administrador. El enlace y el PIN no se registran ni se envían al asistente. Aplica la migración 0005 antes del despliegue.
