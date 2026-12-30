// Servidor de la app: HTTP + API + SSE (tiempo real) + vigilante automático.

import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { db, verifyPassword, hashPassword, backupNow } from './db.js';
import { ROLES, ROLE_BY_KEY, SHIFTS, TEMPLATES, TEMPLATE_BY_ID } from './data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const PUBLIC_DIR = path.join(ROOT, 'public');
const PORT = Number(process.env.PORT) || 3000;
const SESSION_MS = (Number(process.env.SESSION_HOURS) || 12) * 60 * 60 * 1000;
const SHIFT_MS = 8 * 60 * 60 * 1000;
const BOSS_ALERT_DELAY_MS = 15 * 60 * 1000;
const WATCHDOG_MS = 15 * 1000;
const BACKUP_EVERY_MS = 6 * 60 * 60 * 1000;

// ---------------- tiempo / turnos ----------------
const pad2 = (n) => String(n).padStart(2, '0');

function localDateStr(ts) {
  const d = new Date(ts);
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return localDateStr(new Date(y, m - 1, d + delta).getTime());
}
function atTime(dateStr, hhmm) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const [hh, mm] = hhmm.split(':').map(Number);
  return new Date(y, m - 1, d, hh, mm, 0, 0).getTime();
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
  const all = [];
  for (const date of [addDays(today, -1), today]) {
    for (const s of SHIFTS) all.push(shiftInstance(date, s));
  }
  return all.find((i) => i.start <= now && now < i.end);
}
function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}
function firstName(name) {
  return String(name).split(' ')[0];
}

// ---------------- tareas ----------------
function getUserRoleKeys(userId) {
  const keys = db
    .prepare('SELECT role FROM user_roles WHERE user_id = ?')
    .all(userId)
    .map((r) => r.role);
  return ROLES.map((r) => r.key).filter((k) => keys.includes(k));
}

