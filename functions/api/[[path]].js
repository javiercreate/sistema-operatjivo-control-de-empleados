// API de +58 Turnos para Cloudflare Pages Functions con base de datos D1.
// Toda la lógica de sesión, catálogo de tareas, asignaciones, alertas, cierre y vigilante vive aquí.
// Las horas de los turnos se calculan en hora de Venezuela (UTC-4).

import { ROLES, ROLE_BY_KEY, SHIFTS, SHIFT_BY_KEY, TEMPLATES, TEMPLATE_BY_ID } from '../../src/data.js';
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
const clamp = (n, min, max) => Math.max(min, Math.min(max, n));

function localDateStr(ts) {
  const d = new Date(ts + TZ_OFFSET_MS);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}
function addDays(dateStr, delta) {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + delta));
  return `${dt.getUTCFullYear()}-${pad2(dt.getUTCMonth() + 1)}-${pad2(dt.getUTCDate())}`;
}
function weekdayOf(dateStr) {
  const [y, m, d] = dateStr.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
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
function shiftInstancesAround(now) {
  const today = localDateStr(now);
  const list = [];
  for (const date of [addDays(today, -1), today, addDays(today, 1), addDays(today, 2)]) {
    for (const s of SHIFTS) list.push(shiftInstance(date, s));
  }
  list.sort((a, b) => a.start - b.start);
  let idx = list.findIndex((i) => i.start <= now && now < i.end);
  if (idx < 0) idx = list.length - 1;
  return list.slice(idx, idx + 3);
}
function formatDate(dateStr) {
  const [y, m, d] = dateStr.split('-');
  return `${d}/${m}/${y}`;
}
function hhmmVz(ts) {
  if (ts == null) return '';
  const d = new Date(ts + TZ_OFFSET_MS);
  return `${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}`;
}
function firstName(name) {
  return String(name).split(' ')[0];
}
function shiftDeadlineTime(shiftKey, deadlineMin) {
  const s = SHIFT_BY_KEY[shiftKey];
  if (!s) return '';
  const [sh, sm] = s.start.split(':').map(Number);
  const total = (sh * 60 + sm + Number(deadlineMin || 0)) % 1440;
  return `${pad2(Math.floor(total / 60))}:${pad2(total % 60)}`;
}
function deadlineMinFromTime(shiftKey, timeStr) {
  const s = SHIFT_BY_KEY[shiftKey];
  if (!s) return null;
  const m = /^(\d{1,2}):(\d{2})$/.exec(String(timeStr || ''));
  if (!m) return null;
  const hh = Number(m[1]);
  const mm = Number(m[2]);
  if (hh > 23 || mm > 59) return null;
  const [sh, sm] = s.start.split(':').map(Number);
  const startMin = sh * 60 + sm;
  const t = hh * 60 + mm;
  let diff = (t - startMin + 1440) % 1440;
  if (diff === 0) diff = 0;
  if (diff > 480) return null;
  return diff;
}

// ---------------- catálogo y asignaciones ----------------
function catKey(c) {
  return c.slug || `c${c.id}`;
}
function catalogView(c) {
  let steps = [];
  try {
    const parsed = JSON.parse(c.steps || '[]');
    steps = Array.isArray(parsed) ? parsed : [];
  } catch (_) {
    steps = String(c.steps || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }
  return {
    id: c.id,
    slug: c.slug,
    key: catKey(c),
    title: c.title,
    area: c.area,
    areaLabel: ROLE_BY_KEY[c.area] ? ROLE_BY_KEY[c.area].label : c.area,
    shift: c.shift,
    shiftLabel: SHIFT_BY_KEY[c.shift] ? SHIFT_BY_KEY[c.shift].label : c.shift,
    deadlineMin: c.deadline_min,
    deadline_min: c.deadline_min,
    deadlineTime: shiftDeadlineTime(c.shift, c.deadline_min),
    estMin: c.est_min,
    est_min: c.est_min,
    steps,
    repeat_mode: c.repeat_mode,
    repeat_days: c.repeat_days,
    repeat_hours: c.repeat_hours,
    assign_mode: c.assign_mode,
    repeatMode: c.repeat_mode || 'daily',
    repeatDays: String(c.repeat_days || '')
      .split(',')
      .map((x) => Number(x))
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6),
    repeatHours: c.repeat_hours || null,
    assignMode: c.assign_mode || 'area',
    active: !!c.active,
    createdAt: c.created_at,
    updatedAt: c.updated_at,
  };
}
async function loadCatalog(db) {
  const rows = await all(db, 'SELECT * FROM task_catalog ORDER BY area, shift, deadline_min, id');
  return rows.map(catalogView);
}
async function catalogMaps(db) {
  const list = await loadCatalog(db);
  const map = new Map();
  for (const c of list) {
    map.set(c.key, c);
    map.set(`c${c.id}`, c);
    if (c.slug) map.set(c.slug, c);
  }
  return { list, map };
}
async function loadAssignmentData(db) {
  const [users, roleRows, assignRows] = await Promise.all([
    all(db, 'SELECT id, name, username, active FROM users WHERE is_boss = 0 AND active = 1 ORDER BY name'),
    all(db, 'SELECT user_id, role FROM user_roles'),
    all(db, 'SELECT catalog_id, user_id FROM task_assignees'),
  ]);
  const rolesByUser = new Map();
  for (const r of roleRows) {
    if (!rolesByUser.has(r.user_id)) rolesByUser.set(r.user_id, []);
    rolesByUser.get(r.user_id).push(r.role);
  }
  const assignByCatalog = new Map();
  for (const a of assignRows) {
    if (!assignByCatalog.has(a.catalog_id)) assignByCatalog.set(a.catalog_id, []);
    assignByCatalog.get(a.catalog_id).push(a.user_id);
  }
  return { employees: users, rolesByUser, assignByCatalog };
}
function occurrencesFor(cat, inst) {
  const base = cat.key || catKey(cat);
  if (cat.repeat_mode === 'days') {
    const days = String(cat.repeat_days || '')
      .split(',')
      .map(Number)
      .filter((n) => Number.isInteger(n) && n >= 0 && n <= 6);
    if (!days.includes(weekdayOf(inst.date))) return [];
    return [{ key: base, deadlineAt: inst.start + Number(cat.deadline_min || 0) * 60000, offsetMin: Number(cat.deadline_min || 0) }];
  }
  if (cat.repeat_mode === 'interval') {
    const every = clamp(Number(cat.repeat_hours) || 2, 1, 8);
    const dur = clamp(Number(cat.deadline_min) || 30, 10, 240);
    const list = [];
    for (let h = 0; h < 8; h += every) {
      list.push({ key: `${base}#${h}`, deadlineAt: inst.start + (h * 60 + dur) * 60000, offsetMin: h * 60 + dur });
    }
    return list;
  }
  return [{ key: base, deadlineAt: inst.start + Number(cat.deadline_min || 0) * 60000, offsetMin: Number(cat.deadline_min || 0) }];
}
function sortOrderFor(cat, occ) {
  const idx = ROLES.findIndex((r) => r.key === cat.area);
  return Math.max(0, idx) * 1000 + Math.round(Number(occ.offsetMin || 0));
}
function targetsForCatalog(cat, data) {
  if (!cat.active) return [];
  if (cat.assign_mode === 'specific') {
    const ids = new Set((data.assignByCatalog.get(cat.id) || []).map(Number));
    return data.employees.filter((e) => ids.has(e.id)).map((e) => e.id);
  }
  return data.employees.filter((e) => (data.rolesByUser.get(e.id) || []).includes(cat.area)).map((e) => e.id);
}

// Genera las asignaciones de un turno para todos los empleados. Idempotente:
// la clave única (user_id, template_id, date, shift) evita duplicados.
async function ensureShift(db, inst) {
  const { list } = await catalogMaps(db);
  const data = await loadAssignmentData(db);
  const active = list.filter((c) => c.active && c.shift === inst.key);
  if (!active.length) return;
  const stmts = [];
  for (const cat of active) {
    const targets = targetsForCatalog(cat, data);
    if (!targets.length) continue;
    const occ = occurrencesFor(cat, inst);
    for (const userId of targets) {
      for (const o of occ) {
        stmts.push(
          db
            .prepare(
              `INSERT OR IGNORE INTO tasks
                (user_id, template_id, date, shift, title, area, est_min, deadline_at, sort_order)
               VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
            )
            .bind(userId, o.key, inst.date, inst.key, cat.title, cat.area, cat.est_min, o.deadlineAt, sortOrderFor(cat, o))
        );
      }
    }
  }
  if (stmts.length) await db.batch(stmts);
}
async function ensureUpcoming(db, now) {
  const insts = shiftInstancesAround(now);
  for (const inst of insts) await ensureShift(db, inst);
}

// Sincroniza las tareas pendientes del catálogo editado (turno actual y próximos 2 turnos).
// Las tareas concluidas nunca se borran ni se tocan: son historial.
async function syncCatalogAssignments(db, now, cat) {
  const insts = shiftInstancesAround(now);
  const data = await loadAssignmentData(db);
  const targets = targetsForCatalog(cat, data);
  const stmts = [];
  for (const inst of insts) {
    const rows = await all(
      db,
      `SELECT id, user_id, template_id, status FROM tasks
       WHERE date = ? AND shift = ? AND (template_id = ? OR template_id LIKE ?)`,
      inst.date,
      inst.key,
      cat.key,
      `${cat.key}#%`
    );
    const occ = cat.active && cat.shift === inst.key ? occurrencesFor(cat, inst) : [];
    const occByKey = new Map(occ.map((o) => [o.key, o]));
    for (const r of rows) {
      if (r.status === 'concluida') continue;
      const o = occByKey.get(r.template_id);
      if (!o || !targets.includes(r.user_id)) {
        stmts.push(db.prepare('DELETE FROM tasks WHERE id = ?').bind(r.id));
      } else {
        stmts.push(
          db
            .prepare('UPDATE tasks SET title = ?, area = ?, est_min = ?, deadline_at = ?, sort_order = ? WHERE id = ?')
            .bind(cat.title, cat.area, cat.est_min, o.deadlineAt, sortOrderFor(cat, o), r.id)
        );
      }
    }
    if (cat.active && cat.shift === inst.key) {
      for (const userId of targets) {
        for (const o of occ) {
          stmts.push(
            db
              .prepare(
                `INSERT OR IGNORE INTO tasks
                  (user_id, template_id, date, shift, title, area, est_min, deadline_at, sort_order)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`
              )
              .bind(userId, o.key, inst.date, inst.key, cat.title, cat.area, cat.est_min, o.deadlineAt, sortOrderFor(cat, o))
          );
        }
      }
    }
  }
  if (stmts.length) await db.batch(stmts);
}

// Al quitar un área a una persona, se borran solo sus tareas pendientes de esa área
// en el turno actual y los próximos; las concluidas se conservan como historial.
async function syncRolesTasks(db, userId, oldRoles, newRoles, now) {
  const removed = oldRoles.filter((r) => !newRoles.includes(r));
  const insts = shiftInstancesAround(now);
  const stmts = [];
  if (removed.length) {
    const marks = removed.map(() => '?').join(',');
    for (const inst of insts) {
      stmts.push(
        db
          .prepare(
            `DELETE FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND status != 'concluida' AND area IN (${marks})`
          )
          .bind(userId, inst.date, inst.key, ...removed)
      );
    }
  }
  if (stmts.length) await db.batch(stmts);
  for (const inst of insts) await ensureShift(db, inst);
}

function taskView(t, catMap, now) {
  const late = t.status !== 'concluida' && now > t.deadline_at;
  const cat = catMap.get(t.template_id) || catMap.get(String(t.template_id)) || null;
  return {
    id: t.id,
    title: t.title,
    area: t.area,
    areaLabel: ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area,
    status: t.status,
    estMin: t.est_min,
    deadlineAt: t.deadline_at,
    deadlineLabel: hhmmVz(t.deadline_at),
    isLate: late,
    minutesLate: late ? Math.max(1, Math.floor((now - t.deadline_at) / 60000)) : 0,
    completedAt: t.completed_at,
    completedLabel: t.completed_at ? hhmmVz(t.completed_at) : null,
    steps: cat ? cat.steps : [],
    reopenedAt: t.reopened_at || null,
    reopenedByName: t.reopened_by_name || null,
  };
}
function summarizeTasks(rows, now) {
  const total = rows.length;
  const done = rows.filter((t) => t.status === 'concluida').length;
  const late = rows.filter((t) => t.status !== 'concluida' && now > t.deadline_at).length;
  return { total, done, late, pending: total - done, pct: total ? Math.round((done / total) * 100) : 0 };
}

// ---------------- estado por tipo de usuario ----------------
async function employeeState(db, user, now, opts = {}) {
  const inst = getActiveShift(now);
  await ensureShift(db, inst);
  const roleRows = await all(db, 'SELECT role FROM user_roles WHERE user_id = ?', user.id);
  const roleKeys = ROLES.map((r) => r.key).filter((k) => roleRows.some((r) => r.role === k));
  const { map: catMap } = await catalogMaps(db);
  let rows = [];
  if (roleKeys.length) {
    const marks = roleKeys.map(() => '?').join(',');
    rows = await all(
      db,
      `SELECT * FROM tasks WHERE user_id = ? AND date = ? AND shift = ? AND area IN (${marks})
       ORDER BY deadline_at, sort_order, id`,
      user.id,
      inst.date,
      inst.key,
      ...roleKeys
    );
  }
  const help = await first(
    db,
    'SELECT id FROM help_requests WHERE user_id = ? AND resolved_at IS NULL ORDER BY id DESC LIMIT 1',
    user.id
  );
  const tasks = rows.map((t) => taskView(t, catMap, now));
  return {
    user: { id: user.id, name: user.name, username: user.username, isBoss: false },
    roles: roleKeys.map((k) => ROLE_BY_KEY[k]),
    shift: {
      key: inst.key,
      label: inst.label,
      hours: inst.hours,
      date: inst.date,
      progressPct: Math.max(0, Math.min(100, Math.floor(((now - inst.start) / (inst.end - inst.start)) * 100))),
    },
    summary: summarizeTasks(rows, now),
    tasks,
    help: { active: !!help },
    readonly: !!opts.readonly,
  };
}

async function bossState(db, user, now) {
  const inst = getActiveShift(now);
  await ensureShift(db, inst);

  const employees = await all(
    db,
    'SELECT id, username, name FROM users WHERE is_boss = 0 AND active = 1 ORDER BY name'
  );
  const { map: catMap } = await catalogMaps(db);
  const rows = await all(
    db,
    `SELECT t.*, u.name AS user_name FROM tasks t JOIN users u ON u.id = t.user_id
     WHERE t.date = ? AND t.shift = ? ORDER BY t.deadline_at, t.id`,
    inst.date,
    inst.key
  );

  // Última reapertura de cada tarea (quién y cuándo).
  const reopenLogs = await all(
    db,
    `SELECT l.task_id, l.reopened_at, u.name AS reopened_by_name
     FROM task_reopen_log l
     JOIN users u ON u.id = l.reopened_by
     WHERE l.id IN (SELECT MAX(id) FROM task_reopen_log GROUP BY task_id)`
  );
  const reopenByTask = new Map(reopenLogs.map((l) => [l.task_id, l]));
  for (const r of rows) {
    const l = reopenByTask.get(r.id);
    if (l) {
      r.reopened_at = l.reopened_at;
      r.reopened_by_name = l.reopened_by_name;
    }
  }

  const roleRows = await all(db, 'SELECT user_id, role FROM user_roles');
  const rolesByUser = new Map();
  for (const r of roleRows) {
    if (!rolesByUser.has(r.user_id)) rolesByUser.set(r.user_id, []);
    rolesByUser.get(r.user_id).push(r.role);
  }
  const orderRoles = (keys) => ROLES.map((r) => r.key).filter((k) => keys.includes(k));

  const totals = summarizeTasks(rows, now);

  const byArea = ROLES.map((r) => {
    const list = rows.filter((t) => t.area === r.key);
    const d = list.filter((t) => t.status === 'concluida').length;
    const assignedPeople = employees.filter((e) => (rolesByUser.get(e.id) || []).includes(r.key)).length;
    const configured = list.length > 0 || assignedPeople > 0;
    return {
      key: r.key,
      label: r.label,
      total: list.length,
      done: d,
      pct: list.length ? Math.round((d / list.length) * 100) : 0,
      late: list.filter((t) => t.status !== 'concluida' && now > t.deadline_at).length,
      configured,
    };
  });

  const employeeStats = employees.map((e) => {
    const list = rows.filter((t) => t.user_id === e.id);
    const st = summarizeTasks(list, now);
    const roles = orderRoles(rolesByUser.get(e.id) || []);
    return {
      id: e.id,
      name: e.name,
      username: e.username,
      roles,
      areaLabels: roles.map((k) => (ROLE_BY_KEY[k] ? ROLE_BY_KEY[k].label : k)),
      ...st,
    };
  });

  const teams = employeeStats.map((e) => ({ id: e.id, name: e.name, username: e.username, roles: e.roles }));

  // Alertas de ayuda.
  const helpAlerts = (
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

  // Alertas de atraso agrupadas por tarea (no repetidas por persona).
  const lateRows = rows.filter((t) => t.status !== 'concluida' && now > t.deadline_at);
  const groupMap = new Map();
  for (const t of lateRows) {
    const key = `${t.title}|${t.area}`;
    if (!groupMap.has(key)) {
      groupMap.set(key, {
        key,
        title: t.title,
        area: t.area,
        areaLabel: ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area,
        count: 0,
        deadlineAt: t.deadline_at,
        deadlineLabel: hhmmVz(t.deadline_at),
        minutesLate: 0,
        employees: [],
      });
    }
    const g = groupMap.get(key);
    const mins = Math.max(1, Math.floor((now - t.deadline_at) / 60000));
    g.count += 1;
    g.minutesLate = Math.max(g.minutesLate, mins);
    if (t.deadline_at < g.deadlineAt) {
      g.deadlineAt = t.deadline_at;
      g.deadlineLabel = hhmmVz(t.deadline_at);
    }
    g.employees.push({
      id: t.user_id,
      name: t.user_name,
      taskId: t.id,
      minutesLate: mins,
      deadlineAt: t.deadline_at,
      deadlineLabel: hhmmVz(t.deadline_at),
    });
  }
  const lateGroups = [...groupMap.values()].sort((a, b) => b.minutesLate - a.minutesLate);
  for (const g of lateGroups) g.employees.sort((a, b) => b.minutesLate - a.minutesLate);

  const flatLate = lateRows
    .map((t) => ({
      type: 'late',
      id: t.id,
      title: t.title,
      areaLabel: ROLE_BY_KEY[t.area] ? ROLE_BY_KEY[t.area].label : t.area,
      employee: t.user_name,
      minutesLate: Math.max(1, Math.floor((now - t.deadline_at) / 60000)),
    }))
    .sort((a, b) => b.minutesLate - a.minutesLate);

  // Lista completa de personas para el panel de administración.
  let members = null;
  if (user.is_admin || user.is_boss) {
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

  const noPasswordCountRow = await first(
    db,
    "SELECT COUNT(*) AS n FROM users WHERE active = 1 AND (password_hash = '!' OR password_hash = '')"
  );

  const summaryRows = await all(
    db,
    'SELECT date, shift, shift_label, text, created_at, pct, done, total, late, data_json FROM summaries ORDER BY created_at DESC LIMIT 10'
  );
  const summaries = summaryRows.map((s) => {
    let data = null;
    try {
      data = s.data_json ? JSON.parse(s.data_json) : null;
    } catch (_) {
      data = null;
    }
    const sh = SHIFT_BY_KEY[s.shift];
    return {
      date: s.date,
      dateLabel: formatDate(s.date),
      shift: s.shift,
      shiftLabel: s.shift_label,
      endTime: sh ? sh.end : '',
      heading: `Cierre del turno ${s.shift_label}: ${sh ? sh.end : ''}`,
      text: s.text,
      createdAt: s.created_at,
      pct: s.pct == null ? null : s.pct,
      done: s.done == null ? null : s.done,
      total: s.total == null ? null : s.total,
      late: s.late == null ? null : s.late,
      data,
    };
  });

  return {
    user: { id: user.id, name: user.name, username: user.username, isBoss: true, isAdmin: !!user.is_admin },
    shift: {
      key: inst.key,
      label: inst.label,
      hours: inst.hours,
      date: inst.date,
      progressPct: Math.max(0, Math.min(100, Math.floor(((now - inst.start) / (inst.end - inst.start)) * 100))),
    },
    summary: { ...totals, byArea },
    employees: employeeStats,
    alerts: [...helpAlerts, ...flatLate],
    helpAlerts,
    lateGroups,
    lateCount: lateRows.length,
    lateDistinct: lateGroups.length,
    team: teams,
    members,
    allRoles: ROLES,
    summaries,
    noPasswordCount: noPasswordCountRow ? noPasswordCountRow.n : 0,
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
  const late = rows.filter((t) =>
    t.status === 'concluida' ? t.completed_at && t.completed_at > t.deadline_at : inst.end > t.deadline_at
  ).length;
  const pending = rows.filter((t) => t.status !== 'concluida');
  const pct = Math.round((done / total) * 100);

  const byArea = ROLES.map((r) => {
    const list = rows.filter((t) => t.area === r.key);
    const d = list.filter((t) => t.status === 'concluida').length;
    return {
      key: r.key,
      label: r.label,
      done: d,
      total: list.length,
      pct: list.length ? Math.round((d / list.length) * 100) : 0,
    };
  });

  const empMap = new Map();
  for (const t of rows) {
    if (!empMap.has(t.user_name)) {
      empMap.set(t.user_name, { name: t.user_name, done: 0, total: 0, late: 0 });
    }
    const e = empMap.get(t.user_name);
    e.total += 1;
    if (t.status === 'concluida') e.done += 1;
    if (t.status === 'concluida' ? t.completed_at && t.completed_at > t.deadline_at : inst.end > t.deadline_at) {
      e.late += 1;
    }
  }
  const byEmployee = [...empMap.values()].map((e) => ({
    ...e,
    pct: e.total ? Math.round((e.done / e.total) * 100) : 0,
  }));

  const areaLine = byArea
    .filter((a) => a.total > 0)
    .map((a) => `${a.label}: ${a.done}/${a.total}`)
    .join(' · ');

  const lines = [];
  lines.push(`Cierre del turno ${inst.label}: ${inst.end ? SHIFT_BY_KEY[inst.key].end : ''} · ${formatDate(inst.date)}`);
  lines.push(`Tareas concluidas: ${done} de ${total} (${pct}%). Atrasadas: ${late}.`);
  if (areaLine) lines.push(areaLine);
  if (pending.length) {
    const list = pending
      .slice(0, 6)
      .map((t) => `${t.title} (${firstName(t.user_name)})`)
      .join('; ');
    lines.push(`Pendientes (${pending.length}): ${list}${pending.length > 6 ? '…' : ''}`);
  } else {
    lines.push('Sin tareas pendientes.');
  }
  const closedHelps = await helpsClosedToday(db, inst);
  if (closedHelps) lines.push(`Se atendieron ${closedHelps} pedido(s) de ayuda.`);

  const res = await run(
    db,
    `INSERT OR IGNORE INTO summaries (date, shift, shift_label, text, created_at, pct, done, total, late, data_json)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    inst.date,
    inst.key,
    inst.label,
    lines.join('\n'),
    Date.now(),
    pct,
    done,
    total,
    late,
    JSON.stringify({ byArea, byEmployee })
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
  await ensureShift(db, inst);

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

// ---------------- catálogo: validación y guardado ----------------
function parseCatalogBody(body, existing) {
  if (!body || typeof body !== 'object') return { error: 'Datos inválidos.' };
  const title = String(body.title || '').trim().slice(0, 80);
  if (!title) return { error: 'Escribe el nombre de la tarea.' };
  const area = String(body.area || '');
  if (!ROLE_BY_KEY[area]) return { error: 'Elige un área válida.' };
  const shift = String(body.shift || '');
  if (!SHIFT_BY_KEY[shift]) return { error: 'Elige un turno válido.' };

  let deadlineMin = existing ? existing.deadline_min : 60;
  if (body.deadlineTime) {
    const dm = deadlineMinFromTime(shift, body.deadlineTime);
    if (dm === null) return { error: 'La hora límite debe estar dentro del turno.' };
    deadlineMin = dm;
  }
  const estMin = clamp(Number(body.estMin) || (existing ? existing.est_min : 30), 5, 240);

  let steps = [];
  if (Array.isArray(body.steps)) {
    steps = body.steps.map((s) => String(s).trim()).filter(Boolean);
  } else {
    steps = String(body.steps || '')
      .split('\n')
      .map((s) => s.trim())
      .filter(Boolean);
  }

  const repeatMode = ['daily', 'days', 'interval'].includes(body.repeatMode) ? body.repeatMode : 'daily';
  let repeatDays = '';
  let repeatHours = null;
  if (repeatMode === 'days') {
    const arr = Array.isArray(body.repeatDays)
      ? [...new Set(body.repeatDays.map(Number).filter((n) => Number.isInteger(n) && n >= 0 && n <= 6))]
      : [];
    if (!arr.length) return { error: 'Elige al menos un día de la semana.' };
    repeatDays = arr.join(',');
  } else if (repeatMode === 'interval') {
    repeatHours = clamp(Number(body.repeatHours) || 2, 1, 8);
  }

  const assignMode = body.assignMode === 'specific' ? 'specific' : 'area';
  const userIds =
    assignMode === 'specific' && Array.isArray(body.userIds)
      ? [...new Set(body.userIds.map(Number).filter((n) => Number.isInteger(n)))]
      : [];
  if (assignMode === 'specific' && userIds.length === 0) {
    return { error: 'Elige al menos una persona para asignar la tarea.' };
  }

  const active = body.active === undefined ? (existing ? existing.active : 1) : body.active ? 1 : 0;

  return {
    data: {
      title,
      area,
      shift,
      deadline_min: deadlineMin,
      est_min: estMin,
      steps: JSON.stringify(steps),
      repeat_mode: repeatMode,
      repeat_days: repeatDays,
      repeat_hours: repeatHours,
      assign_mode: assignMode,
      active,
    },
    userIds,
  };
}

async function saveCatalogAssignees(db, catalogId, assignMode, userIds) {
  const stmts = [db.prepare('DELETE FROM task_assignees WHERE catalog_id = ?').bind(catalogId)];
  if (assignMode === 'specific') {
    for (const uid of userIds) {
      stmts.push(
        db.prepare('INSERT OR IGNORE INTO task_assignees (catalog_id, user_id) VALUES (?, ?)').bind(catalogId, uid)
      );
    }
  }
  await db.batch(stmts);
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
      const user = { id: sess.user_id, name: sess.name, username: sess.username, is_admin: sess.is_admin, is_boss: sess.is_boss };
      const state = sess.is_boss ? await bossState(db, user, now) : await employeeState(db, user, now);
      return json(state);
    }

    let m;

    // Empleado: iniciar tarea (pasar a En proceso).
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

    // Empleado: marcar concluida (guarda la hora en D1; no vuelve sola a pendiente).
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

    // Jefe: vista en vivo de un empleado (mismo contenido que ve el empleado, solo lectura).
    if (method === 'GET' && (m = pathname.match(/^\/api\/employees\/(\d+)\/live$/))) {
      const target = await first(db, 'SELECT id, name, username, is_boss, active FROM users WHERE id = ?', Number(m[1]));
      if (!target || target.is_boss || !target.active) {
        return json({ error: 'Empleado no encontrado.' }, 404);
      }
      const state = await employeeState(db, target, now, { readonly: true });
      return json(state);
    }

    // Jefe: catálogo editable de tareas.
    if (method === 'GET' && pathname === '/api/catalog') {
      const list = await loadCatalog(db);
      const data = await loadAssignmentData(db);
      const assignRows = await all(db, 'SELECT catalog_id, user_id FROM task_assignees');
      const byCat = new Map();
      for (const a of assignRows) {
        if (!byCat.has(a.catalog_id)) byCat.set(a.catalog_id, []);
        byCat.get(a.catalog_id).push(a.user_id);
      }
      return json({
        catalog: list.map((c) => ({ ...c, userIds: byCat.get(c.id) || [] })),
        employees: data.employees.map((e) => ({
          id: e.id,
          name: e.name,
          roles: ROLES.map((r) => r.key).filter((k) => (data.rolesByUser.get(e.id) || []).includes(k)),
        })),
        allRoles: ROLES,
        shifts: SHIFTS,
      });
    }

    if (method === 'POST' && pathname === '/api/catalog') {
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const parsed = parseCatalogBody(body, null);
      if (parsed.error) return json({ error: parsed.error }, 400);
      const d = parsed.data;
      const res = await run(
        db,
        `INSERT INTO task_catalog
          (slug, title, area, shift, deadline_min, est_min, steps, repeat_mode, repeat_days, repeat_hours, assign_mode, active, created_at, updated_at)
         VALUES (NULL, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        d.title,
        d.area,
        d.shift,
        d.deadline_min,
        d.est_min,
        d.steps,
        d.repeat_mode,
        d.repeat_days,
        d.repeat_hours,
        d.assign_mode,
        d.active,
        now,
        now
      );
      const newId = Number(res.meta && res.meta.last_row_id);
      if (!newId) return json({ error: 'No se pudo guardar la tarea.' }, 500);
      await run(db, 'UPDATE task_catalog SET slug = ? WHERE id = ?', `c${newId}`, newId);
      await saveCatalogAssignees(db, newId, d.assign_mode, parsed.userIds);
      const saved = await first(db, 'SELECT * FROM task_catalog WHERE id = ?', newId);
      const cat = catalogView(saved);
      await syncCatalogAssignments(db, now, cat);
      return json({ ok: true, id: newId, task: cat });
    }

    if (method === 'PUT' && (m = pathname.match(/^\/api\/catalog\/(\d+)$/))) {
      const id = Number(m[1]);
      const existingRow = await first(db, 'SELECT * FROM task_catalog WHERE id = ?', id);
      if (!existingRow) return json({ error: 'Tarea del catálogo no encontrada.' }, 404);
      const existing = catalogView(existingRow);
      let body;
      try {
        body = await request.json();
      } catch (_) {
        return json({ error: 'JSON inválido' }, 400);
      }
      const parsed = parseCatalogBody(body, existing);
      if (parsed.error) return json({ error: parsed.error }, 400);
      const d = parsed.data;
      await run(
        db,
        `UPDATE task_catalog SET title = ?, area = ?, shift = ?, deadline_min = ?, est_min = ?, steps = ?,
           repeat_mode = ?, repeat_days = ?, repeat_hours = ?, assign_mode = ?, active = ?, updated_at = ?
         WHERE id = ?`,
        d.title,
        d.area,
        d.shift,
        d.deadline_min,
        d.est_min,
        d.steps,
        d.repeat_mode,
        d.repeat_days,
        d.repeat_hours,
        d.assign_mode,
        d.active,
        now,
        id
      );
      await saveCatalogAssignees(db, id, d.assign_mode, parsed.userIds);
      const saved = await first(db, 'SELECT * FROM task_catalog WHERE id = ?', id);
      const cat = catalogView(saved);
      await syncCatalogAssignments(db, now, cat);
      return json({ ok: true, id, task: cat });
    }

    // Activar o desactivar una tarea del catálogo (nunca borra historial).
    if (method === 'POST' && (m = pathname.match(/^\/api\/catalog\/(\d+)\/toggle$/))) {
      const id = Number(m[1]);
      const row = await first(db, 'SELECT * FROM task_catalog WHERE id = ?', id);
      if (!row) return json({ error: 'Tarea del catálogo no encontrada.' }, 404);
      let body = {};
      try {
        body = await request.json();
      } catch (_) {
        body = {};
      }
      const nextActive = body && body.active !== undefined ? (body.active ? 1 : 0) : row.active ? 0 : 1;
      await run(db, 'UPDATE task_catalog SET active = ?, updated_at = ? WHERE id = ?', nextActive, now, id);
      const saved = await first(db, 'SELECT * FROM task_catalog WHERE id = ?', id);
      const cat = catalogView(saved);
      await syncCatalogAssignments(db, now, cat);
      return json({ ok: true, id, active: cat.active });
    }

    // Jefe: reabrir una tarea concluida (queda registro de quién y cuándo).
    if (method === 'POST' && (m = pathname.match(/^\/api\/tasks\/(\d+)\/reopen$/))) {
      const id = Number(m[1]);
      const task = await first(db, 'SELECT * FROM tasks WHERE id = ?', id);
      if (!task) return json({ error: 'Tarea no encontrada.' }, 404);
      if (task.status === 'concluida') {
        const prevCompleted = task.completed_at;
        await db.batch([
          db
            .prepare(
              "UPDATE tasks SET status = 'pendiente', completed_at = NULL, started_at = NULL, reminder_at = NULL, boss_alert_at = NULL WHERE id = ?"
            )
            .bind(id),
          db
            .prepare(
              'INSERT INTO task_reopen_log (task_id, reopened_by, reopened_at, prev_completed_at) VALUES (?, ?, ?, ?)'
            )
            .bind(id, sess.user_id, now, prevCompleted),
        ]);
      }
      return json({ ok: true });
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

    // Jefe: guardar áreas de un empleado (asignar o quitar áreas).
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
      const oldRows = await all(db, 'SELECT role FROM user_roles WHERE user_id = ?', targetId);
      const oldRoles = ROLES.map((r) => r.key).filter((k) => oldRows.some((r) => r.role === k));
      const raw = Array.isArray(body && body.roles) ? body.roles : [];
      const roles = [...new Set(raw.map(String))].filter((k) => ROLE_BY_KEY[k]);
      if (roles.length === 0) {
        return json({ error: 'El empleado debe tener al menos un área.' }, 400);
      }
      await db.batch([
        db.prepare('DELETE FROM user_roles WHERE user_id = ?').bind(targetId),
        ...roles.map((r) =>
          db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)').bind(targetId, r)
        ),
      ]);
      await syncRolesTasks(db, targetId, oldRoles, roles, now);
      await notifyUser(db, targetId, 'roles', 'Tus áreas cambiaron', 'Tus tareas de hoy ya están actualizadas.');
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
        if (roles.length === 0) return json({ error: 'Elige al menos un área para el empleado.' }, 400);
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
        await ensureUpcoming(db, now);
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
        db.prepare('DELETE FROM task_assignees WHERE user_id = ?').bind(targetId),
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
