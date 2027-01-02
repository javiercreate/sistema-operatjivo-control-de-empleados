# +58 Turnos

Sistema interno web de control de empleados y tareas para +58 Venezuela.
Una sola aplicación, pensada primero para teléfono, con actualización automática.

Funciona publicado en **Cloudflare Pages** con **Functions** y base de datos **D1**:

- Web: https://sistema-operatjivo-control-de-empleados.pages.dev
- Interfaz: `public/` (archivos estáticos).
- API: `functions/api/[[path]].js` (sesión, tareas, roles, alertas, notificaciones y vigilante).
- Base de datos: D1 `mas58-turnos` (enlace `DB`, configurado en `wrangler.toml`).
- Migraciones: `migrations/0001_init.sql` (tablas), `migrations/0002_personal_real.sql` (equipo real, cuentas bloqueadas) y `migrations/0003_task_catalog.sql` (catálogo editable de tareas en D1, tareas de ejemplo del negocio, asignaciones y bitácora de reapertura).

## Publicar en Cloudflare (ya configurado)

La base D1 `mas58-turnos` ya existe y el identificador está en `wrangler.toml`. Para aplicar cambios o publicar de nuevo:

```bash
npx wrangler login          # solo si esta computadora no tiene sesión de Cloudflare
npm run cloud:migrate       # aplica migraciones pendientes en la base D1 de producción
npm run deploy              # publica la web y las Functions en Cloudflare Pages
```

`npm run deploy` sube `public/` y `functions/` al proyecto `sistema-operatjivo-control-de-empleados`. Para publicar cambios en el código, ejecuta `npm run deploy` después de subirlos a GitHub.

## Usuarios y contraseñas (en la nube)

Las cuentas del equipo se crean bloqueadas en D1: no tienen contraseña hasta que tú la creas. No hay contraseñas escritas en el código ni en la pantalla de entrada. La pantalla de entrada solo pide usuario y contraseña.

| Usuario | Persona | Acceso |
| --- | --- | --- |
| `luisana` | Luisana | Jefa · panel central completo |
| `anderson` | Anderson | Jefe · panel central completo |
| `alexander` | Alexander | Empleado · tareas de Cocina |
| `angel` | Angel | Empleado · tareas de Cocina |
| `juan` | Juan | Empleado · tareas de Cocina |
| `herminia` | Herminia | Empleada · tareas de Cocina y Limpieza |
| `luisangely` | Luisangely | Empleada · tareas de Caja |
| `nasareth` | Nasareth | Empleada · tareas de Mesas / Salón |
| `david` | David | Empleado · tareas de Mesas / Salón |
| `cristian` | Cristian | Empleado · tareas de Mesas / Salón |
| `ricardo` | Ricardo | Empleado · tareas de Mesas / Salón |
| `carmen` | Carmen | Empleada · tareas de Limpieza |

Las cuentas del panel se pueden crear, quitar y cambiar de contraseña **desde la web** con el usuario administrador (`admin`, se crea con `npm run cloud:admin`). En el panel aparece la tarjeta **Administración**: "+ Agregar persona" (usuario, nombre, empleado o jefe, roles y contraseña opcional), botón "Contraseña" en cada persona y botón "Quitar" para eliminarla. Los roles de los empleados se cambian en "Equipo y roles". Solo el administrador ve y usa estas acciones; el servidor rechaza a los demás.

Para crear o cambiar la contraseña de una persona **en la base D1 de Cloudflare**, desde la carpeta del proyecto:

```bash
npm run cloud:password
```

El comando muestra los usuarios, pide el usuario y luego la contraseña dos veces sin mostrarla en pantalla. Debe tener al menos 8 caracteres. Calcula el hash en tu computadora, lo guarda en D1 con `wrangler` y cierra las sesiones abiertas de esa persona. Si el usuario no existe, pide su nombre, si es jefe o empleado y, si es empleado, sus roles, para crearlo.

