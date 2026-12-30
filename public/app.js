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
    } catch (e) {
      errEl.textContent = e.message;
      errEl.classList.remove('hidden');
    }
  }

  function logoutLocal() {
    token = '';
    localStorage.removeItem(TOKEN_KEY);
    state = null;
    staged.clear();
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

        <section class="card">
          <h2>Resumen de cierre</h2>
          ${summariesHtml()}
        </section>
      </div>`;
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
