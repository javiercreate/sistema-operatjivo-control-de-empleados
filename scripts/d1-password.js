// Crea o cambia la contraseña de un usuario en la base D1 de Cloudflare.
// La contraseña no se escribe en el código ni se muestra en pantalla: se escribe
// en la terminal (modo oculto) o se pasa con USER_PASSWORD / ADMIN_PASSWORD.
// El hash se calcula en esta computadora y se envía a Cloudflare con wrangler.
//
// Usos:
//   npm run cloud:password                                   (modo guiado, en la nube)
//   npm run cloud:password -- <usuario> "Nombre" jefe|empleado [roles]
//   USER_PASSWORD=... npm run cloud:password -- <usuario>
//   npm run cloud:admin                                      (crea/cambia admin)
//   node scripts/d1-password.js --local <usuario> ...        (D1 local de wrangler)

import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { hashPassword } from '../src/security.js';
import { ROLES } from '../src/data.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.join(__dirname, '..');
const TMP_DIR = path.join(ROOT, '.cloud-tmp');
const MIN_LEN = 8;
const USERNAME_RE = /^[a-z0-9._-]{2,30}$/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

function dbNameFromConfig() {
  try {
    const toml = fs.readFileSync(path.join(ROOT, 'wrangler.toml'), 'utf8');
    const m = toml.match(/database_name\s*=\s*"([^"]+)"/);
    if (m) return m[1];
  } catch (_) {
    /* usa el nombre por defecto */
  }
  return 'mas58-turnos';
}

const DB_NAME = dbNameFromConfig();

// ---------- wrangler ----------
function runWrangler(sql, { local, json }) {
  const scope = local ? '--local' : '--remote';
  const options = {
    cwd: ROOT,
    encoding: 'utf8',
    shell: process.platform === 'win32',
    env: { ...process.env, WRANGLER_SEND_METRICS: 'false' },
    maxBuffer: 20 * 1024 * 1024,
  };
  let res;

  if (json) {
    // Las consultas van por --command para recibir las filas en JSON.
    // En Windows se envuelve el SQL en comillas dobles para que cmd.exe lo tome como un solo argumento.
    const sqlArg = process.platform === 'win32' ? `--command="${sql}"` : `--command=${sql}`;
    res = spawnSync('npx', ['wrangler', 'd1', 'execute', DB_NAME, scope, '--json', sqlArg], options);
  } else {
    fs.mkdirSync(TMP_DIR, { recursive: true });
    const rel = `.cloud-tmp/${process.pid}-${Date.now()}-${Math.random().toString(16).slice(2)}.sql`;
    const file = path.join(ROOT, rel);
    fs.writeFileSync(file, sql, 'utf8');
    try {
      res = spawnSync(
        'npx',
        ['wrangler', 'd1', 'execute', DB_NAME, scope, `--file=${rel}`, '--yes'],
        options
      );
    } finally {
      try {
        fs.unlinkSync(file);
      } catch (_) {
        /* archivo temporal ya borrado */
      }
    }
  }

  const out = (res.stdout || '').trim();
  const err = (res.stderr || '').trim();
  if (res.error) throw new Error(res.error.message);
  if (res.status !== 0) {
    const detail = (err || out).split('\n').slice(-8).join('\n');
    throw new Error(detail || `wrangler terminó con código ${res.status}`);
  }
  if (!json) return [];
  const start = out.indexOf('[');
  const end = out.lastIndexOf(']');
  if (start === -1 || end === -1) throw new Error('Respuesta inesperada de wrangler.');
  const parsed = JSON.parse(out.slice(start, end + 1));
  const block = Array.isArray(parsed) ? parsed[0] : parsed;
  return (block && block.results) || [];
}

const query = (sql, opts) => runWrangler(sql, { ...opts, json: true });
const execute = (sql, opts) => runWrangler(sql, { ...opts, json: false });

// ---------- entrada por terminal ----------
function askRaw(question, hidden) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };
    const onData = (chunk) => {
      for (const ch of chunk) {
        if (ch === '\u0003') {
          cleanup();
          stdout.write('\n');
          process.exit(130);
        } else if (ch === '\r' || ch === '\n') {
          cleanup();
          stdout.write('\n');
          resolve(value);
          return;
        } else if (ch === '\u007f' || ch === '\b') {
          if (value.length) {
            value = value.slice(0, -1);
            if (!hidden) stdout.write('\b \b');
          }
        } else if (ch >= ' ') {
          value += ch;
          if (!hidden) stdout.write(ch);
        }
      }
    };
    stdin.on('data', onData);
  });
}
const askVisible = (question) => askRaw(question, false);
const askHidden = (question) => askRaw(question, true);

