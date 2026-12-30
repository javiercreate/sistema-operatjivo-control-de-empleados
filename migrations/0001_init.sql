-- Base de datos de +58 Turnos en Cloudflare D1.
-- Las contraseñas no están aquí: las cuentas nacen bloqueadas ('!') y cada
-- persona recibe su contraseña con `npm run cloud:password` o `npm run cloud:admin`.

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

-- Cuentas base del equipo, bloqueadas hasta que el usuario cree su contraseña.
INSERT OR IGNORE INTO users (id, username, name, password_hash, is_boss, is_admin, active) VALUES
  (1, 'jefa', 'Laura Méndez', '!', 1, 0, 1),
  (2, 'jefe', 'Carlos Rivas', '!', 1, 0, 1),
  (3, 'luis', 'Luis Pérez', '!', 0, 0, 1),
  (4, 'ana', 'Ana Torres', '!', 0, 0, 1),
  (5, 'carmen', 'Carmen Díaz', '!', 0, 0, 1),
  (6, 'jose', 'José Ramírez', '!', 0, 0, 1),
  (7, 'maria', 'María Silva', '!', 0, 0, 1),
  (8, 'pedro', 'Pedro Castillo', '!', 0, 0, 1);

INSERT OR IGNORE INTO user_roles (user_id, role) VALUES
  (3, 'cocina'),
  (4, 'cocina'),
  (4, 'caja'),
  (5, 'caja'),
  (6, 'mesas'),
  (7, 'limpieza'),
  (8, 'inventario');

INSERT OR IGNORE INTO app_meta (key, value) VALUES ('demo_passwords_locked', '1');
