-- Personal real del local: reemplaza las cuentas de ejemplo por el equipo real.
-- Todas las cuentas nacen bloqueadas ('!'): las contraseñas se crean desde el
-- panel de administración o con `npm run cloud:password` / `npm run cloud:admin`.

DELETE FROM user_roles WHERE user_id IN
  (SELECT id FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro'));
DELETE FROM notifications WHERE user_id IN
  (SELECT id FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro'));
DELETE FROM help_requests WHERE user_id IN
  (SELECT id FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro'));
DELETE FROM tasks WHERE user_id IN
  (SELECT id FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro'));
DELETE FROM sessions WHERE user_id IN
  (SELECT id FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro'));
DELETE FROM users WHERE username IN ('jefa', 'jefe', 'luis', 'ana', 'carmen', 'jose', 'maria', 'pedro');

INSERT OR IGNORE INTO users (username, name, password_hash, is_boss, is_admin, active) VALUES
  ('luisana', 'Luisana', '!', 1, 0, 1),
  ('anderson', 'Anderson', '!', 1, 0, 1),
  ('nasareth', 'Nasareth', '!', 0, 0, 1),
  ('angel', 'Angel', '!', 0, 0, 1),
  ('alexander', 'Alexander', '!', 0, 0, 1),
  ('juan', 'Juan', '!', 0, 0, 1),
  ('david', 'David', '!', 0, 0, 1),
  ('cristian', 'Cristian', '!', 0, 0, 1),
  ('ricardo', 'Ricardo', '!', 0, 0, 1),
  ('luisangely', 'Luisangely', '!', 0, 0, 1),
  ('herminia', 'Herminia', '!', 0, 0, 1),
  ('carmen', 'Carmen', '!', 0, 0, 1);

-- Roles por área:
--   cocina: Alexander (cocinero), Angel (parrillero), Juan (papero),
--           Herminia (limpieza y preparación)
--   caja:   Luisangely (cajera)
--   mesas:  Nasareth (mesonera), David, Cristian (mesoneros), Ricardo (bartender)
--   limpieza: Herminia, Carmen (hogar)
--   Luisana y Anderson son jefes (ven el panel central, no tienen roles de área).
INSERT OR IGNORE INTO user_roles (user_id, role)
SELECT id, 'cocina' FROM users WHERE username IN ('alexander', 'angel', 'juan', 'herminia');
INSERT OR IGNORE INTO user_roles (user_id, role)
SELECT id, 'caja' FROM users WHERE username = 'luisangely';
INSERT OR IGNORE INTO user_roles (user_id, role)
SELECT id, 'mesas' FROM users WHERE username IN ('nasareth', 'david', 'cristian', 'ricardo');
INSERT OR IGNORE INTO user_roles (user_id, role)
SELECT id, 'limpieza' FROM users WHERE username IN ('herminia', 'carmen');
