// Prueba de punta a punta contra el servidor en marcha (npm start).
// Uso: node scripts/smoke-test.js
const BASE = process.env.BASE_URL || 'http://localhost:3000';
const EMP_USER = process.env.TEST_EMP_USER;
const EMP_PASS = process.env.TEST_EMP_PASS;
const OTHER_USER = process.env.TEST_OTHER_USER;
const OTHER_PASS = process.env.TEST_OTHER_PASS;
const BOSS_USER = process.env.TEST_BOSS_USER;
const BOSS_PASS = process.env.TEST_BOSS_PASS;
if (!EMP_USER || !EMP_PASS || !OTHER_USER || !OTHER_PASS || !BOSS_USER || !BOSS_PASS) {
  console.error(
    'Faltan credenciales de prueba. Define TEST_EMP_USER, TEST_EMP_PASS, TEST_OTHER_USER, TEST_OTHER_PASS, TEST_BOSS_USER y TEST_BOSS_PASS.'
  );
  process.exit(1);
}
let failures = 0;

function check(name, cond, extra) {
  if (cond) console.log(`OK   ${name}`);
  else {
    failures++;
    console.log(`FALLA ${name}${extra ? ' -> ' + JSON.stringify(extra) : ''}`);
  }
}

async function call(method, path, token, body) {
  const res = await fetch(BASE + path, {
    method,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body ? JSON.stringify(body) : undefined,
  });
  let data = null;
  try {
    data = await res.json();
  } catch (_) {}
  return { status: res.status, data };
}

async function login(username, password) {
  const r = await call('POST', '/api/login', null, { username, password });
  return r;
}

