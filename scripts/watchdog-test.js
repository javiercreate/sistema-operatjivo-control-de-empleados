// Prueba del vigilante automático contra el servidor en marcha (npm start).
// Obliga a que una tarea se atrase y espera recordatorio, alerta a jefes y resumen de cierre.
// Uso: node scripts/watchdog-test.js
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { DatabaseSync } from 'node:sqlite';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

const BASE = process.env.BASE_URL || 'http://localhost:3000';
const EMP_USER = process.env.TEST_EMP_USER;
const EMP_PASS = process.env.TEST_EMP_PASS;
const BOSS_USER = process.env.TEST_BOSS_USER;
const BOSS_PASS = process.env.TEST_BOSS_PASS;
if (!EMP_USER || !EMP_PASS || !BOSS_USER || !BOSS_PASS) {
  console.error('Faltan credenciales de prueba. Define TEST_EMP_USER, TEST_EMP_PASS, TEST_BOSS_USER y TEST_BOSS_PASS.');
  process.exit(1);
}
const DB_PATH = path.join(__dirname, '..', 'data', 'app.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA busy_timeout = 3000;');

let failures = 0;
function check(name, cond, extra) {
  if (cond) console.log(`OK   ${name}`);
  else {
    failures++;
    console.log(`FALLA ${name}${extra ? ' -> ' + JSON.stringify(extra) : ''}`);
  }
}
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function call(method, p, token, body) {
  const res = await fetch(BASE + p, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {}
  return { status: res.status, data };
}

async function openStream(token, bucket) {
  const controller = new AbortController();
  fetch(BASE + '/api/events?token=' + encodeURIComponent(token), { signal: controller.signal })
    .then(async (res) => {
      const reader = res.body.getReader();
      const dec = new TextDecoder();
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        bucket.text += dec.decode(value, { stream: true });
      }
    })
    .catch(() => {});
  await sleep(400);
  return controller;
}

async function waitFor(fn, ms) {
  const end = Date.now() + ms;
  while (Date.now() < end) {
    if (fn()) return true;
    await sleep(500);
  }
  return fn();
}

(async () => {
  const emp = await call('POST', '/api/login', null, { username: EMP_USER, password: EMP_PASS });
  const boss = await call('POST', '/api/login', null, { username: BOSS_USER, password: BOSS_PASS });
  if (emp.status !== 200 || boss.status !== 200) throw new Error('No se pudo entrar');
  const empToken = emp.data.token;
  const bossToken = boss.data.token;
  const empUser = emp.data.user;
  const bossUser = boss.data.user;

  const empStream = { text: '' };
  const bossStream = { text: '' };
  const c1 = await openStream(empToken, empStream);
  const c2 = await openStream(bossToken, bossStream);

  // Buscar una tarea pendiente de luis en el turno activo.
  const state = await call('GET', '/api/state', empToken);
  const task = state.data.tasks.find((t) => t.status === 'pendiente');
  if (!task) throw new Error('El empleado de prueba no tiene tareas pendientes');
  const original = db.prepare('SELECT * FROM tasks WHERE id = ?').get(task.id);

  // 1) Recordatorio amable al empleado cuando la tarea pasa su hora.
  const now = Date.now();
  db.prepare('UPDATE tasks SET deadline_at = ?, reminder_at = NULL, boss_alert_at = NULL WHERE id = ?').run(
    now - 2 * 60000,
    task.id
  );
  const gotReminder = await waitFor(
    () => empStream.text.includes('Recordatorio') && empStream.text.includes(task.title),
    25000
  );
  check('el empleado recibe recordatorio amable al atrasarse', gotReminder, empStream.text.slice(-200));
  const notif = db
    .prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'recordatorio' ORDER BY id DESC LIMIT 1")
    .get(empUser.id);
  check('el recordatorio queda guardado', !!notif && notif.body.includes(task.title), notif);
  check('el recordatorio invita a pedir ayuda', !!notif && notif.body.includes('Necesito ayuda'), notif);

  // 2) Aviso a los jefes si sigue atrasada 15 minutos después.
  db.prepare('UPDATE tasks SET reminder_at = ?, deadline_at = ?, boss_alert_at = NULL WHERE id = ?').run(
    now - 20 * 60000,
    now - 21 * 60000,
    task.id
  );
  const gotBossAlert = await waitFor(
    () => bossStream.text.includes('Tarea atrasada') && bossStream.text.includes(task.title),
    25000
  );
  check('el jefe recibe aviso si la tarea sigue atrasada', gotBossAlert, bossStream.text.slice(-200));
  const bossNotif = db
    .prepare("SELECT * FROM notifications WHERE user_id = ? AND kind = 'alerta' ORDER BY id DESC LIMIT 1")
    .get(bossUser.id);
  check('el aviso al jefe queda guardado', !!bossNotif && bossNotif.body.includes('sigue atrasada'), bossNotif);

  // 3) Resumen de cierre: mover la tarea a un turno ya terminado (ayer, mañana).
  const d = new Date(now - 24 * 60 * 60 * 1000);
  const yesterday = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  db.prepare("DELETE FROM summaries WHERE date = ? AND shift = 'manana'").run(yesterday);
  db.prepare("UPDATE tasks SET date = ?, shift = 'manana', status = 'pendiente', completed_at = NULL, reminder_at = NULL, boss_alert_at = NULL WHERE id = ?").run(
    yesterday,
    task.id
  );
  const gotSummary = await waitFor(
    () => !!db.prepare("SELECT id FROM summaries WHERE date = ? AND shift = 'manana'").get(yesterday),
    25000
  );
  check('el vigilante genera el resumen al cerrar el turno', gotSummary);
  const sum = db.prepare("SELECT * FROM summaries WHERE date = ? AND shift = 'manana'").get(yesterday);
  check(
    'el resumen trae cierre, porcentaje y pendientes',
    !!sum && sum.text.includes('Cierre del turno Mañana') && sum.text.includes('Tareas concluidas') && sum.text.includes('Pendientes'),
    sum
  );
  const bossState = await call('GET', '/api/state', bossToken);
  check('el jefe ve el resumen de cierre en su panel', bossState.data.summaries.some((s) => s.date === yesterday), bossState.data.summaries);

  // Limpieza: borrar la fila movida al turno de ayer, borrar el resumen de prueba
  // y devolver su hora original a la tarea que el vigilante regeneró para hoy.
  db.prepare('DELETE FROM tasks WHERE id = ?').run(task.id);
  db.prepare("DELETE FROM summaries WHERE date = ? AND shift = 'manana'").run(yesterday);
  const regen = db
    .prepare('SELECT id FROM tasks WHERE user_id = ? AND template_id = ? AND date = ? AND shift = ?')
    .get(empUser.id, original.template_id, original.date, original.shift);
  if (regen) {
    db.prepare('UPDATE tasks SET deadline_at = ?, reminder_at = NULL, boss_alert_at = NULL WHERE id = ?').run(
      original.deadline_at,
      regen.id
    );
  }

  c1.abort();
  c2.abort();
  console.log(failures ? `\n${failures} prueba(s) fallaron.` : '\nTodas las pruebas del vigilante pasaron.');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error('Error en la prueba:', err);
  process.exit(1);
});