Cada cambio se envía a D1 como una sola sentencia, separada de las demás. Las lecturas se envían en una sola línea porque la terminal de Windows corta el SQL en el primer salto de línea (D1 respondería `7500`, `incomplete input`). Si D1 responde con un error temporal (`7500` o `7429`), el comando reintenta hasta 4 veces con una espera corta antes de mostrar el error.

También puedes indicar el usuario directamente:

```bash
npm run cloud:password -- luis
npm run cloud:password -- nuevo "Nombre Apellido" empleado cocina,caja
```

Sin terminal interactiva, pasa la contraseña con la variable de entorno `USER_PASSWORD`:

```bash
USER_PASSWORD=... npm run cloud:password -- luis
```

El administrador se crea o actualiza aparte:

```bash
npm run cloud:admin
# o sin terminal interactiva:
ADMIN_PASSWORD=... npm run cloud:admin
```

Su usuario es `admin` y también entra al panel central completo y a la tarjeta **Administración** de la web.

Los jefes ven el panel central completo (avance, alertas, roles y resumen de cierre). Los empleados solo ven sus propias tareas según sus roles. Los empleados no pueden acceder a acciones de jefe: el servidor las rechaza.

## Qué hace

- **Interfaz por pestañas** (Administrador y Jefes): barra fija abajo con Inicio, Empleados, Tareas, Alertas y Admin. Diseño en una columna centrada de 560 px, fondo crema, encabezado azul marino con ícono +58 amarillo, tarjetas blancas y colores por área y por estado de tarea.
- **Inicio**: avance general del turno, avance por área (Inventario aparece «Sin configurar» si nadie lo tiene asignado y no hay tareas), reporte rápido por empleado y aviso de personas «Sin contraseña».
- **Empleados y vista en vivo**: buscador, filtros por área y tarjetas por empleado. Al tocar un empleado se abre la misma vista que ve en su teléfono (solo lectura para jefes), con tareas ordenadas por hora límite, pasos «Cómo se hace» y refresco automático cada 10 segundos.
- **Tareas**: catálogo editable desde la interfaz en D1 («+ Nueva tarea», editar, activar/desactivar con confirmación). Al guardar se generan las asignaciones del turno actual y los próximos dos turnos; la generación es idempotente. Incluye tareas reales de ejemplo del negocio.
- **Alertas y cierre**: alertas de atraso agrupadas por tarea (personas, hora en que venció y minutos de atraso), pedidos de ayuda y resúmenes de cierre por turno con porcentaje, concluidas, atrasadas, detalle por área y por empleado.
- **Admin**: lista completa de personas, permiso (Administrador/Jefe/Empleado), áreas asignadas, etiqueta «Con contraseña» / «Sin contraseña», botones Contraseña y Quitar (con confirmación), y selector de área vacío «Elegir área…».
- **Reapertura**: una tarea concluida no vuelve a pendiente sola; un jefe puede reabrirla y queda registrado quién y cuándo en `task_reopen_log`.

- **Entrada por persona**: usuario y contraseña. Sesión con vencimiento (12 horas por defecto; se ajusta con la variable `SESSION_HOURS`). Contraseñas guardadas con hash PBKDF2-SHA256 y sal.
- **Empleado**: ve su nombre, sus roles, el avance del turno en porcentaje y sus tareas de hoy en tarjetas grandes. Cada tarea muestra estado (pendiente, en curso, concluida), botón "Ver cómo se hace" (guía corta, tiempo estimado y foto si existe) y botón "Marcar concluida". Abrir la guía pone la tarea en curso. Botón "Necesito ayuda" siempre visible.
- **Jefe**: panel con el porcentaje de tareas del turno, avance por área (Cocina, Caja, Mesas / Salón, Limpieza, Inventario), alertas de atrasos y de pedidos de ayuda, panel de roles del equipo ("+ Asignar", "Quitar", "Guardar cambios") y resumen de cierre de cada turno.
- **Actualización automática**: la web consulta al servidor cada 5 segundos y muestra los cambios y avisos sin recargar. Al guardar roles o concluir una tarea el cambio se refleja en la siguiente consulta.
- **Reglas de tareas**: las tareas salen de un catálogo por rol y turno. Si un empleado tiene varios roles, ve las tareas de todos sin duplicados. Al guardar roles, las tareas de hoy se recalculan.
- **Vigilante automático**: revisa las tareas como máximo cada 15 segundos, aprovechando las visitas a la app. Si una tarea pasa su hora estimada, crea un recordatorio amable para el empleado. Si sigue atrasada 15 minutos después, avisa a los jefes. Al cerrar cada turno (Mañana 14:00, Tarde 22:00, Noche 06:00) crea un resumen de cierre.
- **Turnos**: Mañana 06:00–14:00, Tarde 14:00–22:00, Noche 22:00–06:00, en hora de Venezuela (UTC-4).
- **Base en la nube**: D1 incluye recuperación a un punto anterior en el tiempo (Time Travel) desde el panel de Cloudflare.

