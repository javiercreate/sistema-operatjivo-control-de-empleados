# +58 Turnos

Sistema interno web de control de empleados y tareas para +58 Venezuela.
Una sola aplicación, pensada primero para teléfono, con actualización en tiempo real.

## Cómo arrancar

Requiere Node.js 22.5 o más nuevo (sin dependencias externas).

```bash
npm start
```

Abre `http://localhost:3000` en la computadora. Para usarlo en teléfonos de la misma red, abre la dirección `http://IP-DE-TU-PC:3000` que aparece en la consola. En el teléfono puedes usar "Agregar a pantalla de inicio" para tener el acceso directo.

## Accesos de prueba

| Usuario | Contraseña | Persona | Rol |
| --- | --- | --- | --- |
| `jefa` | `jefe123` | Laura Méndez | Jefa |
| `jefe` | `jefe123` | Carlos Rivas | Jefe |
| `luis` | `1234` | Luis Pérez | Cocina |
| `ana` | `1234` | Ana Torres | Cocina y Caja |
| `carmen` | `1234` | Carmen Díaz | Caja |
| `jose` | `1234` | José Ramírez | Mesas / Salón |
| `maria` | `1234` | María Silva | Limpieza |
| `pedro` | `1234` | Pedro Castillo | Inventario |

Los accesos de prueba también aparecen como botones en la pantalla de entrada. Antes de usar el sistema en producción, cambia las contraseñas y quita esos botones en `public/index.html`.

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

Con el servidor en marcha (`npm start`), en otra terminal:

```bash
npm test               # flujo completo por la API: login, tareas, tiempo real, roles, ayuda, seguridad
npm run test:watchdog  # recordatorio por atraso, aviso a jefes y resumen de cierre (tarda ~40 s)
npm run test:ui        # recorre la interfaz en Chrome como teléfono y guarda capturas en .shots/
```

Las pruebas dejan tareas concluidas de prueba en la base. Para volver a los datos iniciales, borra `data/app.db` y reinicia el servidor.

## Seguridad

- Las contraseñas se guardan con hash (scrypt) y sal.
- Cada empleado solo recibe sus propias tareas; las acciones de jefe se validan en el servidor.
- Las sesiones vencen y se limpian automáticamente.
- No hay horario de llegada por ahora, tal como se pidió.
