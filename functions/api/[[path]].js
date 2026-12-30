// API de +58 Turnos para Cloudflare Pages Functions con base de datos D1.
// Toda la lógica de sesión, tareas, roles, alertas y vigilante vive aquí.
// Las horas de los turnos se calculan en hora de Venezuela (UTC-4).

import { ROLES, ROLE_BY_KEY, SHIFTS, TEMPLATES, TEMPLATE_BY_ID } from '../../src/data.js';
import { verifyPassword, hashPassword, randomToken } from '../../src/security.js';

const SHIFT_MS = 8 * 60 * 60 * 1000;
const BOSS_ALERT_DELAY_MS = 15 * 60 * 1000;
const TICK_MIN_MS = 15 * 1000;
const TZ_OFFSET_MS = -4 * 60 * 60 * 1000; // Venezuela (UTC-4)
const USERNAME_RE = /^[a-z0-9._-]{2,30}$/;
const MIN_PASSWORD = 8;

// ---------------- respuestas y base de datos ----------------
function json(data, status = 200) {
  return new Response(JSON.stringify(data), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}

const all = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).all()).results || [];
const first = async (db, sql, ...args) => (await db.prepare(sql).bind(...args).first()) || null;
const run = (db, sql, ...args) => db.prepare(sql).bind(...args).run();

// ---------------- tiempo / turnos (hora de Venezuela) ----------------
const pad2 = (n) => String(n).padStart(2, '0');

function localDateStr(ts) {
  const d = new Date(ts + TZ_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
function atTime(dateStr, hhmm) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return Date.UTC(y, m - 1, d, hh, mm, 0, 0) - TZ_OFFSET_MS;
}
function shiftInstance(dateStr, shift) {
  const start = atTime(dateStr, shift.start);
  return {
    date: dateStr,
    key: shift.key,
    label: shift.label,
    hours: `${shift.start}–${shift.end}`,
    start,
    end: start + SHIFT_MS,
  };
}
function getActiveShift(now) {
  const today = localDateStr(now);
  const list = [];
  for (const date of [addDays(today, -1), today]) {
    for (const s of SHIFTS) list.push(shiftInstance(date, s));
  }
  return list.find((i) => i.start <= now && now < i.end) || list[list.length - 1];
}
function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}
function firstName(name) {
  return String(name).split(' ')[0];
}

// ---------------- tareas ----------------
function orderRoles(keys) {
  const set = new Set(keys);
  return ROLES.map((r) => r.key).filter((k) => set.has(k));
}
async function getUserRoleKeys(db, userId) {
  const rows = await all(db, 'SELECT role FROM user_roles WHERE user_id = ?', userId);
  return orderRoles(rows.map((r) => r.role));
}

function expectedTemplates(inst, roles) {
  return TEMPLATES.filter((t) => t.shift === inst.key && roles.includes(t.role));
}