## Estructura

```
public/                     interfaz web (HTML, CSS, JS e imágenes)
functions/api/[[path]].js   API para Cloudflare Pages Functions (D1)
src/data.js                 roles, turnos y catálogo de tareas (compartido)
src/security.js             hash de contraseñas y tokens (Web Crypto)
migrations/0001_init.sql    tablas y cuentas iniciales bloqueadas en D1
wrangler.toml               configuración de Pages y enlace a D1
scripts/d1-password.js      crea/cambia contraseñas en D1 (nube)
scripts/set-password.js     crea/cambia contraseñas en la base local
scripts/set-admin.js        crea/cambia el administrador local
src/server.js               servidor local opcional (Node + SQLite)
src/db.js                   base SQLite local y respaldos
migrations/0002_personal_real.sql  equipo real en D1 (reemplaza cuentas de ejemplo)
```

## Uso local (opcional)

Requiere Node.js 22.5 o más nuevo (sin dependencias externas).

```bash
npm start
```

Abre `http://localhost:3000`. La base local es `data/app.db` y se respalda en `backups/` al arrancar y cada 6 horas. Para crear contraseñas en la base local usa `npm run password` (y `npm run admin` para el administrador local).

Para probar la versión de Cloudflare en tu computadora:

```bash
npx wrangler d1 migrations apply mas58-turnos --local
node scripts/d1-password.js --local luis    # crea la contraseña en la base local de D1
npm run cloud:dev                           # servidor local de Pages en http://localhost:8788
```

## Pruebas

Las pruebas no traen contraseñas escritas: define `TEST_EMP_USER` y `TEST_EMP_PASS` (empleado con roles Cocina y Caja), `TEST_OTHER_USER` y `TEST_OTHER_PASS` (otro empleado) y `TEST_BOSS_USER` y `TEST_BOSS_PASS` (un jefe). Con el servidor local en marcha (`npm start`):

```bash
TEST_EMP_USER=... TEST_EMP_PASS=... TEST_OTHER_USER=... TEST_OTHER_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm test   # flujo completo por la API

TEST_EMP_USER=... TEST_EMP_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm run test:watchdog  # solo servidor local (~40 s)

TEST_EMP_USER=... TEST_EMP_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm run test:ui        # interfaz en Chrome como teléfono (.shots/)
```

Para probar la versión de Cloudflare, agrega `BASE_URL`, por ejemplo `BASE_URL=http://localhost:8788 npm test` o `BASE_URL=https://sistema-operatjivo-control-de-empleados.pages.dev npm test`. Las pruebas dejan tareas concluidas de prueba en la base; úsalas con usuarios de prueba, no con las cuentas reales.

## Seguridad

- Las contraseñas se guardan con hash PBKDF2-SHA256 y sal; nunca en texto plano.
- Cada empleado solo recibe sus propias tareas; las acciones de jefe se validan en el servidor.
- Las sesiones vencen y se limpian automáticamente.
- No hay horario de llegada por ahora, tal como se pidió.
