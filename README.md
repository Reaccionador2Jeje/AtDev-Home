# AtDev Home

Tecnología para toda la familia. Un portal web en español, ligero y clásico, con HTML, CSS y JavaScript nativos, sin CLI para las familias ni dependencias de frontend.

## Versión 0.1.0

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

El Worker sirve tanto el sitio como la API, con el mismo origen. No requiere VPS ni un computador encendido permanentemente. El ID de D1 y la URL final todavía deben configurarse; no se incluyen credenciales ni recursos remotos inventados.

1. Instala Node.js 24 y ejecuta `npm install`, `npx wrangler login`.
2. Crea el almacenamiento: `npx wrangler d1 create atdev-home`. Copia el UUID real a `database_id` en `wrangler.toml`.
3. Para desarrollo, ejecuta `npm run db:local` y `npm run dev`. El modo de prueba no requiere OAuth. No uses datos privados en la base de desarrollo.
4. Para producción, ajusta `APP_ORIGIN` a la URL HTTPS exacta de Home, sin barra final, y conserva `ACCOUNTS_ISSUER` si usas el servidor Render de AtDev Accounts.
5. Registra el cliente OIDC (ver abajo), ejecuta `npm run db:remote` y `npm run deploy`.
6. Abre `/api/health` y comprueba acceso, creación de dos hogares, aislamiento, invitación, cierre de sesión y expiración.
7. Solo cuando revises los términos, cuotas y costes de Workers AI, cambia `AI_ENABLED` a `"true"` y redespliega. Tiene límite inicial de 10 preguntas por usuario y 50 globales por día UTC; no es garantía de gratuidad. Revisa y ajusta estos valores conforme al presupuesto. Puedes retirar la sección `[ai]` si no usarás IA.

### Registrar AtDev Accounts

El proveedor implementa los endpoints `/oauth/authorize`, `/oauth/token`, `/oauth/userinfo` y `/.well-known/jwks.json`. Este proyecto usa el flujo de código, un backend del mismo origen y únicamente los scopes `openid profile`. No pide correo ni ejecuta peticiones OAuth desde JavaScript del navegador.

En el servidor AtDev Accounts, un administrador registra **un cliente público** con estos valores (reemplaza la URL con la URL real):

```json
{
  "client_id": "atdev-home",
  "name": "AtDev Home",
  "redirect_uris": ["https://atdev-home.TU-SUBDOMINIO.workers.dev/auth/callback"],
  "scopes": ["openid", "profile"],
  "public": true
}
```

Usa el mecanismo protegido `SEED_CLIENTS` o la API administrativa según la documentación de [AtDev Accounts](https://github.com/Reaccionador2Jeje/atdev-accounts). Para pruebas OAuth locales, registra también `http://localhost:8787/auth/callback` (solo en el cliente de desarrollo). Si la administración genera un client ID distinto, configura ese valor en Home. No coloques secretos de administrador en este repositorio. No se ha cambiado el servicio Accounts ni registrado un cliente remoto desde esta implementación.

### Seguridad y funcionamiento

La cookie no contiene el token del proveedor; Home valida firma RS256, issuer, audiencia, expiración y nonce del ID token, consulta UserInfo, comprueba que coincida el subject y crea una sesión local opaca con hash en D1. La sesión no dura más que el acceso del proveedor ni más de una hora; no hay refresh token. El cierre de sesión es local a Home, no cierra sesión en Accounts. Cambios o revocaciones en Accounts después del login pueden tardar hasta que expire la sesión local.

Las operaciones de escritura requieren origen idéntico y todas las rutas de datos verifican pertenencia al hogar. Solamente un administrador invita o quita miembros. Los usuarios con acceso al hogar pueden editar todos sus registros, incluyendo economía y notas; no hay permisos por herramienta. Las invitaciones son códigos aleatorios, se guardan con hash y son de un uso. Los registros se editan con comprobación de versión y el botón Actualizar sincroniza los cambios. Se establecen límites de registros e invitaciones. No hay notificaciones push, control de dispositivos, cifrado de extremo a extremo ni sincronización sin conexión en la versión inicial. No usar para información crítica; antes de ofrecer el servicio al público, revisar privacidad, eliminación de cuentas, mecanismos de soporte, seguridad, copias y cuotas.

## Pruebas

```sh
npm run check
npm test
```

Las pruebas usan SQLite de Node como sustituto local de la interfaz D1 y cubren validación, autorización, invitaciones, conflictos, límites de IA, firma OIDC y callback completo simulado. GitHub Actions también ejecuta una prueba de navegador con Chromium para el sitio local. La prueba contra D1 real, Accounts real y Workers AI real requiere las configuraciones de producción anteriores.

## Estructura

- `public/`: HTML, CSS, modelos de validación e interfaz web.
- `src/worker.js`: API, OAuth, sesiones, hogares, miembros y asistente.
- `migrations/`: esquema D1.
- `tests/`: pruebas automáticas de API e interfaz.
- `wrangler.toml`: configuración del despliegue.

Licencia MIT (ver LICENSE).
