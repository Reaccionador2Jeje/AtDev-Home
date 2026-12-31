# AtDev Home PHP — edición local 0.4.0

AtDev Home tiene dos ediciones compatibles en el formato de exportación:

* **En línea**: [AtDev Home](https://atdev-home.cristopheriguaran-7.workers.dev/)
  conserva AtDev Accounts, D1, las familias, el asistente Workers AI y los informes existentes.
* **Local PHP**: interfaz HTML renderizada por PHP (sin JavaScript), nueve módulos CRUD, vista general,
  buscador, economía en CLP, importación/exportación JSON e informes de dispositivos.
  Funciona sin Internet con PHP y SQLite. No duplica el proveedor AtDev Accounts: protege
  el administrador local con una contraseña propia, no la contraseña de Accounts.
  Los datos son independientes y no se sincronizan ni se envían automáticamente a la IA.

## Ejecutar en el propio computador

Requiere PHP 8.2+ de 64 bits, PDO SQLite y OpenSSL. Instálalos con el gestor de
paquetes oficial de tu sistema, por ejemplo en Debian/Ubuntu:

```bash
sudo apt install php-cli php-sqlite3
```

Desde la raíz del repositorio:

```bash
php -S 127.0.0.1:8780 -t php/public
```

Abre http://127.0.0.1:8780, establece un nombre de hogar y una contraseña
local de al menos 12 caracteres. No necesitas una cuenta en línea para esta
edición. El servidor integrado es para uso local y desarrollo, nunca público.
Cierra la terminal cuando termines; tus datos permanecen en el disco.

## Docker / CasaOS

En una instalación con Docker y Compose, copia `php/.env.example` a `php/.env`
y genera/introduce un token de instalación largo y aleatorio (no una contraseña
de Accounts). Desde la raíz del repositorio:

```bash
cd php
docker compose up -d --build
```

En el propio servidor abre http://127.0.0.1:8780 y configura el hogar con tu token.
El volumen `home-data` conserva los datos. El mapeo de puertos viene limitado a
loopback. Para acceder desde otros equipos de forma permanente, un administrador
debe instalar un proxy inverso HTTPS de confianza y configurar `HOME_PHP_ORIGIN`
con la URL externa exacta, mantener el backend inaccesible directamente y
restringirlo a la red autorizada. No publiques el servidor integrado en Internet
ni abras el puerto del router. En Apache/Nginx, configura como raíz web únicamente
`php/public`, permite ejecutar PHP y conserva el directorio privado fuera de ella.
El código común de estilos se lee de `public/style.css` en la raíz del repo.

## Datos y seguridad

El directorio `php/storage` (o `HOME_PHP_STORAGE`) contiene el SQLite, sesiones
y una clave persistente de 32 bytes. Registros e informes se cifran con AES-256-GCM;
la clave permanece junto al archivo, por lo que esto no sustituye el cifrado completo
del disco. La contraseña local se verifica mediante un hash de PHP y las acciones
están protegidas por sesión y token CSRF. Guarda copias privadas de **todo** el
directorio, incluida la clave, con el servidor detenido. No lo compartas ni lo
sirvas por HTTP. No hay recuperación automática de la contraseña local.

Puedes importar el JSON exportado desde Configuración en la edición online.
No se importan usuarios, invitaciones, dirección privada ni informes de red.
Los registros ya importados se omiten en futuras importaciones: no se sobrescriben.
Una copia exportada desde PHP contiene datos legibles; guárdala en privado.
La edición PHP no puede escribir directamente en el D1 oficial. Para continuar
utilizando los hogares compartidos o la IA, abre la edición en línea desde su menú.

El detector de Windows/Linux se descarga del sitio oficial. El servidor PHP
solo importa informes; no realiza escaneo ni administra el router.