function taskStatements(db, userId, inst, roles) {
  if (!roles.length) {
    return [db.prepare('DELETE FROM tasks WHERE user_id = ? AND date = ? AND shift = ?').bind(userId, inst.date, inst.key)];
  }
  const marks = roles.map(() => '?').join(',');
  const stmts = [
    db
      .prepare(`DELETE FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND area NOT IN (${marks})`)
      .bind(userId, inst.date, inst.key, ...roles),
  ];
  const roleIdx = (r) => ROLES.findIndex((x) => x.key === r);
  for (const t of expectedTemplates(inst, roles)) {
    stmts.push(
      db
        .prepare(
          `INSERT OR IGNORE INTO tasks
            (user_id, template_id, date, shift, title, area, est_min, deadline_at, sort_order)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
        )
        .bind(
          userId,
          t.id,
          inst.date,
          inst.key,
          t.title,
          t.role,
          t.minutes,
          inst.start + t.deadlineMin * 60000,
          roleIdx(t.role) * 100 + t.order
        )
    );
  }
  return stmts;
}

function tasksNeedUpdate(existing, inst, roles) {
  if (!roles.length) return existing.length > 0;
  if (existing.some((t) => !roles.includes(t.area))) return true;
  const have = new Set(existing.map((t) => t.template_id));
  return expectedTemplates(inst, roles).some((t) => !have.has(t.id));
}

async function ensureTasksForUser(db, userId, inst, rolesOverride) {
  const roles = rolesOverride || (await getUserRoleKeys(db, userId));
  const existing = await all(
    db,
    'SELECT template_id, area FROM tasks WHERE user_id = ? AND date = ? AND shift = ?',
    userId,
    inst.date,
    inst.key
  );
  if (tasksNeedUpdate(existing, inst, roles)) {
    const stmts = taskStatements(db, userId, inst, roles);
    if (stmts.length) await db.batch(stmts);
  }
  return roles;
}

async function ensureAllForShift(db, inst, employees) {
  const users = employees || (await all(db, 'SELECT id FROM users WHERE is_boss = 0 AND active = 1'));
  if (!users.length) return;
  const [roleRows, taskRows] = await Promise.all([
    all(db, 'SELECT user_id, role FROM user_roles'),
    all(db, 'SELECT user_id, template_id, area FROM tasks WHERE date = ? AND shift = ?', inst.date, inst.key),
  ]);
  const rolesByUser = new Map();
  for (const r of roleRows) {
    if (!rolesByUser.has(r.user_id)) rolesByUser.set(r.user_id, []);
    rolesByUser.get(r.user_id).push(r.role);
  }
  const tasksByUser = new Map();
  for (const t of taskRows) {
    if (!tasksByUser.has(t.user_id)) tasksByUser.set(t.user_id, []);
    tasksByUser.get(t.user_id).push(t);
  }
  for (const u of users) {
    const roles = orderRoles(rolesByUser.get(u.id) || []);
    if (tasksNeedUpdate(tasksByUser.get(u.id) || [], inst, roles)) {
      const stmts = taskStatements(db, u.id, inst, roles);
      if (stmts.length) await db.batch(stmts);
    }
  }
}

function taskView(t, now) {
  const late = t.status !== 'concluida' && now > t.deadline_at;
  const tpl = TEMPLATE_BY_ID[t.template_id];
  return {
    id: t.id,
    title: t.title,
    area: t.area,
    areaLabel: ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area,
    status: t.status,
    estMin: t.est_min,
    deadlineAt: t.deadline_at,
    isLate: late,
    minutesLate: late ? Math.max(1, Math.floor((now - t.deadline_at) / 60000)) : 0,
    completedAt: t.completed_at,
    steps: tpl ? tpl.steps : [],
    photo: tpl ? tpl.photo || null : null,
  };
}

// ---------------- estado por tipo de usuario ----------------
async function employeeState(db, user, now) {
  const inst = getActiveShift(now);
  const roleKeys = await ensureTasksForUser(db, user.id, inst);
  let rows = [];
  if (roleKeys.length) {
    const marks = roleKeys.map(() => '?').join(',');
    rows = await all(
      db,
      `SELECT * FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND area IN (${marks})
       ORDER BY sort_order, id`,
      user.id,
      inst.date,
      inst.key,
      ...roleKeys
    );
  }
  const progressPct = Math.max(
    0,
    Math.min(100, Math.floor(((now - inst.start) / (inst.end - inst.start)) * 100))
  );
  const help = await first(
    db,
    'SELECT id FROM help_requests WHERE user_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1',
    user.id
  );
  return {
    user: { id: user.id, name: user.name, username: user.username, isBoss: false },
    roles: roleKeys.map((k) => ROLE_BY_KEY[k]),
    shift: {
      key: inst.key,
      label: inst.label,
      hours: inst.hours,
      date: inst.date,
      progressPct,
    },
    tasks: rows.map((t) => taskView(t, now)),
    help: { active: !!help },
  };
}

async function bossState(db, user, now) {
  const inst = getActiveShift(now);
  const employees = await all(
    db,
    'SELECT id, username, name FROM users WHERE is_boss = 0 AND active = 1 ORDER BY name'
  );
  await ensureAllForShift(db, inst, employees);

  const rows = await all(
    db,
    `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
     WHERE t.date = ? AND t.shift = ? ORDER BY t.deadline_at, t.id`,
    inst.date,
    inst.key
  );

  const total = rows.length;
  const done = rows.filter((t) => t.status === 'concluida').length;
  const pct = total ? Math.round((done / total) * 100) : 0;

  const byArea = ROLES.map((r) => {
    const list = rows.filter((t) => t.area === r.key);
    const d = list.filter((t) => t.status === 'concluida').length;
    return {
      key: r.key,
      label: r.label,
      total: list.length,
      done: d,
      pct: list.length ? Math.round((d / list.length) * 100) : 0,
    };
  });

  const helps = (
    await all(
      db,
      `SELECT h.id, h.created_at, u.name FROM help_requests h JOIN users u ON u.id = h.user_id
       WHERE h.resolved_at IS NULL ORDER BY h.id`
    )
  ).map((h) => ({
    type: 'help',
    id: h.id,
    employee: h.name,
    minutesAgo: Math.max(0, Math.floor((now - h.created_at) / 60000)),
  }));

  const late = rows
    .filter((t) => t.status !== 'concluida' && now > t.deadline_at)
    .map((t) => ({
      type: 'late',
      id: t.id,
      title: t.title,
      areaLabel: ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area,
      employee: t.user_name,
      minutesLate: Math.max(1, Math.floor((now - t.deadline_at) / 60000)),
    }))
    .sort((a, b) => b.minutesLate - a.minutesLate);

  const roleRows = await all(db, 'SELECT user_id, role FROM user_roles');
  const rolesByUser = new Map();
  for (const r of roleRows) {
    if (!rolesByUser.has(r.user_id)) rolesByUser.set(r.user_id, []);
    rolesByUser.get(r.user_id).push(r.role);
  }
  const team = employees.map((e) => ({
    id: e.id,
    name: e.name,
    username: e.username,
    roles: orderRoles(rolesByUser.get(e.id) || []),
  }));

  // Lista completa de personas para el panel de administración.
  let members = null;
  if (user.is_admin) {
    const everyone = await all(
      db,
      'SELECT id, username, name, is_boss, is_admin, active, password_hash FROM users ORDER BY is_boss DESC, name'
    );
    members = everyone.map((u) => ({
      id: u.id,
      username: u.username,
      name: u.name,
      isBoss: !!u.is_boss,
      isAdmin: !!u.is_admin,
      active: !!u.active,
      hasPassword: !!u.password_hash && u.password_hash !== '!',
      roles: u.is_boss ? [] : orderRoles(rolesByUser.get(u.id) || []),
    }));
  }

  const summaries = (
    await all(
      db,
      'SELECT date, shift, shift_label, text, created_at FROM summaries ORDER BY created_at DESC LIMIT 8'
    )
  ).map((s) => ({
    date: s.date,
    shift: s.shift,
    shiftLabel: s.shift_label,
    text: s.text,
    createdAt: s.created_at,
  }));

  return {
    user: { id: user.id, name: user.name, username: user.username, isBoss: true, isAdmin: !!user.is_admin },
    shift: {
      key: inst.key,
      label: inst.label,
      hours: inst.hours,
      date: inst.date,
      progressPct: Math.max(
        0,
        Math.min(100, Math.floor(((now - inst.start) / (inst.end - inst.start)) * 100))
      ),
    },
    summary: { total, done, pct, byArea },
    alerts: [...helps, ...late],
    team,
    members,
    allRoles: ROLES,
    summaries,
  };
}

// ---------------- sesiones ----------------
async function createSession(db, env, userId) {
  const token = randomToken(24);
  const now = Date.now();
  const hours = Number(env.SESSION_HOURS) || 12;
  await run(
    db,
    'INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)',
    token,
    userId,
    now,
    now + hours * 60 * 60 * 1000
  );
  return token;
}

async function getSession(db, request) {
  let token = '';
  const header = request.headers.get('authorization') || '';
  if (header.startsWith('Bearer ')) token = header.slice(7).trim();
  if (!token) return null;
  const row = await first(
    db,
    `SELECT s.token, s.user_id, s.expires_at, u.name, u.username, u.is_boss, u.is_admin, u.active
     FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`,
    token
  );
  if (!row) return null;
  if (row.expires_at <= Date.now() || !row.active) {
    await run(db, 'DELETE FROM sessions WHERE token = ?', token);
    return null;
  }
  return row;
}

// ---------------- notificaciones ----------------
async function notifyUser(db, userId, kind, title, body) {
  await run(
    db,
    'INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)',
    userId,
    kind,
    title,
    body,
    Date.now()
  );
}
async function notifyBosses(db, kind, title, body) {
  const bosses = await all(db, 'SELECT id FROM users WHERE is_boss = 1 AND active = 1');
  if (!bosses.length) return;
  const now = Date.now();
  await db.batch(
    bosses.map((b) =>
      db
        .prepare('INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(b.id, kind, title, body, now)
    )
  );
}

// ---------------- vigilante (agente de apoyo) ----------------
async function summaryExists(db, date, shift) {
  return !!(await first(db, 'SELECT id FROM summaries WHERE date = ? AND shift = ?', date, shift));
}

async function helpsClosedToday(db, inst) {
  const row = await first(
    db,
    'SELECT COUNT(*) AS n FROM help_requests WHERE created_at >= ? AND created_at < ? AND resolved_at IS NOT NULL',
    inst.start,
    inst.end
  );
  return row ? row.n : 0;
}

async function generateSummary(db, inst) {
  if (await summaryExists(db, inst.date, inst.key)) return;
  const rows = await all(
    db,
    `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
     WHERE t.date = ? AND t.shift = ?`,
    inst.date,
    inst.key
  );
  if (!rows.length) return;

  const total = rows.length;
  const done = rows.filter((t) => t.status === 'concluida').length;
  const lateDone = rows.filter(
    (t) => t.status === 'concluida' && t.completed_at && t.completed_at > t.deadline_at
  ).length;
  const pending = rows.filter((t) => t.status !== 'concluida');
  const pct = Math.round((done / total) * 100);

  const areaLine = ROLES.map((r) => {
    const list = rows.filter((t) => t.area === r.key);
    const d = list.filter((t) => t.status === 'concluida').length;
    return `${r.label}: ${d}/${list.length}`;
  }).join(' · ');

  const lines = [];
  lines.push(`Cierre del turno ${inst.label} · ${formatDate(inst.date)}`);
  lines.push(`Tareas concluidas: ${done} de ${total} (${pct}%).`);
  lines.push(areaLine);
  if (pending.length) {
    const list = pending
      .slice(0, 6)
      .map((t) => `${t.title} (${firstName(t.user_name)})`)
      .join('; ');
    lines.push(`Pendientes (${pending.length}): ${list}${pending.length > 6 ? '…' : ''}`);
  } else {
    lines.push('Sin tareas pendientes.');
  }
  if (lateDone) lines.push(`Se concluyeron ${lateDone} tarea(s) después de la hora estimada.`);
  const closedHelps = await helpsClosedToday(db, inst);
  if (closedHelps) lines.push(`Se atendieron ${closedHelps} pedido(s) de ayuda.`);

  const res = await run(
    db,
    'INSERT OR IGNORE INTO summaries (date, shift, shift_label, text, created_at) VALUES (?, ?, ?, ?, ?)',
    inst.date,
    inst.key,
    inst.label,
    lines.join('\n'),
    Date.now()
  );
  if (Number(res.meta && res.meta.changes) > 0) {
    await notifyBosses(
      db,
      'resumen',
      'Resumen de cierre listo',
      `Turno ${inst.label} · ${formatDate(inst.date)}: ${done} de ${total} tareas concluidas (${pct}%).`
    );
  }
}

async function tick(db, now) {
  const inst = getActiveShift(now);
  const employees = await all(db, 'SELECT id FROM users WHERE active = 1 AND is_boss = 0');
  await ensureAllForShift(db, inst, employees);

  // 1) Recordatorio amable al empleado cuando una tarea se atrasa.
  const dueReminders = await all(
    db,
    `SELECT t.* FROM tasks t WHERE t.date = ? AND t.shift = ? AND t.status != 'concluida'
     AND t.reminder_at IS NULL AND t.deadline_at < ?`,
    inst.date,
    inst.key,
    now
  );
  for (const t of dueReminders) {
    const u = await first(db, 'SELECT name FROM users WHERE id = ?', t.user_id);
    const mins = Math.max(1, Math.floor((now - t.deadline_at) / 60000));
    const body = `Hola ${firstName(u ? u.name : '')}, recuerda concluir «${t.title}». Ya pasó el tiempo estimado${mins > 1 ? ` (${mins} min)` : ''}. Si necesitas apoyo, toca «Necesito ayuda».`;
    await db.batch([
      db.prepare('UPDATE tasks SET reminder_at = ? WHERE id = ?').bind(now, t.id),
      db
        .prepare('INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)')
        .bind(t.user_id, 'recordatorio', 'Recordatorio', body, now),
    ]);
  }

  // 2) Aviso a los jefes si sigue atrasada.
  const dueBoss = await all(
    db,
    `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
     WHERE t.date = ? AND t.shift = ? AND t.status != 'concluida'
     AND t.boss_alert_at IS NULL AND t.reminder_at IS NOT NULL AND t.deadline_at + ? < ?`,
    inst.date,
    inst.key,
    BOSS_ALERT_DELAY_MS,
    now
  );
  for (const t of dueBoss) {
    const mins = Math.max(1, Math.floor((now - t.deadline_at) / 60000));
    await run(db, 'UPDATE tasks SET boss_alert_at = ? WHERE id = ?', now, t.id);
    const area = ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area;
    await notifyBosses(
      db,
      'alerta',
      'Tarea atrasada',
      `«${t.title}» (${area}, ${t.user_name}) sigue atrasada: ${mins} min.`
    );
  }

  // 3) Resumen de cierre al terminar cada turno.
  const today = localDateStr(now);
  for (const date of [addDays(today, -1), today]) {
    for (const s of SHIFTS) {
      const i = shiftInstance(date, s);
      if (i.end <= now && !(await summaryExists(db, i.date, i.key))) await generateSummary(db, i);
    }
  }

  // 4) Limpieza de sesiones vencidas.
  await run(db, 'DELETE FROM sessions WHERE expires_at < ?', now);
}

// El vigilante corre como máximo cada 15 segundos, aprovechando las visitas a la app.
async function maybeTick(db, now) {
  const row = await first(db, "SELECT value FROM app_meta WHERE key = 'last_tick'");
  const last = row ? Number(row.value) : 0;
  if (now - last < TICK_MIN_MS) return;
  await run(db, "INSERT OR REPLACE INTO app_meta (key, value) VALUES ('last_tick', ?)", String(now));
  await tick(db, now);
}

// ---------------- HTTP ----------------
export async function onRequest({ request, env }) {
  const url = new URL(request.url);
  const pathname = url.pathname;
  const method = request.method.toUpperCase();
  if (!env.DB) return json({ error: 'La base de datos D1 no está configurada.' }, 500);
  const db = env.DB;

  try {
    if (method === 'GET' && pathname === '/api/health') {
      await first(db, 'SELECT COUNT(*) AS n FROM users');
      return json({ ok: true });
    }

    if (method === 'POST' && pathname === '/api/login') {
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const username = String((body && body.username) || '').trim().toLowerCase();
      const password = String((body && body.password) || '');
      const user = await first(db, 'SELECT * FROM users WHERE username = ? AND active = 1', username);
      if (!user || !(await verifyPassword(password, user.password_hash))) {
        return json({ error: 'Usuario o contraseña incorrectos.' }, 401);
      }
      const token = await createSession(db, env, user.id);
      return json({
        token,
        user: {
          id: user.id,
          name: user.name,
          username: user.username,
          isBoss: !!user.is_boss,
          isAdmin: !!user.is_admin,
        },
      });
    }

    // A partir de aquí se requiere sesión válida.
    const sess = await getSession(db, request);
    if (!sess) return json({ error: 'Sesión vencida. Vuelve a entrar.' }, 401);
    const now = Date.now();

    if (method === 'POST' && pathname === '/api/logout') {
      await run(db, 'DELETE FROM sessions WHERE token = ?', sess.token);
      return json({ ok: true });
    }

    if (method === 'GET' && pathname === '/api/notifications') {
      const rows = await all(
        db,
        'SELECT id, kind, title, body FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 20',
        sess.user_id
      );
      if (rows.length) {
        await run(
          db,
          'UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL',
          now,
          sess.user_id
        );
        rows.reverse();
      }
      return json({ notifications: rows });
    }

    if (method === 'GET' && pathname === '/api/state') {
      try {
        await maybeTick(db, now);
      } catch (err) {
        console.error('[vigilante] error:', err && err.stack ? err.stack : err);
      }
      const user = { id: sess.user_id, name: sess.name, username: sess.username, is_admin: sess.is_admin };
      const state = sess.is_boss ? await bossState(db, user, now) : await employeeState(db, user, now);
      return json(state);
    }

    let m;

    // Empleado: iniciar tarea (al abrir la guía).
    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/(\d+)\/start$/))) {
      const task = await first(db, 'SELECT * FROM tasks WHERE id = ?', Number(m[1]));
      if (!task || task.user_id !== sess.user_id) {
        return json({ error: 'Tarea no encontrada.' }, 404);
      }
      if (task.status === 'pendiente') {
        await run(
          db,
          "UPDATE tasks SET status = 'en_curso', started_at = COALESCE(started_at, ?) WHERE id = ?",
          now,
          task.id
        );
      }
      return json({ ok: true });
    }

    // Empleado: marcar concluida.
    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/(\d+)\/complete$/))) {
      const task = await first(db, 'SELECT * FROM tasks WHERE id = ?', Number(m[1]));
      if (!task || task.user_id !== sess.user_id) {
        return json({ error: 'Tarea no encontrada.' }, 404);
      }
      if (task.status !== 'concluida') {
        await run(
          db,
          "UPDATE tasks SET status = 'concluida', completed_at = ?, started_at = COALESCE(started_at, ?) WHERE id = ?",
          now,
          now,
          task.id
        );
      }
      return json({ ok: true });
    }

    // Empleado: necesito ayuda.
    if (method === 'POST' && pathname === '/api/help') {
      const existing = await first(
        db,
        'SELECT id FROM help_requests WHERE user_id = ? AND resolved_at IS NULL',
        sess.user_id
      );
      if (!existing) {
        await run(db, 'INSERT INTO help_requests (user_id, created_at) VALUES (?, ?)', sess.user_id, now);
        await notifyBosses(db, 'ayuda', 'Alguien pide ayuda', `${sess.name} necesita ayuda ahora.`);
      }
      return json({ ok: true, active: true });
    }

    if (!sess.is_boss) {
      return json({ error: 'No tienes permiso para esta acción.' }, 403);
    }

    // Jefe: atender pedido de ayuda.
    if (method === 'POST' && (m = pathname.match(/^\/api\/help\/(\d+)\/resolve$/))) {
      await run(
        db,
        'UPDATE help_requests SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL',
        now,
        sess.user_id,
        Number(m[1])
      );
      return json({ ok: true });
    }

    // Jefe: guardar roles de un empleado.
    if (method === 'PUT' && (m = pathname.match(/^\/api\/team\/(\d+)\/roles$/))) {
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const targetId = Number(m[1]);
      const target = await first(db, 'SELECT id, is_boss, active FROM users WHERE id = ?', targetId);
      if (!target || target.is_boss || !target.active) {
        return json({ error: 'Empleado no encontrado.' }, 404);
      }
      const raw = Array.isArray(body && body.roles) ? body.roles : [];
      const roles = [...new Set(raw.map(String))].filter((k) => ROLE_BY_KEY[k]);
      if (roles.length === 0) {
        return json({ error: 'El empleado debe tener al menos un rol.' }, 400);
      }
      const inst = getActiveShift(now);
      const stmts = [
        db.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(targetId),
        ...roles.map((r) =>
          db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)').bind(targetId, r)
        ),
        ...taskStatements(db, targetId, inst, roles),
      ];
      await db.batch(stmts);
      await notifyUser(
        db,
        targetId,
        'roles',
        'Tus roles cambiaron',
        'Tus tareas de hoy ya están actualizadas.'
      );
      return json({ ok: true, roles });
    }

    // ----- Administración: solo para el administrador -----
    const adminOnly = () => json({ error: 'Solo el administrador puede hacer esto.' }, 403);

    // Agregar persona (empleado o jefe), con contraseña opcional.
    if (method === 'POST' && pathname === '/api/admin/users') {
      if (!sess.is_admin) return adminOnly();
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const username = String((body && body.username) || '').trim().toLowerCase();
      if (!USERNAME_RE.test(username)) {
        return json(
          { error: 'Usuario inválido. Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.' },
          400
        );
      }
      const name = String((body && body.name) || '').trim().slice(0, 60);
      if (!name) return json({ error: 'Escribe el nombre de la persona.' }, 400);
      const isBoss = body && body.type === 'jefe' ? 1 : 0;
      let roles = [];
      if (!isBoss) {
        const rawRoles = Array.isArray(body && body.roles) ? body.roles : [];
        roles = [...new Set(rawRoles.map(String))].filter((k) => ROLE_BY_KEY[k]);
        if (roles.length === 0) return json({ error: 'Elige al menos un rol para el empleado.' }, 400);
      }
      const password = body && body.password != null ? String(body.password) : '';
      if (password && password.length < MIN_PASSWORD) {
        return json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` }, 400);
      }
      if (await first(db, 'SELECT id FROM users WHERE username = ?', username)) {
        return json({ error: 'Ya existe una persona con ese usuario.' }, 409);
      }
      const hash = password ? await hashPassword(password) : '!';
      const res = await run(
        db,
        'INSERT INTO users (username, name, password_hash, is_boss, is_admin, active) VALUES (?, ?, ?, ?, 0, 1)',
        username,
        name,
        hash,
        isBoss
      );
      const newId = res.meta && res.meta.last_row_id;
      if (!isBoss && newId) {
        await db.batch(
          roles.map((r) =>
            db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)').bind(newId, r)
          )
        );
      }
      return json({ ok: true, id: newId, username, hasPassword: !!password });
    }

    // Cambiar la contraseña de cualquier persona.
    if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/(\d+)\/password$/))) {
      if (!sess.is_admin) return adminOnly();
      const targetId = Number(m[1]);
      const target = await first(db, 'SELECT id FROM users WHERE id = ?', targetId);
      if (!target) return json({ error: 'Persona no encontrada.' }, 404);
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const password = String((body && body.password) || '');
      if (password.length < MIN_PASSWORD) {
        return json({ error: `La contraseña debe tener al menos ${MIN_PASSWORD} caracteres.` }, 400);
      }
      const hash = await hashPassword(password);
      await run(db, 'UPDATE users SET password_hash = ? WHERE id = ?', hash, targetId);
      // Cierra las sesiones abiertas de esa persona (menos la sesión actual del administrador).
      await run(db, 'DELETE FROM sessions WHERE user_id = ? AND token != ?', targetId, sess.token);
      return json({ ok: true });
    }

    // Quitar a una persona (empleado o jefe).
    if (method === 'DELETE' && (m = pathname.match(/^\/api\/admin\/users\/(\d+)$/))) {
      if (!sess.is_admin) return adminOnly();
      const targetId = Number(m[1]);
      if (targetId === sess.user_id) {
        return json({ error: 'No puedes quitarte a ti mismo.' }, 400);
      }
      const target = await first(db, 'SELECT id, is_admin, active FROM users WHERE id = ?', targetId);
      if (!target) return json({ error: 'Persona no encontrada.' }, 404);
      if (target.is_admin) {
        const others = await first(
          db,
          'SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id != ?',
          targetId
        );
        if (!others || !others.n) return json({ error: 'Debe quedar al menos un administrador.' }, 400);
      }
      await db.batch([
        db.prepare('DELETE FROM notifications WHERE user_id = ?').bind(targetId),
        db.prepare('DELETE FROM help_requests WHERE user_id = ?').bind(targetId),
        db.prepare('DELETE FROM tasks WHERE user_id = ?').bind(targetId),
        db.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(targetId),
        db.prepare('DELETE FROM sessions WHERE user_id = ?').bind(targetId),
        db.prepare('DELETE FROM users WHERE id = ?').bind(targetId),
      ]);
      return json({ ok: true });
    }

    return json({ error: 'Ruta no encontrada.' }, 404);
  } catch (err) {
    console.error('[api] error:', err && err.stack ? err.stack : err);
    return json({ error: 'Error interno.' }, 500);
  }
}
