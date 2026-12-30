// Crea o cambia la contraseña de un usuario del equipo (jefe o empleado).
// La contraseña no está en el código: se escribe en la terminal (sin mostrarse)
// o se pasa con la variable de entorno USER_PASSWORD.
//
// Usos:
//   npm run password                                      (modo guiado)
//   npm run password -- <usuario>                         (cambia su contraseña)
//   npm run password -- <usuario> "<Nombre>" jefe
//   npm run password -- <usuario> "<Nombre>" empleado cocina,caja
//   USER_PASSWORD=... npm run password -- <usuario>       (sin terminal interactiva)

const MIN_LEN = 8;
const USERNAME_RE = /^[a-z0-9._-]{2,30}$/;

function fail(message) {
  console.error(message);
  process.exit(1);
}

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

function roleLabels(roles) {
  return roles.map((r) => `${r.label} (${r.key})`).join(', ');
}

function accessLabel(db, user, roles) {
  if (user.is_admin) return 'Administrador · panel central';
  if (user.is_boss) return 'Jefe · panel central';
  const keys = db
    .prepare('SELECT role FROM user_roles WHERE user_id = ?')
    .all(user.id)
    .map((r) => r.role);
  const labels = roles.filter((r) => keys.includes(r.key)).map((r) => r.label);
  return `Empleado · tareas de ${labels.join(', ') || 'sin roles'}`;
}

function listUsers(db, roles) {
  const users = db.prepare('SELECT * FROM users ORDER BY id').all();
  console.log('Usuarios actuales:');
  for (const u of users) {
    const tag = u.active ? '' : ' (inactivo)';
    console.log(`  ${u.username.padEnd(10)} ${u.name.padEnd(20)} ${accessLabel(db, u, roles)}${tag}`);
  }
  console.log('');
}

function parseRoles(raw, roles) {
  const keys = String(raw || '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
  const valid = keys.filter((k, i) => keys.indexOf(k) === i && roles.some((r) => r.key === k));
  if (valid.length === 0 || valid.length !== keys.length) return null;
  return valid;
}

function parseType(raw) {
  const t = String(raw || '').trim().toLowerCase();
  if (['jefe', 'jefa', 'j'].includes(t)) return 'jefe';
  if (['empleado', 'empleada', 'e'].includes(t)) return 'empleado';
  return null;
}

async function askNewUser(db, roles, username, preset) {
  const isTty = process.stdin.isTTY;
  if (!isTty && (!preset.name || !preset.type)) {
    fail('Sin terminal interactiva. Indica: npm run password -- <usuario> "<Nombre>" jefe|empleado [roles]');
  }

  let name = preset.name;
  while (!name || !name.trim()) {
    name = await askVisible('Nombre completo: ');
  }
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
      roleKeys = parseRoles(preset.roles, roles);
      if (!roleKeys) fail(`Roles inválidos. Usa: ${roles.map((r) => r.key).join(', ')}`);
    } else {
      console.log(`Roles disponibles: ${roleLabels(roles)}`);
      while (roleKeys.length === 0) {
        const raw = await askVisible('Roles (separados por coma): ');
        roleKeys = parseRoles(raw, roles);
        if (!roleKeys) console.log(`Roles inválidos. Usa: ${roles.map((r) => r.key).join(', ')}`);
      }
    }
  }

  return { username, name, type, roleKeys };
}

async function main() {
  const { db, hashPassword } = require('../src/db');
  const { ROLES } = require('../src/data');
  const args = process.argv.slice(2);
  const nonInteractive = process.env.USER_PASSWORD != null;

  if (!process.stdin.isTTY && !nonInteractive && args.length === 0) {
    fail('Sin terminal interactiva. Usa: npm run password -- <usuario> (con USER_PASSWORD)');
  }

  let username;
  if (args[0]) {
    username = args[0].trim().toLowerCase();
  } else {
    listUsers(db, ROLES);
    username = (await askVisible('Usuario a actualizar (o uno nuevo para crearlo): ')).trim().toLowerCase();
  }
  if (!username) fail('No se indicó ningún usuario. No se hizo ningún cambio.');
  if (!USERNAME_RE.test(username)) {
    fail('Usuario inválido. Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.');
  }

  const existing = db.prepare('SELECT * FROM users WHERE username = ?').get(username);
  let newUser = null;

  if (!existing) {
    if (username === 'admin') {
      fail('Para el administrador usa: npm run admin');
    }
    newUser = await askNewUser(db, ROLES, username, {
      name: args[1],
      type: args[2],
      roles: args[3],
    });
  }

  let password = process.env.USER_PASSWORD;
  if (password == null) {
    password = await askHidden('Contraseña (no se mostrará): ');
    const again = await askHidden('Repite la contraseña: ');
    if (password !== again) {
      fail('Las contraseñas no coinciden. No se hizo ningún cambio.');
    }
  }
  if (password.length < MIN_LEN) {
    fail(`La contraseña debe tener al menos ${MIN_LEN} caracteres. No se hizo ningún cambio.`);
  }

  const hash = hashPassword(password);

  if (existing) {
    db.exec('BEGIN');
    try {
      db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(hash, existing.id);
      db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    console.log(`Contraseña actualizada. Usuario: ${username}`);
    console.log('Se cerraron sus sesiones abiertas.');
  } else {
    const isBoss = newUser.type === 'jefe' ? 1 : 0;
    db.exec('BEGIN');
    try {
      const res = db
        .prepare(
          'INSERT INTO users (username, name, password_hash, is_boss, is_admin, active) VALUES (?, ?, ?, ?, 0, 1)'
        )
        .run(username, newUser.name, hash, isBoss);
      const userId = Number(res.lastInsertRowid);
      const insRole = db.prepare('INSERT OR IGNORE INTO user_roles (user_id, role) VALUES (?, ?)');
      for (const r of newUser.roleKeys) insRole.run(userId, r);
      db.exec('COMMIT');
    } catch (err) {
      db.exec('ROLLBACK');
      throw err;
    }
    const kind = isBoss
      ? 'Jefe · acceso total al panel central'
      : `Empleado · tareas de ${newUser.roleKeys
          .map((k) => (ROLES.find((r) => r.key === k) || { label: k }).label)
          .join(', ')}`;
    console.log(`Usuario creado: ${username} (${kind})`);
    console.log('Ya puede entrar con la contraseña que acabas de escribir.');
  }

  db.close();
}

main().catch((err) => {
  console.error('No se pudo guardar la contraseña:', err.message);
  process.exit(1);
});
