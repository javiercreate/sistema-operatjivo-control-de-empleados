// Revisión visual rápida con Chrome (CDP): emula un teléfono y captura login, empleado, guía y jefe.
// Uso: node scripts/ui-shot.js   (con el servidor en marcha)
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const PORT = process.env.PORT || 3000;
const BASE = process.env.BASE_URL || `http://localhost:${PORT}`;
const EMP_USER = process.env.TEST_EMP_USER;
const EMP_PASS = process.env.TEST_EMP_PASS;
const BOSS_USER = process.env.TEST_BOSS_USER;
const BOSS_PASS = process.env.TEST_BOSS_PASS;
if (!EMP_USER || !EMP_PASS || !BOSS_USER || !BOSS_PASS) {
  console.error('Faltan credenciales de prueba. Define TEST_EMP_USER, TEST_EMP_PASS, TEST_BOSS_USER y TEST_BOSS_PASS.');
  process.exit(1);
}
const OUT = path.join(__dirname, '..', '.shots');
fs.mkdirSync(OUT, { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function findChrome() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:/Program Files/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  ].filter(Boolean);
  return candidates.find((p) => fs.existsSync(p));
}

(async () => {
  const chrome = findChrome();
  if (!chrome) throw new Error('No se encontró Chrome');
  const profile = fs.mkdtempSync(path.join(os.tmpdir(), 'p58-chrome-'));
  const proc = spawn(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--remote-debugging-port=9333',
      `--user-data-dir=${profile}`,
      '--no-first-run',
      '--no-default-browser-check',
      'about:blank',
    ],
    { stdio: 'ignore' }
  );

  let target = null;
  for (let i = 0; i < 40 && !target; i++) {
    await sleep(250);
    try {
      const list = await (await fetch('http://127.0.0.1:9333/json/list')).json();
      target = list.find((t) => t.type === 'page');
    } catch (_) {}
  }
  if (!target) throw new Error('Chrome no respondió');

  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((res, rej) => {
    ws.addEventListener('open', res);
    ws.addEventListener('error', rej);
  });
  let seq = 0;
  const pending = new Map();
  const consoleErrors = [];
  ws.addEventListener('message', (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      const { resolve, reject } = pending.get(msg.id);
      pending.delete(msg.id);
      if (msg.error) reject(new Error(msg.error.message));
      else resolve(msg.result);
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      consoleErrors.push(msg.params.exceptionDetails.text);
    }
  });
  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, { resolve, reject });
      ws.send(JSON.stringify({ id, method, params }));
    });
  const evaluate = async (expression) => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.exceptionDetails) throw new Error('JS: ' + JSON.stringify(r.exceptionDetails));
    return r.result.value;
  };
  const shot = async (name, full = false) => {
    let params = { format: 'png' };
    if (full) {
      const h = await evaluate('document.documentElement.scrollHeight');
      params = {
        format: 'png',
        captureBeyondViewport: true,
        clip: { x: 0, y: 0, width: 390, height: Math.min(h, 2400), scale: 1 },
      };
    }
    const r = await send('Page.captureScreenshot', params);
    fs.writeFileSync(path.join(OUT, name + '.png'), Buffer.from(r.data, 'base64'));
    console.log('captura:', name + '.png');
  };

  await send('Page.enable');
  await send('Runtime.enable');
  await send('Emulation.setDeviceMetricsOverride', {
    width: 390,
    height: 844,
    deviceScaleFactor: 1,
    mobile: true,
  });
  await send('Page.navigate', { url: BASE });
  await sleep(1200);
  await shot('01-login');

  // Entrar como Ana (Cocina y Caja)
  await evaluate(`
    document.getElementById('login-user').value = ${JSON.stringify(EMP_USER)};
    document.getElementById('login-pass').value = ${JSON.stringify(EMP_PASS)};
    document.getElementById('login-form').requestSubmit();
  `);
  await sleep(1600);
  const empInfo = await evaluate(`JSON.stringify({
    name: document.getElementById('user-name').textContent,
    sub: document.getElementById('user-sub').textContent,
    tasks: document.querySelectorAll('.task').length,
    overflow: document.documentElement.scrollWidth > 390 ? document.documentElement.scrollWidth : 0,
    smallButtons: [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 48).map(b => b.textContent.trim())
  })`);
  console.log('empleado:', empInfo);
  await shot('02-empleado', true);

  // Abrir guía de una tarea
  await evaluate(`document.querySelector('[data-guide]').click()`);
  await sleep(1200);
  await shot('03-guia');
  const guideInfo = await evaluate(`JSON.stringify({
    title: document.getElementById('sheet-title').textContent,
    steps: document.querySelectorAll('#sheet-steps li').length,
    photo: !document.getElementById('sheet-photo').hidden
  })`);
  console.log('guía:', guideInfo);
  await evaluate(`document.querySelector('.sheet [data-close]').click()`);
  await sleep(400);

  // Marcar concluida una tarea
  await evaluate(`document.querySelector('[data-complete]').click()`);
  await sleep(900);
  const afterComplete = await evaluate(`JSON.stringify({
    done: document.querySelectorAll('.task.done').length,
    count: document.querySelector('.list-head .count').textContent
  })`);
  console.log('tras concluir:', afterComplete);

  // Pedir ayuda
  await evaluate(`document.getElementById('btn-help').click()`);
  await sleep(900);
  const helpInfo = await evaluate(`JSON.stringify({
    text: document.getElementById('btn-help').textContent.trim(),
    disabled: document.getElementById('btn-help').disabled,
    toast: document.querySelector('.toast-title') ? document.querySelector('.toast-title').textContent : null
  })`);
  console.log('ayuda:', helpInfo);

  // Salir y entrar como jefa
  await evaluate(`document.getElementById('btn-logout').click()`);
  await sleep(800);
  await evaluate(`
    document.getElementById('login-user').value = ${JSON.stringify(BOSS_USER)};
    document.getElementById('login-pass').value = ${JSON.stringify(BOSS_PASS)};
    document.getElementById('login-form').requestSubmit();
  `);
  await sleep(1600);
  const bossInfo = await evaluate(`JSON.stringify({
    name: document.getElementById('user-name').textContent,
    sub: document.getElementById('user-sub').textContent,
    pct: document.querySelector('.shift-top .pct').textContent,
    areas: [...document.querySelectorAll('.area-row')].map(r => r.textContent.trim().replace(/\\s+/g,' ')),
    members: document.querySelectorAll('.member').length,
    overflow: document.documentElement.scrollWidth > 390 ? document.documentElement.scrollWidth : 0,
    smallButtons: [...document.querySelectorAll('button')].filter(b => b.offsetParent && b.getBoundingClientRect().height < 48).map(b => b.textContent.trim())
  })`);
  console.log('jefa:', bossInfo);
  await shot('04-jefa', true);

  // Atender la ayuda desde el panel
  const helpAlert = await evaluate(`JSON.stringify((() => {
    const a = [...document.querySelectorAll('.alert')].find(x => x.querySelector('[data-resolve]'));
    return a ? a.querySelector('.alert-title').textContent : null;
  })())`);
  console.log('alerta de ayuda en panel:', helpAlert);
  await evaluate(`(() => {
    const b = document.querySelector('[data-resolve]');
    if (b) b.click();
  })()`);
  await sleep(900);
  const helpGone = await evaluate(`!document.querySelector('[data-resolve]')`);
  console.log('ayuda atendida y desaparece:', helpGone);

  // Roles: "+ Asignar" -> "Guardar cambios" -> se refleja en pantalla
  const assignInfo = await evaluate(`JSON.stringify((() => {
    const sel = document.querySelector('select[data-select]');
    const uid = sel.dataset.select;
    const added = sel.value;
    const member = sel.closest('.member');
    window.__rt = { uid, added, before: member.querySelectorAll('.chip').length, name: member.querySelector('.member-name').textContent };
    document.querySelector('button[data-assign="' + uid + '"]').click();
    return { uid, added, name: window.__rt.name, before: window.__rt.before };
  })())`);
  await sleep(300);
  const stagedInfo = await evaluate(`JSON.stringify({
    chips: document.querySelector('.member .chips').children.length,
    saveVisible: !!document.getElementById('save-roles'),
    unsaved: !!document.querySelector('.member .unsaved')
  })`);
  console.log('tras + Asignar:', assignInfo, stagedInfo);
  await shot('05-roles-sin-guardar', false);
  await evaluate(`document.getElementById('save-roles').click()`);
  await sleep(1500);
  const savedInfo = await evaluate(`JSON.stringify({
    chips: document.querySelector('.member .chips').children.length,
    saveVisible: !!document.getElementById('save-roles'),
    unsaved: !!document.querySelector('.member .unsaved'),
    toast: document.querySelector('.toast-title') ? document.querySelector('.toast-title').textContent : null
  })`);
  console.log('tras Guardar cambios:', savedInfo);

  // Quitar el rol agregado y guardar de nuevo (deja el equipo como estaba)
  await evaluate(`(() => {
    const { uid, added } = window.__rt;
    document.querySelector('button[data-remove-role="' + uid + '"][data-role="' + added + '"]').click();
  })()`);
  await sleep(300);
  await evaluate(`document.getElementById('save-roles').click()`);
  await sleep(1500);
  const restored = await evaluate(`JSON.stringify({
    chips: document.querySelector('.member .chips').children.length,
    saveVisible: !!document.getElementById('save-roles')
  })`);
  console.log('equipo restaurado:', restored);

  if (consoleErrors.length) console.log('ERRORES JS:', consoleErrors);
  else console.log('sin errores JS en consola');

  ws.close();
  proc.kill();
  await sleep(300);
  try {
    fs.rmSync(profile, { recursive: true, force: true });
  } catch (_) {}
})().catch((err) => {
  console.error('Error:', err.message);
  process.exit(1);
});