// ---------- utilidades ----------
const sqlStr = (s) => `'${String(s).replace(/'/g, "''")}'`;

function parseRoles(raw) {
  const keys = String(raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const valid = keys.filter((k, i) => keys.indexOf(k) === i && ROLES.some((r) => r.key === k));
  if (valid.length === 0 || valid.length !== keys.length) return null;
  return valid;
}

function parseType(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (['jefe', 'jefa', 'j'].includes(t)) return 'jefe';
  if (['empleado', 'empleada', 'e'].includes(t)) return 'empleado';
  return null;
}

function accessLabel(user, rolesByUser) {
  if (user.is_admin) return 'Administrador · panel central';
  if (user.is_boss) return 'Jefe · panel central';
  const labels = ROLES.filter((r) => (rolesByUser || []).includes(r.key)).map((r) => r.label);
  return `Empleado · tareas de ${labels.join(', ') || 'sin roles'}`;
}

async function listUsers(opts) {
  const rows = query(
    `SELECT u.username, u.name, u.is_boss, u.is_admin, u.active,
            (SELECT GROUP_CONCAT(role, ',') FROM user_roles r WHERE r.user_id = u.id) AS roles
     FROM users u ORDER BY u.id;`,
    opts
  );
  if (!rows.length) {
    console.log('No hay usuarios todavía. Aplica la migración: npm run cloud:migrate');
    return;
  }
  console.log('Usuarios actuales en D1:');
  for (const u of rows) {
    const tag = u.active ? '' : ' (inactivo)';
    const roles = u.roles ? String(u.roles).split(',') : [];
    console.log(`  ${String(u.username).padEnd(10)} ${String(u.name).padEnd(20)} ${accessLabel(u, roles)}${tag}`);
  }
  console.log('');
}

async function askNewUser(username, preset) {
  const isTty = process.stdin.isTTY;
  if (!isTty && (!preset.name || !preset.type)) {
    fail('Sin terminal interactiva. Indica: npm run cloud:password -- <usuario> "Nombre" jefe|empleado [roles]');
  }
  let name = preset.name;
  while (!name || !name.trim()) name = await askVisible('Nombre completo: ');
  name = name.trim();

  let type = parseType(preset.type);
  while (!type) {
    const raw = await askVisible('Tipo de acceso (jefe / empleado): ');
    type = parseType(raw);
    if (!type) console.log('Escribe "jefe" o "empleado".');
  }

  let roleKeys = [];
  if (type === 'empleado') {
    if (preset.roles) {
      roleKeys = parseRoles(preset.roles);
      if (!roleKeys) fail(`Roles inválidos. Usa: ${ROLES.map((r) => r.key).join(', ')}`);
    } else {
      console.log(`Roles disponibles: ${ROLES.map((r) => `${r.label} (${r.key})`).join(', ')}`);
      while (roleKeys.length === 0) {
        const raw = await askVisible('Roles (separados por coma): ');
        roleKeys = parseRoles(raw);
        if (!roleKeys) console.log(`Roles inválidos. Usa: ${ROLES.map((r) => r.key).join(', ')}`);
      }
    }
  }
  return { username, name, type, roleKeys };
}

async function main() {
  const opts = { local: false };
  let admin = false;
  const args = [];
  for (const a of process.argv.slice(2)) {
    if (a === '--local') opts.local = true;
    else if (a === '--remote') opts.local = false;
    else if (a === '--admin') admin = true;
    else args.push(a);
  }
  const scopeLabel = opts.local ? 'D1 local (wrangler)' : 'D1 de Cloudflare (remoto)';

  if (!process.stdin.isTTY && process.env.USER_PASSWORD == null && process.env.ADMIN_PASSWORD == null && !admin) {
    fail('Sin terminal interactiva. Usa: USER_PASSWORD=... npm run cloud:password -- <usuario>');
  }

  // ---------- administrador ----------
  if (admin) {
    let password = process.env.ADMIN_PASSWORD ?? process.env.USER_PASSWORD;
    if (password == null) {
      password = await askHidden('Contraseña del administrador (no se mostrará): ');
      const again = await askHidden('Repite la contraseña: ');
      if (password !== again) fail('Las contraseñas no coinciden. No se hizo ningún cambio.');
    }
    if (password.length < MIN_LEN) {
      fail(`La contraseña debe tener al menos ${MIN_LEN} caracteres. No se hizo ningún cambio.`);
    }
    const hash = await hashPassword(password);
    execute(
      `INSERT INTO users (username, name, password_hash, is_boss, is_admin, active)
       VALUES ('admin', 'Administrador', ${sqlStr(hash)}, 1, 1, 1)
       ON CONFLICT(username) DO UPDATE SET
         password_hash = excluded.password_hash,
         name = excluded.name,
         is_boss = 1,
         is_admin = 1,
         active = 1;
       DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = 'admin');`,
      opts
    );
    console.log(`Administrador actualizado en ${scopeLabel}. Usuario: admin`);
    console.log('Se cerraron sus sesiones abiertas.');
    return;
  }

  // ---------- jefe o empleado ----------
  let username;
  if (args[0]) {
    username = args[0].trim().toLowerCase();
  } else {
    await listUsers(opts);
    username = (await askVisible('Usuario a actualizar (o uno nuevo para crearlo): ')).trim().toLowerCase();
  }
  if (!username) fail('No se indicó ningún usuario. No se hizo ningún cambio.');
  if (!USERNAME_RE.test(username)) {
    fail('Usuario inválido. Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.');
  }
  if (username === 'admin') fail('Para el administrador usa: npm run cloud:admin');

  let existing;
  try {
    existing = query(`SELECT id, username, name, is_boss, is_admin, active FROM users WHERE username = ${sqlStr(username)};`, opts)[0];
  } catch (err) {
    fail(
      `No se pudo leer la base D1. ¿Ya aplicaste la migración (npm run cloud:migrate) y entraste con "npx wrangler login"?\n${err.message}`
    );
  }

  let newUser = null;
  if (!existing) {
    newUser = await askNewUser(username, { name: args[1], type: args[2], roles: args[3] });
  }

  let password = process.env.USER_PASSWORD;
  if (password == null) {
    password = await askHidden('Contraseña (no se mostrará): ');
    const again = await askHidden('Repite la contraseña: ');
    if (password !== again) fail('Las contraseñas no coinciden. No se hizo ningún cambio.');
  }
  if (password.length < MIN_LEN) {
    fail(`La contraseña debe tener al menos ${MIN_LEN} caracteres. No se hizo ningún cambio.`);
  }

  const hash = await hashPassword(password);

  if (existing) {
    execute(
      `UPDATE users SET password_hash = ${sqlStr(hash)} WHERE username = ${sqlStr(username)};
       DELETE FROM sessions WHERE user_id = (SELECT id FROM users WHERE username = ${sqlStr(username)});`,
      opts
    );
    console.log(`Contraseña actualizada en ${scopeLabel}. Usuario: ${username}`);
    console.log('Se cerraron sesiones abiertas.');
  } else {
    const isBoss = newUser.type === 'jefe' ? 1 : 0;
    const roleSql = newUser.roleKeys
      .map(
        (r) =>
          `INSERT OR IGNORE INTO user_roles (user_id, role) SELECT id, ${sqlStr(r)} FROM users WHERE username = ${sqlStr(username)};`
      )
      .join('\n');
    execute(
      `INSERT INTO users (username, name, password_hash, is_boss, is_admin, active)
       VALUES (${sqlStr(username)}, ${sqlStr(newUser.name)}, ${sqlStr(hash)}, ${isBoss}, 0, 1);
       ${roleSql}`,
      opts
    );
    const kind = isBoss
      ? 'Jefe · acceso total al panel central'
      : `Empleado · tareas de ${newUser.roleKeys
          .map((k) => (ROLES.find((r) => r.key === k) || { label: k }).label)
          .join(', ')}`;
    console.log(`Usuario creado en ${scopeLabel}: ${username} (${kind})`);
    console.log('Ya puede entrar con la contraseña que acabas de escribir.');
  }
}

main().catch((err) => {
  console.error('No se pudo guardar en D1:', err.message);
  process.exit(1);
});
