# +58 Turnos

Sistema interno web de control de empleados y tareas para +58 Venezuela.
Una sola aplicación, pensada primero para teléfono, con actualización en tiempo real.

## Cómo arrancar

Requiere Node.js 22.5 o más nuevo (sin dependencias externas).

```bash
npm start
```

Abre `http://localhost:3000` en la computadora. Para usarlo en teléfonos de la misma red, abre la dirección `http://IP-DE-TU-PC:3000` que aparece en la consola. En el teléfono puedes usar "Agregar a pantalla de inicio" para tener el acceso directo.

## Acceso de administrador

El administrador entra al panel central (el mismo panel de jefes, con avance por área, alertas, roles y resumen de cierre). Su usuario es `admin`.

La contraseña no está en el código. La creas tú desde la carpeta del proyecto:

```bash
npm run admin
```

El comando pide la contraseña dos veces sin mostrarla en pantalla y la guarda cifrada (hash) en la base. Si el administrador no existe, lo crea; si ya existe, cambia la contraseña y cierra sus sesiones abiertas. Debe tener al menos 8 caracteres. También puedes pasarla con la variable de entorno `ADMIN_PASSWORD` si necesitas hacerlo sin terminal interactiva.

## Usuarios y contraseñas

Las cuentas del equipo se crean bloqueadas: no tienen contraseña hasta que tú la creas. No hay contraseñas escritas en el código ni en la pantalla de entrada. La pantalla de entrada solo pide usuario y contraseña.

| Usuario | Persona | Acceso |
| --- | --- | --- |
| `jefa` | Laura Méndez | Jefa · panel central completo |
| `jefe` | Carlos Rivas | Jefe · panel central completo |
| `luis` | Luis Pérez | Empleado · tareas de Cocina |
| `ana` | Ana Torres | Empleada · tareas de Cocina y Caja |
| `carmen` | Carmen Díaz | Empleada · tareas de Caja |
| `jose` | José Ramírez | Empleado · tareas de Mesas / Salón |
| `maria` | María Silva | Empleada · tareas de Limpieza |
| `pedro` | Pedro Castillo | Empleado · tareas de Inventario |

Para crear o cambiar la contraseña de una persona, desde la carpeta del proyecto:

```bash
npm run password
```

El comando muestra la lista de usuarios, pide el usuario y luego la contraseña dos veces sin mostrarla en pantalla. Debe tener al menos 8 caracteres. La guarda cifrada (hash) y cierra las sesiones abiertas de esa persona. Si escribes un usuario que no existe, te pide su nombre, si es jefe o empleado y, si es empleado, sus roles, para crearlo.

También puedes indicar el usuario directamente:

```bash
npm run password -- luis
```

Si no tienes terminal interactiva, puedes pasar la contraseña con la variable de entorno `USER_PASSWORD`:

```bash
USER_PASSWORD=... npm run password -- luis
```

Los jefes ven el panel central completo (avance, alertas, roles y resumen de cierre). Los empleados solo ven sus propias tareas según sus roles. El administrador se crea aparte con `npm run admin`.

## Qué hace

- **Entrada por persona**: usuario y contraseña. Sesión con vencimiento (12 horas por defecto; se ajusta con `SESSION_HOURS`).
- **Empleado**: ve su nombre, sus roles, el avance del turno en porcentaje y sus tareas de hoy en tarjetas grandes. Cada tarea muestra estado (pendiente, en curso, concluida), botón "Ver cómo se hace" (guía corta, tiempo estimado y foto si existe) y botón "Marcar concluida". Abrir la guía pone la tarea en curso. Botón "Necesito ayuda" siempre visible.
- **Jefe**: panel en tiempo real con el porcentaje de tareas del turno, avance por área (Cocina, Caja, Mesas / Salón, Limpieza, Inventario), alertas de atrasos y de pedidos de ayuda, panel de roles del equipo ("+ Asignar", "Quitar", "Guardar cambios") y resumen de cierre de cada turno.
- **Reglas de tareas**: las tareas salen de un catálogo por rol y turno. Si un empleado tiene varios roles, ve las tareas de todos sin duplicados. Al guardar roles, las tareas de hoy se recalculan y el empleado lo ve al instante.
- **Vigilante automático**: cada 15 segundos revisa las tareas. Si una tarea pasa su hora estimada, envía un recordatorio amable al empleado. Si sigue atrasada 15 minutos después, avisa a los jefes. Al cerrar cada turno (Mañana 14:00, Tarde 22:00, Noche 06:00) entrega un resumen de cierre.
- **Turnos**: Mañana 06:00–14:00, Tarde 14:00–22:00, Noche 22:00–06:00 (hora local del servidor).
- **Respaldos**: la base de datos es `data/app.db` (SQLite). Se copia sola a `backups/` al arrancar y cada 6 horas. Se conservan las últimas 12 copias.

## Estructura

```
src/server.js   servidor HTTP, API, tiempo real (SSE) y vigilante
src/db.js       base de datos SQLite, claves y respaldos
src/data.js     roles, turnos y catálogo de tareas
public/         interfaz web (HTML, CSS, JS e imágenes de referencia)
data/           base de datos (se crea al arrancar)
backups/        copias de respaldo (se crean solas)
```

## Pruebas

Con el servidor en marcha (`npm start`), en otra terminal. Las pruebas no traen contraseñas escritas: define las variables `TEST_EMP_USER` y `TEST_EMP_PASS` (empleado con roles Cocina y Caja), `TEST_OTHER_USER` y `TEST_OTHER_PASS` (otro empleado) y `TEST_BOSS_USER` y `TEST_BOSS_PASS` (un jefe):

```bash
TEST_EMP_USER=... TEST_EMP_PASS=... TEST_OTHER_USER=... TEST_OTHER_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm test   # flujo completo por la API

TEST_EMP_USER=... TEST_EMP_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm run test:watchdog  # recordatorio, aviso a jefes y resumen (~40 s)

TEST_EMP_USER=... TEST_EMP_PASS=... \
TEST_BOSS_USER=... TEST_BOSS_PASS=... npm run test:ui        # interfaz en Chrome como teléfono (.shots/)
```

Las pruebas dejan tareas concluidas de prueba en la base. Para volver a los datos iniciales, borra `data/app.db` y reinicia el servidor; las contraseñas se crean de nuevo con `npm run password`.

## Seguridad

- Las contraseñas se guardan con hash (scrypt) y sal.
- Cada empleado solo recibe sus propias tareas; las acciones de jefe se validan en el servidor.
- Las sesiones vencen y se limpian automáticamente.
- No hay horario de llegada por ahora, tal como se pidió.
