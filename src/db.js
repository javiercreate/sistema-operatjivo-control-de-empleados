// Base de datos SQLite central (node:sqlite) + respaldos automáticos.

const { DatabaseSync } = require('node:sqlite');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');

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
`);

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
const SEED_USERS = [
  { username: 'jefa', name: 'Laura Méndez', password: 'jefe123', isBoss: 1, roles: [] },
  { username: 'jefe', name: 'Carlos Rivas', password: 'jefe123', isBoss: 1, roles: [] },
  { username: 'luis', name: 'Luis Pérez', password: '1234', isBoss: 0, roles: ['cocina'] },
  { username: 'ana', name: 'Ana Torres', password: '1234', isBoss: 0, roles: ['cocina', 'caja'] },
  { username: 'carmen', name: 'Carmen Díaz', password: '1234', isBoss: 0, roles: ['caja'] },
  { username: 'jose', name: 'José Ramírez', password: '1234', isBoss: 0, roles: ['mesas'] },
  { username: 'maria', name: 'María Silva', password: '1234', isBoss: 0, roles: ['limpieza'] },
  { username: 'pedro', name: 'Pedro Castillo', password: '1234', isBoss: 0, roles: ['inventario'] },
];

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
      const res = insertUser.run(u.username, u.name, hashPassword(u.password), u.isBoss);
      for (const r of u.roles) insertRole.run(Number(res.lastInsertRowid), r);
    }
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

module.exports = { db, hashPassword, verifyPassword, backupNow, DB_PATH, BACKUP_DIR };