(async () => {
  // 1) Login
  const bad = await login(EMP_USER, 'clave-mala');
  check('login con contraseña mala devuelve 401', bad.status === 401, bad);

  const emp = await login(EMP_USER, EMP_PASS);
  check('login de empleado de prueba', emp.status === 200 && !!emp.data.token, emp);
  const empToken = emp.data.token;
  const empName = emp.data.user.name;

  // 2) Empleada con dos roles ve tareas de ambos sin duplicar
  const empState = await call('GET', '/api/state', empToken);
  const tasks = empState.data.tasks || [];
  const areas = new Set(tasks.map((t) => t.area));
  const ids = new Set(tasks.map((t) => t.id));
  check('ana ve tareas de cocina y caja', areas.has('cocina') && areas.has('caja'), [...areas]);
  check('sin tareas duplicadas', ids.size === tasks.length, { ids: ids.size, tasks: tasks.length });
  check('todas las tareas empiezan pendientes', tasks.every((t) => t.status === 'pendiente'));
  check('cada tarea trae guía paso a paso', tasks.every((t) => Array.isArray(t.steps) && t.steps.length > 0));
  check('progreso del turno es un porcentaje', empState.data.shift.progressPct >= 0 && empState.data.shift.progressPct <= 100);
  check('ana no recibe datos de jefe', !empState.data.team && !empState.data.allRoles);

  // 3) Empleada no puede hacer acciones de jefe
  const forbidden = await call('PUT', `/api/team/${emp.data.user.id}/roles`, empToken, { roles: ['caja'] });
  check('empleado no puede cambiar roles (403)', forbidden.status === 403, forbidden);

  // 4) Jefe ve el estado inicial
  const boss = await login(BOSS_USER, BOSS_PASS);
  check('login de jefe', boss.status === 200 && boss.data.user.isBoss === true, boss);
  const bossToken = boss.data.token;
  const bossBefore = await call('GET', '/api/state', bossToken);
  const anaBefore = bossBefore.data.team.find((m) => m.username === EMP_USER);
  check('jefa ve el equipo con roles', !!anaBefore && anaBefore.roles.includes('cocina') && anaBefore.roles.includes('caja'), anaBefore);
  const sumBefore = bossBefore.data.summary;
  check('jefa ve porcentaje y avance por área', typeof sumBefore.pct === 'number' && sumBefore.byArea.length === 5, sumBefore);
  const target = tasks[0];
  const cajaDeAna = tasks.filter((t) => t.area === 'caja').length;

  // 5) Abrir la guía inicia la tarea
  await call('POST', `/api/tasks/${target.id}/start`, empToken);
  let afterStart = await call('GET', '/api/state', empToken);
  check('abrir la guía pasa la tarea a en curso', afterStart.data.tasks.find((t) => t.id === target.id).status === 'en_curso');

  // 6) Marcar concluida
  const done = await call('POST', `/api/tasks/${target.id}/complete`, empToken);
  check('marcar concluida responde ok', done.status === 200, done);
  const afterDone = await call('GET', '/api/state', empToken);
  check('la tarea queda concluida para la empleada', afterDone.data.tasks.find((t) => t.id === target.id).status === 'concluida');

  // 7) La central del jefe lo refleja al instante
  const bossAfter = await call('GET', '/api/state', bossToken);
  check('la jefa ve una tarea concluida más', bossAfter.data.summary.done === sumBefore.done + 1, {
    before: sumBefore.done,
    after: bossAfter.data.summary.done,
  });
  const areaBefore = sumBefore.byArea.find((a) => a.key === target.area);
  const areaAfter = bossAfter.data.summary.byArea.find((a) => a.key === target.area);
  check('el avance del área sube', areaAfter.done === areaBefore.done + 1, { before: areaBefore, after: areaAfter });

  // 8) Otra empleada no puede concluir tareas de ana
  const otherEmp = await login(OTHER_USER, OTHER_PASS);
  const other = await call('POST', `/api/tasks/${tasks[1].id}/complete`, otherEmp.data.token);
  check('otra empleada no puede tocar tareas ajenas (404)', other.status === 404, other);

  // 9) Roles: jefa quita Caja a Ana y guarda
  const anaId = anaBefore.id;
  const put = await call('PUT', `/api/team/${anaId}/roles`, bossToken, { roles: ['cocina'] });
  check('jefa guarda roles de ana', put.status === 200 && put.data.roles.join() === 'cocina', put);
  const anaAfter = await call('GET', '/api/state', empToken);
  check('ana solo ve tareas de cocina tras el cambio', anaAfter.data.tasks.every((t) => t.area === 'cocina') && anaAfter.data.tasks.length > 0, anaAfter.data.tasks.map((t) => t.area));
  check('ana ya no tiene el rol caja', !anaAfter.data.roles.some((r) => r.key === 'caja'), anaAfter.data.roles);
  const bossAfterRoles = await call('GET', '/api/state', bossToken);
  check(
    'el área de caja ya no incluye las tareas de ana',
    bossAfterRoles.data.summary.byArea.find((a) => a.key === 'caja').total ===
      bossAfter.data.summary.byArea.find((a) => a.key === 'caja').total - cajaDeAna,
    { cajaDeAna, caja: bossAfterRoles.data.summary.byArea.find((a) => a.key === 'caja') }
  );
  const empNotifs = await call('GET', '/api/notifications', empToken);
  check(
    'el empleado recibe el aviso del cambio de roles',
    (empNotifs.data.notifications || []).some((n) => n.kind === 'roles' && n.title === 'Tus roles cambiaron'),
    empNotifs
  );
  const empNotifsAgain = await call('GET', '/api/notifications', empToken);
  check(
    'el aviso ya leído no se repite',
    (empNotifsAgain.data.notifications || []).length === 0,
    empNotifsAgain
  );

  // Restaurar roles de ana y dejarla sin la tarea concluida de prueba
  await call('PUT', `/api/team/${anaId}/roles`, bossToken, { roles: ['cocina', 'caja'] });

  // 10) Ayuda
  const help = await call('POST', '/api/help', empToken);
  check('empleada pide ayuda', help.status === 200, help);
  const bossHelp = await call('GET', '/api/state', bossToken);
  const helpAlert = bossHelp.data.alerts.find((a) => a.type === 'help');
  check('la jefa ve la alerta de ayuda', !!helpAlert && helpAlert.employee === empName, bossHelp.data.alerts);
  const bossNotifs = await call('GET', '/api/notifications', bossToken);
  check(
    'la jefa recibe el aviso de la ayuda',
    (bossNotifs.data.notifications || []).some((n) => n.kind === 'ayuda' && n.title === 'Alguien pide ayuda'),
    bossNotifs
  );
  await call('POST', `/api/help/${helpAlert.id}/resolve`, bossToken);
  const bossHelp2 = await call('GET', '/api/state', bossToken);
  check('la ayuda desaparece al atenderla', !bossHelp2.data.alerts.some((a) => a.type === 'help'));

  // 11) Seguridad de sesión
  const noAuth = await call('GET', '/api/state', null);
  check('sin sesión no se ve nada (401)', noAuth.status === 401, noAuth);
  const fake = await call('GET', '/api/state', 'token-falso');
  check('token falso devuelve 401', fake.status === 401, fake);
  const badRoles = await call('PUT', `/api/team/${anaId}/roles`, bossToken, { roles: [] });
  check('no se puede dejar a un empleado sin roles (400)', badRoles.status === 400, badRoles);

  console.log(failures ? `\n${failures} prueba(s) fallaron.` : '\nTodas las pruebas pasaron.');
  process.exit(failures ? 1 : 0);
})().catch((err) => {
  console.error('Error en la prueba:', err);
  process.exit(1);
});
