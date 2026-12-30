// Base de datos SQLite central (node:sqlite) + respaldos automáticos.

import { DatabaseSync } from 'node:sqlite';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const DATA_DIR = path.join(ROOT, 'data');
const BACKUP_DIR = path.join(ROOT, 'backups');
fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(BACKUP_DIR, { recursive: true });

const DB_PATH = path.join(DATA_DIR, 'app.db');
const db = new DatabaseSync(DB_PATH);
db.exec('PRAGMA foreign_keys = ON;');
db.exec('PRAGMA busy_timeout = 3000;');

db.exec(`
CREATE TABLE IF NOT EXISTS users (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  username TEXT NOT NULL UNIQUE,
  name TEXT NOT NULL,
  password_hash TEXT NOT NULL,
  is_boss INTEGER NOT NULL DEFAULT 0,
  is_admin INTEGER NOT NULL DEFAULT 0,
  active INTEGER NOT NULL DEFAULT 1
);

CREATE TABLE IF NOT EXISTS user_roles (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role TEXT NOT NULL,
  UNIQUE(user_id, role)
);

CREATE TABLE IF NOT EXISTS sessions (
  token TEXT PRIMARY KEY,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  expires_at INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS tasks (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  template_id TEXT NOT NULL,
  date TEXT NOT NULL,
  shift TEXT NOT NULL,
  title TEXT NOT NULL,
  area TEXT NOT NULL,
  est_min INTEGER NOT NULL,
  deadline_at INTEGER NOT NULL,
  sort_order INTEGER NOT NULL DEFAULT 0,
  status TEXT NOT NULL DEFAULT 'pendiente',
  started_at INTEGER,
  completed_at INTEGER,
  reminder_at INTEGER,
  boss_alert_at INTEGER,
  UNIQUE(user_id, template_id, date, shift)
);
CREATE INDEX IF NOT EXISTS idx_tasks_date_shift ON tasks(date, shift);

CREATE TABLE IF NOT EXISTS help_requests (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  created_at INTEGER NOT NULL,
  resolved_at INTEGER,
  resolved_by INTEGER
);

CREATE TABLE IF NOT EXISTS notifications (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  kind TEXT NOT NULL,
  title TEXT NOT NULL,
  body TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  read_at INTEGER
);

CREATE TABLE IF NOT EXISTS summaries (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  date TEXT NOT NULL,
  shift TEXT NOT NULL,
  shift_label TEXT NOT NULL,
  text TEXT NOT NULL,
  created_at INTEGER NOT NULL,
  UNIQUE(date, shift)
);

CREATE TABLE IF NOT EXISTS app_meta (
  key TEXT PRIMARY KEY,
  value TEXT NOT NULL
);
`);

// Migración para bases creadas antes del acceso de administrador.
const userColumns = db.prepare('PRAGMA table_info(users)').all().map((c) => c.name);
if (!userColumns.includes('is_admin')) {
  db.exec('ALTER TABLE users ADD COLUMN is_admin INTEGER NOT NULL DEFAULT 0');
}

// ---------- contraseñas ----------
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(String(password), salt, 64).toString('hex');
  return `${salt}:${hash}`;
}

function verifyPassword(password, stored) {
  const [salt, hash] = String(stored).split(':');
  if (!salt || !hash) return false;
  const test = crypto.scryptSync(String(password), salt, 64);
  const expected = Buffer.from(hash, 'hex');
  return test.length === expected.length && crypto.timingSafeEqual(test, expected);
}

// ---------- datos iniciales ----------
// Usuarios base del equipo. Las contraseñas no están en el código:
// se crean con `npm run password`; hasta entonces la cuenta queda bloqueada.
const SEED_USERS = [
  { username: 'luisana', name: 'Luisana', isBoss: 1, roles: [] },
  { username: 'anderson', name: 'Anderson', isBoss: 1, roles: [] },
  { username: 'alexander', name: 'Alexander', isBoss: 0, roles: ['cocina'] },
  { username: 'angel', name: 'Angel', isBoss: 0, roles: ['cocina'] },
  { username: 'juan', name: 'Juan', isBoss: 0, roles: ['cocina'] },
  { username: 'luisangely', name: 'Luisangely', isBoss: 0, roles: ['caja'] },
  { username: 'nasareth', name: 'Nasareth', isBoss: 0, roles: ['mesas'] },
  { username: 'david', name: 'David', isBoss: 0, roles: ['mesas'] },
  { username: 'cristian', name: 'Cristian', isBoss: 0, roles: ['mesas'] },
  { username: 'ricardo', name: 'Ricardo', isBoss: 0, roles: ['mesas'] },
  { username: 'herminia', name: 'Herminia', isBoss: 0, roles: ['limpieza', 'cocina'] },
  { username: 'carmen', name: 'Carmen', isBoss: 0, roles: ['limpieza'] },
];

// Hash aleatorio que no corresponde a ninguna contraseña conocida.
function lockedPasswordHash() {
  return hashPassword(crypto.randomBytes(32).toString('hex'));
}

function seedIfEmpty() {
  const row = db.prepare('SELECT COUNT(*) AS n FROM users').get();
  if (row.n > 0) return;
  const insertUser = db.prepare(
    'INSERT INTO users (username, name, password_hash, is_boss, active) VALUES (?, ?, ?, ?, 1)'
  );
  const insertRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)');
  db.exec('BEGIN');
  try {
    for (const u of SEED_USERS) {
      const res = insertUser.run(u.username, u.name, lockedPasswordHash(), u.isBoss);
      for (const r of u.roles) insertRole.run(Number(res.lastInsertRowid), r);
    }
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// Migración: bloquea una sola vez las contraseñas de prueba de versiones anteriores.
function lockLegacyDemoPasswords() {
  const done = db.prepare("SELECT value FROM app_meta WHERE key = 'demo_passwords_locked'").get();
  if (done) return;
  const users = db.prepare('SELECT id FROM users WHERE is_admin = 0').all();
  const setPass = db.prepare('UPDATE users SET password_hash = ? WHERE id = ?');
  const clearSessions = db.prepare('DELETE FROM sessions WHERE user_id = ?');
  db.exec('BEGIN');
  try {
    for (const u of users) {
      setPass.run(lockedPasswordHash(), u.id);
      clearSessions.run(u.id);
    }
    db.prepare("INSERT OR REPLACE INTO app_meta (key, value) VALUES ('demo_passwords_locked', '1')").run();
    db.exec('COMMIT');
  } catch (err) {
    db.exec('ROLLBACK');
    throw err;
  }
}

// ---------- respaldo ----------
function backupNow() {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const file = path.join(BACKUP_DIR, `backup-${stamp}.db`);
    db.exec(`VACUUM INTO '${file.replace(/'/g, "''")}'`);
    const files = fs
      .readdirSync(BACKUP_DIR)
      .filter((f) => f.startsWith('backup-') && f.endsWith('.db'))
      .sort();
    while (files.length > 12) {
      const old = files.shift();
      try { fs.unlinkSync(path.join(BACKUP_DIR, old)); } catch (_) {}
    }
    return file;
  } catch (err) {
    console.error('[respaldo] error:', err.message);
    return null;
  }
}

seedIfEmpty();
lockLegacyDemoPasswords();

export { db, hashPassword, verifyPassword, backupNow, DB_PATH, BACKUP_DIR };
