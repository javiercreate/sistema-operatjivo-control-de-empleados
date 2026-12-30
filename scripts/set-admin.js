// Crea o cambia la contraseña del administrador.
// La contraseña no está en el código: se escribe en la terminal (sin mostrarse)
// o se pasa con la variable de entorno ADMIN_PASSWORD.

const ADMIN_USER = 'admin';
const ADMIN_NAME = 'Administrador';
const MIN_LEN = 8;

function askHidden(question) {
  return new Promise((resolve) => {
    const stdin = process.stdin;
    const stdout = process.stdout;
    stdout.write(question);
    let value = '';
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');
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
          value = value.slice(0, -1);
        } else if (ch >= ' ') {
          value += ch;
        }
      }
    };
    const cleanup = () => {
      stdin.setRawMode(false);
      stdin.pause();
      stdin.removeListener('data', onData);
    };
    stdin.on('data', onData);
  });
}

async function main() {
  const { db, hashPassword } = require('../src/db');

  let password = process.env.ADMIN_PASSWORD;
  if (password == null) {
    if (!process.stdin.isTTY) {
      console.error('Sin terminal interactiva. Usa el comando en una terminal o define ADMIN_PASSWORD.');
      process.exit(1);
    }
    password = await askHidden('Contraseña del administrador (no se mostrará): ');
    const again = await askHidden('Repite la contraseña: ');
    if (password !== again) {
      console.error('Las contraseñas no coinciden. No se hizo ningún cambio.');
      process.exit(1);
    }
  }

  if (password.length < MIN_LEN) {
    console.error(`La contraseña debe tener al menos ${MIN_LEN} caracteres. No se hizo ningún cambio.`);
    process.exit(1);
  }

  const hash = hashPassword(password);
  const existing = db.prepare('SELECT id FROM users WHERE username = ?').get(ADMIN_USER);

  if (existing) {
    db.prepare(
      'UPDATE users SET password_hash = ?, name = ?, is_boss = 1, is_admin = 1, active = 1 WHERE id = ?'
    ).run(hash, ADMIN_NAME, existing.id);
    db.prepare('DELETE FROM sessions WHERE user_id = ?').run(existing.id);
    console.log(`Contraseña del administrador actualizada. Usuario: ${ADMIN_USER}`);
    console.log('Se cerraron las sesiones abiertas del administrador.');
  } else {
    db.prepare(
      'INSERT INTO users (username, name, password_hash, is_boss, is_admin, active) VALUES (?, ?, ?, 1, 1, 1)'
    ).run(ADMIN_USER, ADMIN_NAME, hash);
    console.log(`Administrador creado. Usuario: ${ADMIN_USER}`);
  }
  console.log('Entra al panel central con ese usuario y la contraseña que acabas de escribir.');
  db.close();
}

main().catch((err) => {
  console.error('No se pudo guardar la contraseña:', err.message);
  process.exit(1);
});