// Genera (o actualiza) las tareas de hoy del turno activo para un empleado.
// Si el empleado tiene varios roles ve las tareas de todos, sin duplicados.
function ensureTasksForUser(userId, inst) {
  const roles = getUserRoleKeys(userId);
  if (roles.length === 0) {
    db.prepare('DELETE FROM tasks WHERE user_id = ? AND date = ? AND shift = ?').run(
      userId,
      inst.date,
      inst.key
    );
    return;
  }
  const marks = roles.map(() => '?').join(',');
  db.prepare(
    `DELETE FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND area NOT IN (${marks})`
  ).run(userId, inst.date, inst.key, ...roles);

  const ins = db.prepare(
    `INSERT OR IGNORE INTO tasks
      (user_id, template_id, date, shift, title, area, est_min, deadline_at, sort_order)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
  );
  const roleIdx = (r) => ROLES.findIndex((x) => x.key === r);
  for (const t of TEMPLATES) {
    if (t.shift !== inst.key || !roles.includes(t.role)) continue;
    ins.run(
      userId,
      t.id,
      inst.date,
      inst.key,
      t.title,
      t.role,
      t.minutes,
      inst.start + t.deadlineMin * 60000,
      roleIdx(t.role) * 100 + t.order
    );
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
function employeeState(user, now) {
  const inst = getActiveShift(now);
  ensureTasksForUser(user.id, inst);
  const roleKeys = getUserRoleKeys(user.id);
  let rows = [];
  if (roleKeys.length) {
    const marks = roleKeys.map(() => '?').join(',');
    rows = db
      .prepare(
        `SELECT * FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND area IN (${marks})
         ORDER BY sort_order, id`
      )
      .all(user.id, inst.date, inst.key, ...roleKeys);
  }
  const progressPct = Math.max(
    0,
    Math.min(100, Math.floor(((now - inst.start) / (inst.end - inst.start)) * 100))
  );
  const help = db
    .prepare(
      'SELECT id FROM help_requests WHERE user_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1'
    )
    .get(user.id);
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

function bossState(user, now) {
  const inst = getActiveShift(now);
  const employees = db
    .prepare('SELECT id, username, name FROM users WHERE is_boss = 0 AND active = 1 ORDER BY name')
    .all();
  for (const e of employees) ensureTasksForUser(e.id, inst);

  const rows = db
    .prepare(
      `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
       WHERE t.date = ? AND t.shift = ? ORDER BY t.deadline_at, t.id`
    )
    .all(inst.date, inst.key);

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

  const helps = db
    .prepare(
      `SELECT h.id, h.created_at, u.name FROM help_requests h JOIN users u ON u.id = h.user_id
       WHERE h.resolved_at IS NULL ORDER BY h.id`
    )
    .all()
    .map((h) => ({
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

  const team = employees.map((e) => ({
    id: e.id,
    name: e.name,
    username: e.username,
    roles: getUserRoleKeys(e.id),
  }));

  // Lista completa de personas para el panel de administración.
  let members = null;
  if (user.is_admin) {
    members = db
      .prepare('SELECT id, username, name, is_boss, is_admin, active, password_hash FROM users ORDER BY is_boss DESC, name')
      .all()
      .map((u) => ({
        id: u.id,
        username: u.username,
        name: u.name,
        isBoss: !!u.is_boss,
        isAdmin: !!u.is_admin,
        active: !!u.active,
        hasPassword: !!u.password_hash && u.password_hash !== '!',
        roles: u.is_boss ? [] : getUserRoleKeys(u.id),
      }));
  }

  const summaries = db
    .prepare(
      'SELECT date, shift, shift_label, text, created_at FROM summaries ORDER BY created_at DESC LIMIT 8'
    )
    .all()
    .map((s) => ({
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
function createSession(userId) {
  const token = crypto.randomBytes(24).toString('hex');
  const now = Date.now();
  db.prepare('INSERT INTO sessions (token, user_id, created_at, expires_at) VALUES (?, ?, ?, ?)').run(
    token,
    userId,
    now,
    now + SESSION_MS
  );
  return token;
}

function getSession(token) {
  if (!token) return null;
  const now = Date.now();
  const row = db
    .prepare(
      `SELECT s.token, s.user_id, s.expires_at, u.name, u.username, u.is_boss, u.is_admin, u.active
       FROM sessions s JOIN users u ON u.id = s.user_id WHERE s.token = ?`
    )
    .get(token);
  if (!row) return null;
  if (row.expires_at <= now || !row.active) {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(token);
    return null;
  }
  return row;
}

// ---------------- tiempo real (SSE) ----------------
const clients = new Set();

function sseSend(client, event, data) {
  try {
    client.res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
  } catch (_) {
    /* conexión cerrada */
  }
}
function refreshAll() {
  for (const c of clients) sseSend(c, 'refresh', { t: Date.now() });
}
function sendNotifyToUser(userId, payload) {
  for (const c of clients) if (c.userId === userId) sseSend(c, 'notify', payload);
}
function sendNotifyToBosses(payload) {
  for (const c of clients) if (c.isBoss) sseSend(c, 'notify', payload);
}

function notifyUser(userId, kind, title, body) {
  db.prepare(
    'INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)'
  ).run(userId, kind, title, body, Date.now());
  sendNotifyToUser(userId, { kind, title, body });
}
function notifyBosses(kind, title, body) {
  const now = Date.now();
  const bosses = db.prepare('SELECT id FROM users WHERE is_boss = 1 AND active = 1').all();
  const ins = db.prepare(
    'INSERT INTO notifications (user_id, kind, title, body, created_at) VALUES (?, ?, ?, ?, ?)'
  );
  for (const b of bosses) ins.run(b.id, kind, title, body, now);
  sendNotifyToBosses({ kind, title, body });
}

// ---------------- vigilante (agente de apoyo) ----------------
function summaryExists(date, shift) {
  return !!db.prepare('SELECT id FROM summaries WHERE date = ? AND shift = ?').get(date, shift);
}

function generateSummary(inst) {
  if (summaryExists(inst.date, inst.key)) return;
  const rows = db
    .prepare(
      `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
       WHERE t.date = ? AND t.shift = ?`
    )
    .all(inst.date, inst.key);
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
  if (helpsClosedToday(inst)) lines.push(`Se atendieron ${helpsClosedToday(inst)} pedido(s) de ayuda.`);

  const res = db
    .prepare(
      'INSERT OR IGNORE INTO summaries (date, shift, shift_label, text, created_at) VALUES (?, ?, ?, ?, ?)'
    )
    .run(inst.date, inst.key, inst.label, lines.join('\n'), Date.now());

  if (res.changes > 0) {
    notifyBosses(
      'resumen',
      'Resumen de cierre listo',
      `Turno ${inst.label} · ${formatDate(inst.date)}: ${done} de ${total} tareas concluidas (${pct}%).`
    );
  }
}

function helpsClosedToday(inst) {
  const row = db
    .prepare(
      'SELECT COUNT(*) AS n FROM help_requests WHERE created_at >= ? AND created_at < ? AND resolved_at IS NOT NULL'
    )
    .get(inst.start, inst.end);
  return row.n;
}

function tick() {
  try {
    const now = Date.now();
    const inst = getActiveShift(now);
    const employees = db.prepare('SELECT id, name FROM users WHERE active = 1 AND is_boss = 0').all();
    for (const u of employees) ensureTasksForUser(u.id, inst);

    // 1) Recordatorio amable al empleado cuando una tarea se atrasa.
    const dueReminders = db
      .prepare(
        `SELECT t.* FROM tasks t WHERE t.date = ? AND t.shift = ? AND t.status != 'concluida'
         AND t.reminder_at IS NULL AND t.deadline_at < ?`
      )
      .all(inst.date, inst.key, now);
    for (const t of dueReminders) {
      const u = db.prepare('SELECT name FROM users WHERE id = ?').get(t.user_id);
      const mins = Math.max(1, Math.floor((now - t.deadline_at) / 60000));
      const body = `Hola ${firstName(u ? u.name : '')}, recuerda concluir «${t.title}». Ya pasó el tiempo estimado${mins > 1 ? ` (${mins} min)` : ''}. Si necesitas apoyo, toca «Necesito ayuda».`;
      db.prepare('UPDATE tasks SET reminder_at = ? WHERE id = ?').run(now, t.id);
      notifyUser(t.user_id, 'recordatorio', 'Recordatorio', body);
    }

    // 2) Aviso a los jefes si sigue atrasada.
    const dueBoss = db
      .prepare(
        `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
         WHERE t.date = ? AND t.shift = ? AND t.status != 'concluida'
         AND t.boss_alert_at IS NULL AND t.reminder_at IS NOT NULL AND t.deadline_at + ? < ?`
      )
      .all(inst.date, inst.key, BOSS_ALERT_DELAY_MS, now);
    for (const t of dueBoss) {
      const mins = Math.max(1, Math.floor((now - t.deadline_at) / 60000));
      db.prepare('UPDATE tasks SET boss_alert_at = ? WHERE id = ?').run(now, t.id);
      const area = ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area;
      notifyBosses(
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
        if (i.end <= now && !summaryExists(i.date, i.key)) generateSummary(i);
      }
    }

    // 4) Limpieza de sesiones vencidas.
    db.prepare('DELETE FROM sessions WHERE expires_at < ?').run(now);
  } catch (err) {
    console.error('[vigilante] error:', err);
  }
}

// ---------------- HTTP ----------------
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
};

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
  });
  res.end(body);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let raw = '';
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > 200000) {
        reject(new Error('Cuerpo demasiado grande'));
        req.destroy();
        return;
      }
      raw += chunk;
    });
    req.on('end', () => {
      if (!raw) return resolve({});
      try {
        resolve(JSON.parse(raw));
      } catch (_) {
        reject(new Error('JSON inválido'));
      }
    });
    req.on('error', reject);
  });
}

function authFromReq(req, url) {
  let token = '';
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) token = header.slice(7).trim();
  if (!token && url) token = url.searchParams.get('token') || '';
  return getSession(token);
}

function serveStatic(req, res, pathname) {
  let rel;
  try {
    rel = decodeURIComponent(pathname);
  } catch (_) {
    res.writeHead(400);
    res.end('Solicitud inválida');
    return;
  }
  if (rel === '/') rel = '/index.html';
  const filePath = path.normalize(path.join(PUBLIC_DIR, rel));
  if (filePath !== PUBLIC_DIR && !filePath.startsWith(PUBLIC_DIR + path.sep)) {
    res.writeHead(403, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Prohibido');
    return;
  }
  fs.stat(filePath, (err, st) => {
    if (err || !st.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      res.end('No encontrado');
      return;
    }
    const ext = path.extname(filePath).toLowerCase();
    const cache = ['.jpg', '.jpeg', '.png', '.svg', '.ico'].includes(ext)
      ? 'public, max-age=86400'
      : 'no-cache';
    res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream', 'Cache-Control': cache });
    fs.createReadStream(filePath).pipe(res);
  });
}

function handleEvents(req, res, url) {
  const sess = authFromReq(req, url);
  if (!sess) {
    res.writeHead(401, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Sesión vencida');
    return;
  }
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    Connection: 'keep-alive',
    'X-Accel-Buffering': 'no',
  });
  res.write('retry: 3000\n\n');
  res.write('event: hello\ndata: {}\n\n');

  const client = {
    res,
    userId: sess.user_id,
    isBoss: !!sess.is_boss,
    expiresAt: sess.expires_at,
  };
  clients.add(client);
  const ping = setInterval(() => {
    try {
      res.write(': ping\n\n');
    } catch (_) {}
  }, 25000);
  const closeAtExpiry = setTimeout(
    () => {
      try {
        res.end();
      } catch (_) {}
    },
    Math.max(1000, sess.expires_at - Date.now())
  );
  req.on('close', () => {
    clearInterval(ping);
    clearTimeout(closeAtExpiry);
    clients.delete(client);
  });
}

async function handleApi(req, res, url) {
  const { pathname } = url;
  const method = req.method || 'GET';

  if (method === 'GET' && pathname === '/api/health') {
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'POST' && pathname === '/api/login') {
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
    const username = String(body.username || '').trim().toLowerCase();
    const password = String(body.password || '');
    const user = db
      .prepare('SELECT * FROM users WHERE username = ? AND active = 1')
      .get(username);
    if (!user || !verifyPassword(password, user.password_hash)) {
      return sendJson(res, 401, { error: 'Usuario o contraseña incorrectos.' });
    }
    const token = createSession(user.id);
    return sendJson(res, 200, {
      token,
      user: { id: user.id, name: user.name, username: user.username, isBoss: !!user.is_boss, isAdmin: !!user.is_admin },
    });
  }

  // A partir de aquí se requiere sesión válida.
  const sess = authFromReq(req, null);
  if (!sess) return sendJson(res, 401, { error: 'Sesión vencida. Vuelve a entrar.' });
  const now = Date.now();

  if (method === 'POST' && pathname === '/api/logout') {
    db.prepare('DELETE FROM sessions WHERE token = ?').run(sess.token);
    return sendJson(res, 200, { ok: true });
  }

  if (method === 'GET' && pathname === '/api/notifications') {
    const rows = db
      .prepare(
        'SELECT id, kind, title, body FROM notifications WHERE user_id = ? AND read_at IS NULL ORDER BY id DESC LIMIT 20'
      )
      .all(sess.user_id);
    if (rows.length) {
      db.prepare('UPDATE notifications SET read_at = ? WHERE user_id = ? AND read_at IS NULL').run(
        now,
        sess.user_id
      );
      rows.reverse();
    }
    return sendJson(res, 200, { notifications: rows });
  }

  if (method === 'GET' && pathname === '/api/state') {
    const user = { id: sess.user_id, name: sess.name, username: sess.username, is_admin: sess.is_admin };
    const state = sess.is_boss ? bossState(user, now) : employeeState(user, now);
    return sendJson(res, 200, state);
  }

  let m;

  // Empleado: iniciar tarea (al abrir la guía).
  if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/(\d+)\/start$/))) {
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(m[1]));
    if (!task || task.user_id !== sess.user_id) {
      return sendJson(res, 404, { error: 'Tarea no encontrada.' });
    }
    if (task.status === 'pendiente') {
      db.prepare(
        "UPDATE tasks SET status = 'en_curso', started_at = COALESCE(started_at, ?) WHERE id = ?"
      ).run(now, task.id);
      refreshAll();
    }
    return sendJson(res, 200, { ok: true });
  }

  // Empleado: marcar concluida.
  if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/(\d+)\/complete$/))) {
    const task = db.prepare('SELECT * FROM tasks WHERE id = ?').get(Number(m[1]));
    if (!task || task.user_id !== sess.user_id) {
      return sendJson(res, 404, { error: 'Tarea no encontrada.' });
    }
    if (task.status !== 'concluida') {
      db.prepare(
        "UPDATE tasks SET status = 'concluida', completed_at = ?, started_at = COALESCE(started_at, ?) WHERE id = ?"
      ).run(now, now, task.id);
      refreshAll();
    }
    return sendJson(res, 200, { ok: true });
  }

  // Empleado: necesito ayuda.
  if (method === 'POST' && pathname === '/api/help') {
    const existing = db
      .prepare('SELECT id FROM help_requests WHERE user_id = ? AND resolved_at IS NULL')
      .get(sess.user_id);
    if (!existing) {
      db.prepare('INSERT INTO help_requests (user_id, created_at) VALUES (?, ?)').run(
        sess.user_id,
        now
      );
      notifyBosses('ayuda', 'Alguien pide ayuda', `${sess.name} necesita ayuda ahora.`);
      refreshAll();
    }
    return sendJson(res, 200, { ok: true, active: true });
  }

  if (!sess.is_boss) {
    return sendJson(res, 403, { error: 'No tienes permiso para esta acción.' });
  }

  // Jefe: atender pedido de ayuda.
  if (method === 'POST' && (m = pathname.match(/^\/api\/help\/(\d+)\/resolve$/))) {
    db.prepare(
      'UPDATE help_requests SET resolved_at = ?, resolved_by = ? WHERE id = ? AND resolved_at IS NULL'
    ).run(now, sess.user_id, Number(m[1]));
    refreshAll();
    return sendJson(res, 200, { ok: true });
  }

  // Jefe: guardar roles de un empleado.
  if (method === 'PUT' && (m = pathname.match(/^\/api\/team\/(\d+)\/roles$/))) {
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
    const targetId = Number(m[1]);
    const target = db
      .prepare('SELECT id, is_boss, active FROM users WHERE id = ?')
      .get(targetId);
    if (!target || target.is_boss || !target.active) {
      return sendJson(res, 404, { error: 'Empleado no encontrado.' });
    }
    const raw = Array.isArray(body.roles) ? body.roles : [];
    const roles = [...new Set(raw.map(String))].filter((k) => ROLE_BY_KEY[k]);
    if (roles.length === 0) {
      return sendJson(res, 400, { error: 'El empleado debe tener al menos un rol.' });
    }
    const inst = getActiveShift(now);
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetId);
      const ins = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)');
      for (const r of roles) ins.run(targetId, r);
      ensureTasksForUser(targetId, inst);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('[roles] error:', err);
      return sendJson(res, 500, { error: 'No se pudieron guardar los roles.' });
    }
    notifyUser(
      targetId,
      'roles',
      'Tus roles cambiaron',
      'Tus tareas de hoy ya están actualizadas.'
    );
    refreshAll();
    return sendJson(res, 200, { ok: true, roles });
  }

  // ----- Administración: solo para el administrador -----
  const forbidden = () => sendJson(res, 403, { error: 'Solo el administrador puede hacer esto.' });

  // Agregar persona (empleado o jefe), con contraseña opcional.
  if (method === 'POST' && pathname === '/api/admin/users') {
    if (!sess.is_admin) return forbidden();
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
    const username = String(body.username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{2,30}$/.test(username)) {
      return sendJson(res, 400, {
        error: 'Usuario inválido. Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.',
      });
    }
    const name = String(body.name || '').trim().slice(0, 60);
    if (!name) return sendJson(res, 400, { error: 'Escribe el nombre de la persona.' });
    const isBoss = body.type === 'jefe' ? 1 : 0;
    let roles = [];
    if (!isBoss) {
      const rawRoles = Array.isArray(body.roles) ? body.roles : [];
      roles = [...new Set(rawRoles.map(String))].filter((k) => ROLE_BY_KEY[k]);
      if (roles.length === 0) return sendJson(res, 400, { error: 'Elige al menos un rol para el empleado.' });
    }
    const password = body.password != null ? String(body.password) : '';
    if (password && password.length < 8) {
      return sendJson(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    if (db.prepare('SELECT id FROM users WHERE username = ?').get(username)) {
      return sendJson(res, 409, { error: 'Ya existe una persona con ese usuario.' });
    }
    const hash = password ? hashPassword(password) : '!';
    db.exec('BEGIN');
    try {
      const info = db
        .prepare('INSERT INTO users (username, name, password_hash, is_boss, is_admin, active) VALUES (?, ?, ?, ?, 0, 1)')
        .run(username, name, hash, isBoss);
      const newId = Number(info.lastInsertRowid);
      const ins = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)');
      for (const r of roles) ins.run(newId, r);
      db.exec('COMMIT');
      refreshAll();
      return sendJson(res, 200, { ok: true, id: newId, username, hasPassword: !!password });
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('[admin] error:', err);
      return sendJson(res, 500, { error: 'No se pudo crear la persona.' });
    }
  }

  // Cambiar la contraseña de cualquier persona.
  if (method === 'POST' && (m = pathname.match(/^\/api\/admin\/users\/(\d+)\/password$/))) {
    if (!sess.is_admin) return forbidden();
    const targetId = Number(m[1]);
    const target = db.prepare('SELECT id FROM users WHERE id = ?').get(targetId);
    if (!target) return sendJson(res, 404, { error: 'Persona no encontrada.' });
    let body;
    try {
      body = await readBody(req);
    } catch (e) {
      return sendJson(res, 400, { error: e.message });
    }
    const password = String(body.password || '');
    if (password.length < 8) {
      return sendJson(res, 400, { error: 'La contraseña debe tener al menos 8 caracteres.' });
    }
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hashPassword(password), targetId);
    db.prepare('DELETE FROM sessions WHERE user_id = ? AND token != ?').run(targetId, sess.token);
    refreshAll();
    return sendJson(res, 200, { ok: true });
  }

  // Quitar a una persona (empleado o jefe).
  if (method === 'DELETE' && (m = pathname.match(/^\/api\/admin\/users\/(\d+)$/))) {
    if (!sess.is_admin) return forbidden();
    const targetId = Number(m[1]);
    if (targetId === sess.user_id) {
      return sendJson(res, 400, { error: 'No puedes quitarte a ti mismo.' });
    }
    const target = db.prepare('SELECT id, is_admin, active FROM users WHERE id = ?').get(targetId);
    if (!target) return sendJson(res, 404, { error: 'Persona no encontrada.' });
    if (target.is_admin) {
      const others = db
        .prepare('SELECT COUNT(*) AS n FROM users WHERE is_admin = 1 AND active = 1 AND id != ?')
        .get(targetId);
      if (!others || !others.n) return sendJson(res, 400, { error: 'Debe quedar al menos un administrador.' });
    }
    db.exec('BEGIN');
    try {
      db.prepare('DELETE FROM notifications WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM help_requests WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM tasks WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM user_roles WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(targetId);
      db.prepare('DELETE FROM users WHERE id = ?').run(targetId);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      console.error('[admin] error:', err);
      return sendJson(res, 500, { error: 'No se pudo quitar la persona.' });
    }
    refreshAll();
    return sendJson(res, 200, { ok: true });
  }

  return sendJson(res, 404, { error: 'Ruta no encontrada.' });
}

const server = http.createServer((req, res) => {
  let url;
  try {
    url = new URL(req.url, 'http://localhost');
  } catch (_) {
    res.writeHead(400);
    res.end('Solicitud inválida');
    return;
  }
  if (url.pathname === '/api/events' && req.method === 'GET') {
    return handleEvents(req, res, url);
  }
  if (url.pathname.startsWith('/api/')) {
    handleApi(req, res, url).catch((err) => {
      console.error('[api] error:', err);
      if (!res.headersSent) sendJson(res, 500, { error: 'Error interno.' });
    });
    return;
  }
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { 'Content-Type': 'text/plain; charset=utf-8' });
    res.end('Método no permitido');
    return;
  }
  serveStatic(req, res, url.pathname);
});

server.listen(PORT, '0.0.0.0', () => {
  const nets = os.networkInterfaces();
  const ips = [];
  for (const list of Object.values(nets)) {
    for (const n of list || []) {
      if (n.family === 'IPv4' && !n.internal) ips.push(n.address);
    }
  }
  console.log(`+58 Turnos activo en:`);
  console.log(`  Local:  http://localhost:${PORT}`);
  for (const ip of ips) console.log(`  Teléfono (misma red): http://${ip}:${PORT}`);
  if (!db.prepare('SELECT id FROM users WHERE is_admin = 1 AND active = 1').get()) {
    console.log('  Aviso: aún no hay administrador. Crea su contraseña con: npm run admin');
  }
  tick();
  const b = backupNow();
  if (b) console.log(`Respaldo inicial: ${b}`);
});

setInterval(tick, WATCHDOG_MS);
setInterval(() => {
  const b = backupNow();
  if (b) console.log(`Respaldo automático: ${b}`);
}, BACKUP_EVERY_MS);
