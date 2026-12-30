/* +58 Turnos — cliente web (sin librerías). */
(() => {
  'use strict';

  const TOKEN_KEY = 'p58_token';
  const ROLE_LABELS = {
    cocina: 'Cocina',
    caja: 'Caja',
    mesas: 'Mesas / Salón',
    limpieza: 'Limpieza',
    inventario: 'Inventario',
  };
  const ROLE_KEYS = Object.keys(ROLE_LABELS);
  const STATUS_LABEL = { pendiente: 'Pendiente', en_curso: 'En curso', concluida: 'Concluida' };

  const $ = (id) => document.getElementById(id);
  const POLL_MS = 5000;
  let token = localStorage.getItem(TOKEN_KEY) || '';
  let state = null;
  let pollTimer = null;
  let pollBusy = false;
  let sheetTaskId = null;
  const staged = new Map(); // userId -> roles (cambios sin guardar)
  const adminUi = {
    addOpen: false,
    add: { username: '', name: '', type: 'empleado', roles: [], password: '' },
    passFor: null,
    passValue: '',
  };

  // ---------- utilidades ----------
  const esc = (s) =>
    String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    })[c]);
  const pad2 = (n) => String(n).padStart(2, '0');
  const hhmm = (ts) => {
    const d = new Date(ts);
    return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`;
  };
  const fmtDate = (dateStr) => String(dateStr).split('-').reverse().join('/');

  async function api(path, opts = {}) {
    const res = await fetch(path, {
      method: opts.method || 'GET',
      headers: {
        'Content-Type': 'application/json',
        ...(token ? { Authorization: `Bearer ${token}` } : {}),
      },
      body: opts.body ? JSON.stringify(opts.body) : undefined,
    });
    if (res.status === 401 && opts.auth !== false) {
      logoutLocal();
      throw new Error('Sesión vencida. Vuelve a entrar.');
    }
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      /* sin cuerpo */
    }
    if (!res.ok) throw new Error((data && data.error) || 'Error de conexión.');
    return data;
  }

  // ---------- actualización automática (funciona en Cloudflare y en local) ----------
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(poll, POLL_MS);
  }

  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }

  async function poll() {
    if (pollBusy || !token) return;
    pollBusy = true;
    try {
      await fetchState();
      if (!token) return;
      await fetchNotifications();
    } catch (_) {
      /* sin conexión temporal: se reintenta en el próximo ciclo */
    } finally {
      pollBusy = false;
    }
  }

  async function fetchState() {
    const res = await fetch('/api/state', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      logoutLocal();
      return;
    }
    if (!res.ok) throw new Error('No se pudo cargar la información.');
    state = await res.json();
    render();
  }

  async function fetchNotifications() {
    const res = await fetch('/api/notifications', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      logoutLocal();
      return;
    }
    if (!res.ok) return;
    let data = null;
    try {
      data = await res.json();
    } catch (_) {
      return;
    }
    for (const n of (data && data.notifications) || []) {
      showToast({ title: n.title, body: n.body, kind: n.kind });
    }
  }

  // ---------- sesión ----------
  async function doLogin(username, password) {
    const errEl = $('login-error');
    errEl.classList.add('hidden');
    try {
      const data = await api('/api/login', {
        method: 'POST',
        body: { username, password },
        auth: false,
      });
      token = data.token;
      localStorage.setItem(TOKEN_KEY, token);
      staged.clear();
      startPolling();
      await fetchState();
      $('login-pass').value = '';
      resetAdminUi();
    } catch (e) {
      errEl.textContent = e.message;
      errEl.classList.remove('hidden');
    }
  }

  function resetAdminUi() {
    adminUi.addOpen = false;
    adminUi.add = { username: '', name: '', type: 'empleado', roles: [], password: '' };
    adminUi.passFor = null;
    adminUi.passValue = '';
  }

  function logoutLocal() {
    token = '';
    localStorage.removeItem(TOKEN_KEY);
    state = null;
    staged.clear();
    resetAdminUi();
    stopPolling();
    closeSheet();
    $('toasts').innerHTML = '';
    $('view-app').classList.add('hidden');
    $('view-login').classList.remove('hidden');
    $('login-pass').value = '';
    $('login-error').classList.add('hidden');
  }

  async function logout() {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch (_) {
      /* la sesión local se cierra igual */
    }
    logoutLocal();
  }

  // ---------- render ----------
  function render() {
    if (!state) return;
    $('view-login').classList.add('hidden');
    $('view-app').classList.remove('hidden');
    $('user-name').textContent = state.user.name;
    if (state.user.isBoss) {
      const roleLabel = state.user.isAdmin ? 'Administrador' : 'Jefe';
      $('user-sub').textContent = `${roleLabel} · Turno ${state.shift.label} (${state.shift.hours})`;
      $('main').className = 'wrap';
      $('main').innerHTML = bossHtml();
    } else {
      $('user-sub').textContent = state.roles.map((r) => r.label).join(' · ') || 'Sin roles asignados';
      $('main').className = 'wrap wrap-employee';
      $('main').innerHTML = employeeHtml() + helpBarHtml();
    }
  }

  // ---------- empleado ----------
  function employeeHtml() {
    const s = state;
    const tasks = s.tasks;
    const done = tasks.filter((t) => t.status === 'concluida').length;
    const cards = tasks.length
      ? tasks.map(taskCardHtml).join('')
      : `<div class="card empty">
           <p class="empty-title">Hoy no tienes tareas asignadas.</p>
           <p class="muted">Si crees que es un error, avisa a tu jefe.</p>
         </div>`;
    return `
      <div class="stack">
        <section class="card shift-card">
          <div class="shift-top">
            <span class="label">Turno ${esc(s.shift.label)} · ${esc(s.shift.hours)}</span>
            <span class="pct">${s.shift.progressPct}%</span>
          </div>
          <div class="bar"><div class="bar-fill" style="width:${s.shift.progressPct}%"></div></div>
          <p class="muted shift-caption">Avance del turno</p>
        </section>

        <div class="list-head">
          <h2>Tareas de hoy</h2>
          <span class="count">${done} de ${tasks.length} concluidas</span>
        </div>
        ${cards}
      </div>`;
  }

  function taskCardHtml(t) {
    const cls = t.status === 'concluida' ? ' done' : t.isLate ? ' late' : '';
    let body;
    if (t.status === 'concluida') {
      body = `<p class="task-done">Concluida${t.completedAt ? ` a las ${hhmm(t.completedAt)}` : ''}</p>`;
    } else {
      body = `<div class="task-actions">
          <button class="btn btn-secondary btn-block" type="button" data-guide="${t.id}">Ver cómo se hace</button>
          ${t.isLate ? `<p class="late-text">Atrasada ${t.minutesLate} min</p>` : ''}
          <button class="btn btn-primary btn-block" type="button" data-complete="${t.id}">Marcar concluida</button>
        </div>`;
    }
    return `
      <article class="task${cls}">
        <div class="task-head">
          <h3>${esc(t.title)}</h3>
          <span class="pill pill-${t.status}">${STATUS_LABEL[t.status] || t.status}</span>
        </div>
        <p class="task-meta muted">${esc(t.areaLabel)} · ~${t.estMin} min</p>
        ${body}
      </article>`;
  }

  function helpBarHtml() {
    const active = !!(state.help && state.help.active);
    return `
      <div class="help-bar">
        <div class="help-bar-inner">
          <button id="btn-help" class="btn btn-help btn-block" type="button" ${active ? 'disabled' : ''}>
            ${active ? 'Ayuda enviada · un jefe fue avisado' : 'Necesito ayuda'}
          </button>
        </div>
      </div>`;
  }

  // ---------- jefe ----------
  function bossHtml() {
    const s = state;
    const sum = s.summary;
    const areaRows = sum.byArea
      .map(
        (a) => `
        <div class="area-row">
          <div class="area-top"><span>${esc(a.label)}</span><span class="muted">${a.done}/${a.total} · ${a.pct}%</span></div>
          <div class="bar bar-sm"><div class="bar-fill" style="width:${a.pct}%"></div></div>
        </div>`
      )
      .join('');

    return `
      <div class="stack">
        <section class="card shift-card">
          <div class="shift-top">
            <span class="label">Turno ${esc(s.shift.label)} · ${esc(s.shift.hours)}</span>
            <span class="pct">${sum.pct}%</span>
          </div>
          <div class="bar"><div class="bar-fill" style="width:${sum.pct}%"></div></div>
          <p class="muted shift-caption">${sum.done} de ${sum.total} tareas del día concluidas</p>
        </section>

        <section class="card">
          <h2>Avance por área</h2>
          ${areaRows}
        </section>

        <section class="card">
          <h2>Alertas ${s.alerts.length ? `<span class="count">· ${s.alerts.length}</span>` : ''}</h2>
          ${alertsHtml()}
        </section>

        <section class="card">
          <h2>Equipo y roles</h2>
          <p class="muted small team-intro">Quita o asigna roles con los botones. Al guardar, el cambio aplica al instante.</p>
          ${teamHtml()}
          ${staged.size ? '<button id="save-roles" class="btn btn-primary btn-block" type="button">Guardar cambios</button>' : ''}
        </section>

        ${state.user.isAdmin ? adminHtml() : ''}

        <section class="card">
          <h2>Resumen de cierre</h2>
          ${summariesHtml()}
        </section>
      </div>`;
  }

  // ---------- administración (solo administrador) ----------
  function adminHtml() {
    const members = state.members || [];
    const a = adminUi.add;
    const roleChecks = ROLE_KEYS.map(
      (k) => `
        <label class="check">
          <input type="checkbox" data-admin-role="${k}" ${a.roles.includes(k) ? 'checked' : ''}>
          <span>${esc(ROLE_LABELS[k] || k)}</span>
        </label>`
    ).join('');
    const addForm = adminUi.addOpen
      ? `<div class="admin-form">
          <label class="field" for="admin-username">Usuario
            <input id="admin-username" type="text" autocomplete="off" autocapitalize="none" autocorrect="off" spellcheck="false" data-admin-field="username" value="${esc(a.username)}">
          </label>
          <label class="field" for="admin-name">Nombre
            <input id="admin-name" type="text" autocomplete="off" data-admin-field="name" value="${esc(a.name)}">
          </label>
          <label class="field" for="admin-type">Tipo
            <select id="admin-type" class="select" data-admin-field="type">
              <option value="empleado" ${a.type === 'empleado' ? 'selected' : ''}>Empleado</option>
              <option value="jefe" ${a.type === 'jefe' ? 'selected' : ''}>Jefe</option>
            </select>
          </label>
          ${a.type === 'empleado' ? `<div class="field"><span>Roles</span><div class="check-row">${roleChecks}</div></div>` : ''}
          <label class="field" for="admin-newpass">Contraseña (opcional, mínimo 8)
            <input id="admin-newpass" type="password" autocomplete="new-password" data-admin-field="password" value="${esc(a.password)}">
          </label>
          <p class="muted small">Si la dejas vacía, la persona queda bloqueada hasta que le asignes una contraseña.</p>
          <div class="admin-actions">
            <button class="btn btn-primary" type="button" id="admin-create">Crear persona</button>
            <button class="btn btn-secondary" type="button" id="admin-cancel-add">Cancelar</button>
          </div>
        </div>`
      : '<button class="btn btn-secondary btn-block" type="button" id="admin-toggle-add">+ Agregar persona</button>';

    const list = members
      .map((m) => {
        const kind = m.isAdmin ? 'Administrador' : m.isBoss ? 'Jefe' : 'Empleado';
        const roleText = m.isBoss
          ? ''
          : ` · ${m.roles.map((k) => ROLE_LABELS[k] || k).join(', ') || 'sin roles'}`;
        const passRow =
          adminUi.passFor === m.id
            ? `<div class="pass-row">
                <input class="admin-input" type="password" autocomplete="new-password" placeholder="Nueva contraseña (mín. 8)" data-pass-input value="${esc(adminUi.passValue)}">
                <button class="btn btn-primary" type="button" data-save-pass="${m.id}">Guardar</button>
              </div>`
            : '';
        return `
          <div class="member">
            <div class="member-top">
              <div>
                <p class="member-name">${esc(m.name)}</p>
                <p class="muted small">@${esc(m.username)} · ${kind}${esc(roleText)}</p>
              </div>
              ${m.hasPassword ? '' : '<span class="unsaved">Sin contraseña</span>'}
            </div>
            ${passRow}
            <div class="admin-actions">
              <button class="btn btn-secondary" type="button" data-pass-toggle="${m.id}">${adminUi.passFor === m.id ? 'Cancelar' : 'Contraseña'}</button>
              ${m.id === state.user.id ? '' : `<button class="btn btn-danger" type="button" data-delete-user="${m.id}" data-user-name="${esc(m.name)}">Quitar</button>`}
            </div>
          </div>`;
      })
      .join('');

    return `
      <section class="card" id="admin-card">
        <h2>Administración</h2>
        <p class="muted small team-intro">Agrega o quita personas y asigna contraseñas. Los roles de los empleados se cambian arriba en «Equipo y roles».</p>
        ${addForm}
        ${list}
      </section>`;
  }

  function alertsHtml() {
    const alerts = state.alerts;
    if (!alerts.length) return '<p class="muted">Sin alertas por ahora. Todo al día.</p>';
    const items = alerts
      .map((x) => {
        if (x.type === 'help') {
          const when = x.minutesAgo < 1 ? 'Ahora mismo' : `Hace ${x.minutesAgo} min`;
          return `
            <div class="alert">
              <div>
                <p class="alert-title">${esc(x.employee)} pide ayuda</p>
                <p class="alert-sub">${when}</p>
              </div>
              <button class="btn btn-alert" type="button" data-resolve="${x.id}">Atender</button>
            </div>`;
        }
        return `
          <div class="alert">
            <div>
              <p class="alert-title">${esc(x.title)}</p>
              <p class="alert-sub">${esc(x.areaLabel)} · ${esc(x.employee)} · ${x.minutesLate} min de atraso</p>
            </div>
          </div>`;
      })
      .join('');
    return `<div class="alerts">${items}</div>`;
  }

  function teamHtml() {
    return state.team
      .map((m) => {
        const roles = staged.has(m.id) ? staged.get(m.id) : m.roles;
        const changed = staged.has(m.id);
        const available = ROLE_KEYS.filter((k) => !roles.includes(k));
        const chips = roles
          .map(
            (k) => `
            <span class="chip">
              <span>${esc(ROLE_LABELS[k] || k)}</span>
              <button class="chip-x" type="button" data-remove-role="${m.id}" data-role="${k}" aria-label="Quitar ${esc(ROLE_LABELS[k] || k)} a ${esc(m.name)}">Quitar</button>
            </span>`
          )
          .join('');
        const assign = available.length
          ? `<select class="select" data-select="${m.id}" aria-label="Rol para asignar a ${esc(m.name)}">
               ${available.map((k) => `<option value="${k}">${esc(ROLE_LABELS[k] || k)}</option>`).join('')}
             </select>
             <button class="btn btn-secondary btn-assign" type="button" data-assign="${m.id}">+ Asignar</button>`
          : '<p class="muted">Ya tiene todos los roles.</p>';
        return `
          <div class="member">
            <div class="member-top">
              <div>
                <p class="member-name">${esc(m.name)}</p>
                <p class="muted small">@${esc(m.username)}</p>
              </div>
              ${changed ? '<span class="unsaved">Sin guardar</span>' : ''}
            </div>
            <div class="chips">${chips}</div>
            <div class="assign-row">${assign}</div>
          </div>`;
      })
      .join('');
  }

  function summariesHtml() {
    const sums = state.summaries;
    if (!sums.length) {
      return '<p class="muted">Aquí aparece el resumen de cada turno al cerrar (Mañana 14:00 · Tarde 22:00 · Noche 06:00).</p>';
    }
    return sums
      .map(
        (s) => `
        <div class="summary-item">
          <p class="summary-head">Turno ${esc(s.shiftLabel)} · ${fmtDate(s.date)}</p>
          <p class="summary-text">${esc(s.text)}</p>
        </div>`
      )
      .join('');
  }

  // ---------- acciones ----------
  async function completeTask(id) {
    try {
      await api(`/api/tasks/${id}/complete`, { method: 'POST' });
      await fetchState();
    } catch (e) {
      showToast({ title: 'No se pudo concluir', body: e.message, kind: 'alerta' });
    }
  }

  function openGuide(id) {
    if (!state) return;
    const t = state.tasks.find((x) => x.id === id);
    if (!t) return;
    sheetTaskId = id;
    $('sheet-title').textContent = t.title;
    $('sheet-meta').textContent = `${t.areaLabel} · Tiempo estimado: ~${t.estMin} min`;
    $('sheet-steps').innerHTML = t.steps
      .map((s, i) => `<li><span class="num">${i + 1}</span><span>${esc(s)}</span></li>`)
      .join('');
    const img = $('sheet-photo');
    if (t.photo) {
      img.src = t.photo;
      img.alt = `Foto de referencia de ${t.title}`;
      img.hidden = false;
    } else {
      img.hidden = true;
      img.removeAttribute('src');
    }
    const btn = $('sheet-complete');
    if (t.status === 'concluida') btn.classList.add('hidden');
    else {
      btn.classList.remove('hidden');
      btn.disabled = false;
    }
    $('modal').classList.remove('hidden');
    document.body.classList.add('no-scroll');
    // Abrir la guía inicia la tarea (pasa de pendiente a en curso).
    if (t.status === 'pendiente') {
      api(`/api/tasks/${id}/start`, { method: 'POST' })
        .then(() => fetchState())
        .catch(() => {});
    }
  }

  function closeSheet() {
    $('modal').classList.add('hidden');
    document.body.classList.remove('no-scroll');
    sheetTaskId = null;
  }

  async function doHelp() {
    try {
      await api('/api/help', { method: 'POST' });
      showToast({
        title: 'Ayuda enviada',
        body: 'Un jefe fue avisado. Sigue con otra tarea mientras llega.',
      });
      await fetchState();
    } catch (e) {
      showToast({ title: 'No se pudo enviar', body: e.message, kind: 'alerta' });
    }
  }

  function sameRoles(a, b) {
    return a.length === b.length && a.every((k) => b.includes(k));
  }

  function setStaged(uid, roles, saved) {
    const norm = ROLE_KEYS.filter((k) => roles.includes(k));
    if (sameRoles(norm, saved)) staged.delete(uid);
    else staged.set(uid, norm);
  }

  function currentTeamRoles(uid) {
    const m = state.team.find((x) => x.id === uid);
    if (!m) return [];
    return staged.has(uid) ? staged.get(uid) : m.roles;
  }

  function removeRole(uid, role) {
    const m = state.team.find((x) => x.id === uid);
    if (!m) return;
    const next = currentTeamRoles(uid).filter((k) => k !== role);
    if (next.length === 0) {
      showToast({
        title: 'No se puede quitar',
        body: 'Cada empleado debe tener al menos un rol.',
        kind: 'alerta',
      });
      return;
    }
    setStaged(uid, next, m.roles);
    render();
  }

  function assignRole(uid) {
    const m = state.team.find((x) => x.id === uid);
    if (!m) return;
    const sel = document.querySelector(`select[data-select="${uid}"]`);
    if (!sel || !sel.value) return;
    const next = [...currentTeamRoles(uid)];
    if (!next.includes(sel.value)) next.push(sel.value);
    setStaged(uid, next, m.roles);
    render();
  }

  async function saveRoles() {
    const btn = $('save-roles');
    if (btn) btn.disabled = true;
    try {
      for (const [uid, roles] of [...staged.entries()]) {
        await api(`/api/team/${uid}/roles`, { method: 'PUT', body: { roles } });
        staged.delete(uid);
      }
      await fetchState();
      showToast({ title: 'Roles guardados', body: 'Los empleados ya ven sus tareas nuevas.' });
    } catch (e) {
      showToast({ title: 'No se pudo guardar', body: e.message, kind: 'alerta' });
      render();
    }
  }

  // ---------- acciones de administración ----------
  async function createUser() {
    const f = adminUi.add;
    const username = f.username.trim().toLowerCase();
    const name = f.name.trim();
    const type = f.type === 'jefe' ? 'jefe' : 'empleado';
    const roles = type === 'empleado' ? ROLE_KEYS.filter((k) => f.roles.includes(k)) : [];
    if (!/^[a-z0-9._-]{2,30}$/.test(username)) {
      showToast({
        title: 'Revisa el usuario',
        body: 'Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.',
        kind: 'alerta',
      });
      return;
    }
    if (!name) {
      showToast({ title: 'Falta el nombre', body: 'Escribe el nombre de la persona.', kind: 'alerta' });
      return;
    }
    if (type === 'empleado' && roles.length === 0) {
      showToast({ title: 'Falta el rol', body: 'Elige al menos un rol para el empleado.', kind: 'alerta' });
      return;
    }
    if (f.password && f.password.length < 8) {
      showToast({
        title: 'Contraseña corta',
        body: 'La contraseña debe tener al menos 8 caracteres.',
        kind: 'alerta',
      });
      return;
    }
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: { username, name, type, roles, password: f.password || undefined },
      });
      adminUi.addOpen = false;
      adminUi.add = { username: '', name: '', type: 'empleado', roles: [], password: '' };
      await fetchState();
      showToast({ title: 'Persona agregada', body: `${name} (@${username}) ya está en el equipo.` });
    } catch (e) {
      showToast({ title: 'No se pudo agregar', body: e.message, kind: 'alerta' });
    }
  }

  async function savePassword(id) {
    const password = adminUi.passValue;
    if (password.length < 8) {
      showToast({
        title: 'Contraseña corta',
        body: 'La contraseña debe tener al menos 8 caracteres.',
        kind: 'alerta',
      });
      return;
    }
    const m = (state.members || []).find((x) => x.id === id);
    try {
      await api(`/api/admin/users/${id}/password`, { method: 'POST', body: { password } });
      adminUi.passFor = null;
      adminUi.passValue = '';
      await fetchState();
      showToast({
        title: 'Contraseña guardada',
        body: `${m ? m.name : 'La persona'} ya puede entrar con la nueva contraseña.`,
      });
    } catch (e) {
      showToast({ title: 'No se pudo guardar', body: e.message, kind: 'alerta' });
    }
  }

  async function deleteUser(id) {
    const m = (state.members || []).find((x) => x.id === id);
    const label = m ? m.name : 'esta persona';
    if (!window.confirm(`¿Quitar a ${label}? Se borran su cuenta, sus tareas y sus sesiones.`)) return;
    try {
      await api(`/api/admin/users/${id}`, { method: 'DELETE' });
      if (adminUi.passFor === id) {
        adminUi.passFor = null;
        adminUi.passValue = '';
      }
      await fetchState();
      showToast({ title: 'Persona quitada', body: `${label} ya no está en el equipo.` });
    } catch (e) {
      showToast({ title: 'No se pudo quitar', body: e.message, kind: 'alerta' });
    }
  }

  async function resolveHelp(id) {
    try {
      await api(`/api/help/${id}/resolve`, { method: 'POST' });
      await fetchState();
    } catch (e) {
      showToast({ title: 'No se pudo atender', body: e.message, kind: 'alerta' });
    }
  }

  // ---------- avisos flotantes ----------
  function showToast({ title, body, kind }) {
    const box = $('toasts');
    while (box.children.length >= 3) box.firstElementChild.remove();
    const isAlert = kind === 'alerta' || kind === 'ayuda';
    const el = document.createElement('div');
    el.className = 'toast' + (isAlert ? ' toast-alert' : '');
    el.innerHTML = `
      <p class="toast-title">${esc(title || 'Aviso')}</p>
      <p class="toast-body">${esc(body || '')}</p>
      <button class="btn btn-toast" type="button">Entendido</button>`;
    box.appendChild(el);
    const timer = setTimeout(() => el.remove(), 15000);
    el.querySelector('.btn-toast').addEventListener('click', () => {
      clearTimeout(timer);
      el.remove();
    });
  }

  // ---------- eventos ----------
  async function onClick(ev) {
    const closer = ev.target.closest('[data-close]');
    if (closer) {
      closeSheet();
      return;
    }
    const btn = ev.target.closest('button');
    if (!btn || btn.disabled) return;

    if (btn.id === 'btn-logout') return logout();
    if (btn.id === 'btn-help') return doHelp();
    if (btn.id === 'sheet-complete') {
      const id = sheetTaskId;
      closeSheet();
      if (id) await completeTask(id);
      return;
    }
    if (btn.dataset.guide) return openGuide(Number(btn.dataset.guide));
    if (btn.dataset.complete) return completeTask(Number(btn.dataset.complete));
    if (btn.dataset.removeRole) {
      return removeRole(Number(btn.dataset.removeRole), btn.dataset.role);
    }
    if (btn.dataset.assign) return assignRole(Number(btn.dataset.assign));
    if (btn.id === 'save-roles') return saveRoles();
    if (btn.dataset.resolve) return resolveHelp(Number(btn.dataset.resolve));
    if (btn.id === 'admin-toggle-add') {
      adminUi.addOpen = true;
      render();
      return;
    }
    if (btn.id === 'admin-cancel-add') {
      adminUi.addOpen = false;
      adminUi.add = { username: '', name: '', type: 'empleado', roles: [], password: '' };
      render();
      return;
    }
    if (btn.id === 'admin-create') return createUser();
    if (btn.dataset.passToggle) {
      const id = Number(btn.dataset.passToggle);
      adminUi.passFor = adminUi.passFor === id ? null : id;
      adminUi.passValue = '';
      render();
      return;
    }
    if (btn.dataset.savePass) return savePassword(Number(btn.dataset.savePass));
    if (btn.dataset.deleteUser) return deleteUser(Number(btn.dataset.deleteUser));
  }

  function onAdminInput(ev) {
    const el = ev.target;
    if (!el || !el.dataset) return;
    if (el.dataset.adminField) {
      adminUi.add[el.dataset.adminField] = el.value;
      if (el.dataset.adminField === 'type') render();
    } else if (el.dataset.adminRole) {
      const k = el.dataset.adminRole;
      const list = adminUi.add.roles;
      if (el.checked) {
        if (!list.includes(k)) list.push(k);
      } else {
        adminUi.add.roles = list.filter((x) => x !== k);
      }
    } else if (el.dataset.passInput !== undefined) {
      adminUi.passValue = el.value;
    }
  }

  function init() {
    $('login-form').addEventListener('submit', (e) => {
      e.preventDefault();
      const u = $('login-user').value.trim();
      const p = $('login-pass').value;
      if (!u || !p) {
        const errEl = $('login-error');
        errEl.textContent = 'Escribe tu usuario y tu contraseña.';
        errEl.classList.remove('hidden');
        return;
      }
      doLogin(u, p);
    });
    document.addEventListener('click', onClick);
    document.addEventListener('input', onAdminInput);
    document.addEventListener('change', onAdminInput);
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape') closeSheet();
    });
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && token) poll();
    });
    if (token) {
      startPolling();
      fetchState().catch(() => logoutLocal());
    } else {
      logoutLocal();
    }
  }

  init();
})();
