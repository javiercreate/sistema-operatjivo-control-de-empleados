/* +58 Turnos — cliente web por pestañas (sin librerías). */
(() => {
  'use strict';

  const TOKEN_KEY = 'p58_token';
  const AREA_KEYS = ['cocina', 'mesas', 'caja', 'limpieza', 'inventario'];
  const AREA_SHORT = { cocina: 'Cocina', mesas: 'Mesas', caja: 'Caja', limpieza: 'Limpieza', inventario: 'Inventario' };
  const AREA_LABELS = { cocina: 'Cocina', mesas: 'Mesas / Salón', caja: 'Caja', limpieza: 'Limpieza', inventario: 'Inventario' };
  const SHIFT_LABELS = { manana: 'Mañana', tarde: 'Tarde', noche: 'Noche' };
  const WEEKDAYS = ['Domingo', 'Lunes', 'Martes', 'Miércoles', 'Jueves', 'Viernes', 'Sábado'];
  const STATUS_LABELS = { pendiente: 'Pendiente', en_curso: 'En proceso', concluida: 'Concluida', atrasada: 'Atrasada' };
  const STATUS_ICON = { pendiente: '○', en_curso: '◐', concluida: '✓', atrasada: '!' };
  const TABS = [
    { key: 'inicio', label: 'Inicio', icon: 'home' },
    { key: 'empleados', label: 'Empleados', icon: 'people' },
    { key: 'tareas', label: 'Tareas', icon: 'tasks' },
    { key: 'alertas', label: 'Alertas', icon: 'bell' },
    { key: 'admin', label: 'Admin', icon: 'admin' },
  ];
  const POLL_MS = 10000;

  const $ = (id) => document.getElementById(id);
  let token = localStorage.getItem(TOKEN_KEY) || '';
  let bossData = null;
  let empData = null;
  let liveData = null;
  let catalogData = null;
  let pollTimer = null;
  let pollBusy = false;

  const ui = {
    tab: 'inicio',
    empSearch: '',
    empArea: 'all',
    liveId: null,
    liveBack: 'inicio',
    openTasks: new Set(),
    catalogArea: 'all',
    catForm: null,
    openAlert: null,
    admin: {
      addOpen: false,
      add: { username: '', name: '', type: 'empleado', roles: [], password: '' },
      passFor: null,
      passValue: '',
      areaPick: {},
    },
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
  const pctText = (n) => `${Math.round(Number(n) || 0)}%`;
  const initial = (name) => {
    const s = String(name || '?').trim();
    return s ? s.charAt(0).toUpperCase() : '?';
  };
  const areaClass = (key) => (AREA_KEYS.includes(key) ? `area-${key}` : '');
  const areaLabel = (key) => AREA_LABELS[key] || key || '';
  const areaCards = (labels, fallback) => {
    const list = (labels && labels.length ? labels : []).map((l, i) =>
      `<span class="area-chip"><span class="dot" style="background:${areaColor(labels[i] ? keyForLabel(l) : '')}"></span>${esc(l)}</span>`
    );
    return list.length ? list.join('') : `<span class="area-chip">${esc(fallback || 'Sin área')}</span>`;
  };
  const keyForLabel = (label) => Object.keys(AREA_LABELS).find((k) => AREA_LABELS[k] === label) || '';
  const areaColor = (key) => {
    const map = { cocina: '#F97316', mesas: '#2563EB', caja: '#16A34A', limpieza: '#9333EA', inventario: '#0D9488' };
    return map[key] || '#9AA3B2';
  };
  const areaChipKey = (key) =>
    `<span class="area-chip area-chip-key ${areaClass(key)}"><span class="dot"></span>${esc(AREA_SHORT[key] || areaLabel(key))}</span>`;
  const iconSvg = (name) => {
    const paths = {
      home: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h5v-6h4v6h5V9.5"/>',
      people: '<circle cx="9" cy="8" r="3"/><path d="M3 20c0-3.3 2.7-6 6-6s6 2.7 6 6"/><path d="M16 5.5a3 3 0 0 1 0 5.5"/><path d="M17 14c2.5.5 4 2.8 4 6"/>',
      tasks: '<path d="M9 6h11"/><path d="M9 12h11"/><path d="M9 18h11"/><path d="m3 6 1.5 1.5L7 5"/><path d="m3 12 1.5 1.5L7 11"/><path d="m3 18 1.5 1.5L7 17"/>',
      bell: '<path d="M6 9a6 6 0 0 1 12 0c0 6 2 7 2 7H4s2-1 2-7"/><path d="M10 20a2 2 0 0 0 4 0"/>',
      admin: '<circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.9l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.9-.3 1.7 1.7 0 0 0-1 1.6V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.9.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.9 1.7 1.7 0 0 0-1.6-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.9l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.9.3H9a1.7 1.7 0 0 0 1-1.6V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.6 1.7 1.7 0 0 0 1.9-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.9V9a1.7 1.7 0 0 0 1.6 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/>',
    };
    return `<svg viewBox="0 0 24 24" aria-hidden="true">${paths[name] || ''}</svg>`;
  };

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

  // ---------- carga y actualización automática ----------
  function startPolling() {
    stopPolling();
    pollTimer = setInterval(poll, POLL_MS);
  }
  function stopPolling() {
    clearInterval(pollTimer);
    pollTimer = null;
  }
  async function poll() {
    if (pollBusy || !token || document.hidden) return;
    pollBusy = true;
    try {
      await refreshData({ silent: true });
      if (!token) return;
      await fetchNotifications();
    } catch (_) {
      /* sin conexión temporal: se reintenta en el próximo ciclo */
    } finally {
      pollBusy = false;
    }
  }
  async function refreshData({ silent } = {}) {
    if (!token) return;
    const res = await fetch('/api/state', { headers: { Authorization: `Bearer ${token}` } });
    if (res.status === 401) {
      logoutLocal();
      return;
    }
    if (!res.ok) throw new Error('No se pudo cargar la información.');
    const data = await res.json();
    if (data.user && data.user.isBoss) {
      bossData = data;
      empData = null;
    } else {
      empData = data;
      bossData = null;
    }
    if (bossData && ui.liveId) {
      try {
        const liveRes = await fetch(`/api/employees/${ui.liveId}/live`, {
          headers: { Authorization: `Bearer ${token}` },
        });
        if (liveRes.ok) liveData = await liveRes.json();
        else {
          ui.liveId = null;
          liveData = null;
        }
      } catch (_) {
        /* se conserva la vista anterior */
      }
    }
    if (bossData && ui.tab === 'tareas' && catalogData) {
      try {
        catalogData = await api('/api/catalog');
      } catch (_) {}
    }
    if (!silent || true) render();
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
  async function loadCatalog() {
    if (!token) return;
    try {
      catalogData = await api('/api/catalog');
    } catch (e) {
      showToast({ title: 'No se pudo cargar el catálogo', body: e.message, kind: 'alerta' });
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
      resetUi();
      startPolling();
      await refreshData();
      $('login-pass').value = '';
    } catch (e) {
      errEl.textContent = e.message;
      errEl.classList.remove('hidden');
    }
  }
  function resetUi() {
    ui.tab = 'inicio';
    ui.empSearch = '';
    ui.empArea = 'all';
    ui.liveId = null;
    ui.liveBack = 'inicio';
    ui.openTasks = new Set();
    ui.catalogArea = 'all';
    ui.catForm = null;
    ui.openAlert = null;
    ui.admin = { addOpen: false, add: { username: '', name: '', type: 'empleado', roles: [], password: '' }, passFor: null, passValue: '', areaPick: {} };
    liveData = null;
    catalogData = null;
  }
  function logoutLocal() {
    token = '';
    localStorage.removeItem(TOKEN_KEY);
    bossData = null;
    empData = null;
    liveData = null;
    catalogData = null;
    resetUi();
    stopPolling();
    $('toasts').innerHTML = '';
    $('view-app').classList.add('hidden');
    $('view-login').classList.remove('hidden');
    $('login-pass').value = '';
    $('login-error').classList.add('hidden');
  }
  async function logout() {
    try {
      await api('/api/logout', { method: 'POST' });
    } catch (_) {}
    logoutLocal();
  }

  // ---------- render principal ----------
  function render() {
    if (!token || (!bossData && !empData)) return;
    const active = document.activeElement;
    const focusId = active && active.id ? active.id : null;
    let selStart = null;
    try {
      if (focusId && active && typeof active.selectionStart === 'number') selStart = active.selectionStart;
    } catch (_) {}

    $('view-login').classList.add('hidden');
    $('view-app').classList.remove('hidden');

    const main = $('main');
    const tabbar = $('tabbar');

    if (bossData) {
      $('user-name').textContent = bossData.user.name;
      $('user-sub').textContent = `${bossData.user.isAdmin ? 'Administrador' : 'Jefe'} · Turno ${bossData.shift.label} (${bossData.shift.hours})`;
      tabbar.innerHTML = `<div class="tabbar-inner">${TABS.map(
        (t) =>
          `<button class="tab-btn ${ui.tab === t.key ? 'active' : ''}" type="button" data-tab="${t.key}" aria-label="${t.label}">${iconSvg(t.icon)}<span>${t.label}</span></button>`
      ).join('')}</div>`;
      tabbar.classList.remove('hidden');

      if (ui.liveId) {
        main.className = 'app-main';
        main.innerHTML = liveScreenHtml(liveData, false, true);
      } else if (ui.tab === 'inicio') {
        main.className = 'app-main';
        main.innerHTML = inicioHtml();
      } else if (ui.tab === 'empleados') {
        main.className = 'app-main';
        main.innerHTML = empleadosHtml();
      } else if (ui.tab === 'tareas') {
        main.className = 'app-main';
        main.innerHTML = tareasHtml();
      } else if (ui.tab === 'alertas') {
        main.className = 'app-main';
        main.innerHTML = alertasHtml();
      } else if (ui.tab === 'admin') {
        main.className = 'app-main';
        main.innerHTML = adminHtml();
      }
    } else if (empData) {
      $('user-name').textContent = empData.user.name;
      $('user-sub').textContent = (empData.roles || []).map((r) => r.label).join(' · ') || 'Sin áreas asignadas';
      tabbar.classList.add('hidden');
      main.className = 'app-main no-tabs';
      main.innerHTML = liveScreenHtml(empData, true, false) + helpHtml(empData);
    }

    if (focusId) {
      const el = document.getElementById(focusId);
      if (el && typeof el.focus === 'function') {
        el.focus({ preventScroll: true });
        try {
          if (selStart != null && typeof el.setSelectionRange === 'function') el.setSelectionRange(selStart, selStart);
        } catch (_) {}
      }
    }
  }

  // ---------- PANTALLA 1: INICIO ----------
  function inicioHtml() {
    const s = bossData;
    const sum = s.summary;
    const areas = sum.byArea
      .map((a) => {
        if (!a.configured) {
          return `<div class="area-card ${areaClass(a.key)}">
            <p class="area-card-name">${esc(a.label)}</p>
            <p class="area-card-empty">Sin configurar</p>
          </div>`;
        }
        if (!a.total) {
          return `<div class="area-card ${areaClass(a.key)}">
            <p class="area-card-name">${esc(a.label)}</p>
            <p class="area-card-empty">Sin tareas asignadas</p>
          </div>`;
        }
        return `<div class="area-card ${areaClass(a.key)}">
          <p class="area-card-name"><span class="dot" style="width:8px;height:8px;border-radius:50%;background:${areaColor(a.key)};display:inline-block"></span>${esc(a.label)}</p>
          <p class="area-card-pct">${pctText(a.pct)}</p>
          <p class="area-card-frac">${a.done}/${a.total}</p>
          <div class="bar bar-sm"><div class="bar-fill" style="width:${a.pct}%"></div></div>
        </div>`;
      })
      .join('');

    const rows =
      s.employees.length === 0
        ? '<div class="empty"><p class="empty-title">No hay empleados activos.</p></div>'
        : s.employees
            .map((e) => {
              const mainArea = e.roles[0] || '';
              const detail = e.total
                ? `${e.done}/${e.total}${e.late ? ` · ${e.late} atrasada${e.late === 1 ? '' : 's'}` : ' · al día'}`
                : 'Sin tareas';
              return `<button class="row-btn" type="button" data-open-live="${e.id}">
                <span class="avatar ${areaClass(mainArea)}">${esc(initial(e.name))}</span>
                <span class="row-main">
                  <span class="row-top"><span class="row-name">${esc(e.name)}</span><span class="row-pct">${pctText(e.pct)}</span></span>
                  <span class="row-sub">${esc((e.areaLabels || []).map((l) => (l === 'Mesas / Salón' ? 'Mesas' : l)).join(', ') || 'Sin área')}</span>
                  <span class="bar bar-sm"><span class="bar-fill" style="width:${e.pct}%;background:${areaColor(mainArea)}"></span></span>
                  <span class="row-detail">${esc(detail)}</span>
                </span>
                <span class="row-arrow">›</span>
              </button>`;
            })
            .join('');

    return `<div class="stack">
      <section class="hero-card">
        <p class="hero-label">Turno ${esc(s.shift.label)} · ${esc(s.shift.hours)}</p>
        <p class="hero-pct">${pctText(sum.pct)}</p>
        <p class="hero-caption">${sum.done} de ${sum.total} tareas del turno concluidas</p>
        <div class="bar bar-yellow"><div class="bar-fill" style="width:${sum.pct}%"></div></div>
      </section>

      ${
        s.noPasswordCount > 0
          ? `<div class="notice"><span aria-hidden="true">⚠️</span><span><strong>${s.noPasswordCount} persona${s.noPasswordCount === 1 ? '' : 's'} sin contraseña.</strong> Todavía no pueden entrar a marcar sus tareas. Créales la contraseña en Admin.</span></div>`
          : ''
      }

      <h2 class="section-title">Avance por área</h2>
      <div class="area-grid">${areas}</div>

      <h2 class="section-title">Reporte por empleado</h2>
      <div class="card list-card">${rows}</div>
    </div>`;
  }

  // ---------- PANTALLA 2: EMPLEADOS ----------
  function empleadosHtml() {
    const s = bossData;
    const q = ui.empSearch.trim().toLowerCase();
    const list = s.employees.filter((e) => {
      if (q && !e.name.toLowerCase().includes(q) && !String(e.username || '').toLowerCase().includes(q)) return false;
      if (ui.empArea !== 'all' && !e.roles.includes(ui.empArea)) return false;
      return true;
    });
    const filters = [{ key: 'all', label: 'Todos' }, ...AREA_KEYS.map((k) => ({ key: k, label: AREA_SHORT[k] }))];
    const cards = list.length
      ? list
          .map((e) => {
            const mainArea = e.roles[0] || '';
            return `<button class="catalog-card" type="button" style="text-align:left" data-open-live="${e.id}">
              <span style="display:flex;align-items:center;gap:12px">
                <span class="avatar ${areaClass(mainArea)}">${esc(initial(e.name))}</span>
                <span class="row-main">
                  <span class="row-top"><span class="row-name">${esc(e.name)}</span><span class="row-pct" style="color:${areaColor(mainArea)}">${pctText(e.pct)}</span></span>
                  <span class="row-sub">${esc((e.areaLabels || []).map((l) => (l === 'Mesas / Salón' ? 'Mesas' : l)).join(', ') || 'Sin área')}</span>
                </span>
                <span class="row-arrow">›</span>
              </span>
              <span class="row-detail">${e.done}/${e.total} concluidas · ${e.pending} pendientes · ${e.late} atrasadas</span>
              <span class="bar bar-sm"><span class="bar-fill" style="width:${e.pct}%;background:${areaColor(mainArea)}"></span></span>
            </button>`;
          })
          .join('')
      : '<div class="card empty"><p class="empty-title">Ningún empleado coincide.</p><p class="muted">Cambia el buscador o el filtro de área.</p></div>';

    return `<div class="stack">
      <input id="emp-search" class="search-input" type="search" placeholder="Buscar empleado por nombre…" value="${esc(ui.empSearch)}" autocomplete="off">
      <div class="chips-scroll">
        ${filters
          .map(
            (f) =>
              `<button class="chip-btn ${ui.empArea === f.key ? 'active' : ''}" type="button" data-emp-area="${f.key}">${esc(f.label)}</button>`
          )
          .join('')}
      </div>
      ${cards}
    </div>`;
  }

  // ---------- PANTALLA 3: VISTA EN VIVO (empleado y jefe) ----------
  function liveScreenHtml(data, editable, isBossView) {
    if (!data) {
      return `<div class="card empty"><p class="empty-title">Cargando vista del empleado…</p></div>`;
    }
    const tasks = data.tasks || [];
    const sum = data.summary || { total: tasks.length, done: 0, pct: 0, late: 0 };
    const mainArea = (data.roles && data.roles[0] && data.roles[0].key) || '';
    const roleText = (data.roles || []).map((r) => r.label).join(' · ') || 'Sin áreas asignadas';
    const cards = tasks.length
      ? tasks.map((t) => taskCardHtml(t, editable)).join('')
      : `<div class="card empty">
          <p class="empty-title">Sin tareas asignadas para este turno.</p>
          <p class="muted">Cuando haya tareas de su área en este turno aparecerán aquí.</p>
        </div>`;
    return `<div class="stack">
      ${isBossView ? `<button class="btn btn-secondary btn-sm" type="button" data-live-back>‹ Volver</button>` : ''}
      <section class="live-hero ${areaClass(mainArea)}">
        <div class="live-top">
          <div>
            <p class="live-name">${esc(data.user.name)}</p>
            <p class="live-area">${esc(roleText)}</p>
          </div>
          ${isBossView ? '<span class="readonly-badge">Solo lectura</span>' : ''}
        </div>
        <p class="live-pct">${pctText(sum.pct)}</p>
        <p class="hero-caption">${sum.done} de ${sum.total} tareas concluidas</p>
        <div class="bar bar-white"><div class="bar-fill" style="width:${sum.pct}%"></div></div>
      </section>
      <div class="task-list">${cards}</div>
    </div>`;
  }

  function taskCardHtml(t, editable) {
    const stateKey = t.status === 'concluida' ? 'concluida' : t.isLate ? 'atrasada' : t.status === 'en_curso' ? 'en_curso' : 'pendiente';
    const statusLabel = STATUS_LABELS[stateKey] || stateKey;
    const open = ui.openTasks.has(String(t.id));
    let deadlineText;
    if (t.status === 'concluida') {
      const lateDone = t.completedAt && t.completedAt > t.deadlineAt;
      deadlineText = `Concluida a las ${esc(t.completedLabel || '')}${lateDone ? ' · fuera de hora' : ''}`;
    } else if (t.isLate) {
      deadlineText = `vencía ${esc(t.deadlineLabel)} · ${t.minutesLate} min de atraso`;
    } else {
      deadlineText = `Hora límite ${esc(t.deadlineLabel)}`;
    }
    const stepsHtml = open
      ? `<div class="task-steps">
          <h4>Cómo se hace</h4>
          ${
            (t.steps || []).length
              ? `<ol class="steps">${t.steps.map((s, i) => `<li><span class="num">${i + 1}</span><span>${esc(s)}</span></li>`).join('')}</ol>`
              : '<p class="muted small">Sin pasos registrados para esta tarea.</p>'
          }
        </div>`
      : '';
    let actions = '';
    if (editable) {
      if (t.status === 'pendiente') {
        actions = `<div class="task-actions">
          <button class="btn btn-secondary btn-block" type="button" data-start="${t.id}">En proceso</button>
          <button class="btn btn-success btn-block" type="button" data-complete="${t.id}">Concluida</button>
        </div>`;
      } else if (t.status === 'en_curso') {
        actions = `<div class="task-actions">
          <button class="btn btn-success btn-block" type="button" data-complete="${t.id}">Concluida</button>
        </div>`;
      }
    } else if (t.status === 'concluida') {
      actions = `<div class="task-actions">
        <button class="btn btn-secondary btn-block" type="button" data-reopen="${t.id}">Reabrir tarea</button>
      </div>`;
    }
    const reopenNote =
      t.reopenedByName && t.reopenedAt
        ? `<p class="reopen-note">Reabierta por ${esc(t.reopenedByName)}</p>`
        : '';
    return `<article class="task-card ${stateKey}" data-task-card="${t.id}">
      <button class="task-main" type="button" data-toggle-steps="${t.id}" aria-expanded="${open ? 'true' : 'false'}">
        <span class="status-circle" aria-hidden="true">${STATUS_ICON[stateKey] || '○'}</span>
        <span class="task-info">
          <span class="task-title">${esc(t.title)}</span>
          <span class="task-meta status">${statusLabel}${t.areaLabel ? ` · ${esc(t.areaLabel)}` : ''}</span>
          <span class="task-meta ${!t.status.includes('concluida') && t.isLate ? 'late' : ''}">${deadlineText}</span>
        </span>
        <span class="task-chevron">${open ? '▾' : '▸'}</span>
      </button>
      ${stepsHtml}
      ${actions}
      ${reopenNote}
    </article>`;
  }

  function helpHtml(data) {
    const active = !!(data.help && data.help.active);
    return `<div style="margin-top:16px">
      <button id="btn-help" class="btn btn-secondary btn-block" type="button" ${active ? 'disabled' : ''}>
        ${active ? 'Ayuda enviada · un jefe fue avisado' : 'Necesito ayuda'}
      </button>
    </div>`;
  }

  // ---------- PANTALLA 4: TAREAS (catálogo editable) ----------
  function tareasHtml() {
    const list = (catalogData && catalogData.catalog) || [];
    const employees = (catalogData && catalogData.employees) || [];
    const areaFilters = [{ key: 'all', label: 'Todas' }, ...AREA_KEYS.map((k) => ({ key: k, label: AREA_SHORT[k] }))];

    if (ui.catForm) return catalogFormHtml(ui.catForm, employees);

    const filtered = list.filter((c) => ui.catalogArea === 'all' || c.area === ui.catalogArea);
    const items = filtered.length
      ? filtered
          .map((c) => {
            let repeatText;
            if (c.repeatMode === 'interval') repeatText = `Cada ${c.repeatHours} h dentro del turno`;
            else if (c.repeatMode === 'days')
              repeatText = `Días: ${(c.repeatDays || []).map((d) => WEEKDAYS[d].slice(0, 3)).join(', ')} · ${c.deadlineTime}`;
            else repeatText = `Todos los días · Hora límite ${c.deadlineTime}`;
            const assignText =
              c.assignMode === 'specific'
                ? `Asignada a ${(c.userIds || []).length} persona${(c.userIds || []).length === 1 ? '' : 's'}`
                : 'Área completa';
            return `<div class="catalog-card ${c.active ? '' : 'inactive'}" data-catalog-card="${c.id}">
              <div class="catalog-top">
                <div>
                  <p class="catalog-title">${esc(c.title)}</p>
                  <div class="catalog-meta">
                    ${areaChipKey(c.area)}
                    <span>Turno ${esc(c.shiftLabel || SHIFT_LABELS[c.shift] || c.shift)}</span>
                  </div>
                </div>
                <span class="badge ${c.active ? 'badge-active' : 'badge-inactive'}">${c.active ? 'Activa' : 'Inactiva'}</span>
              </div>
              <p class="catalog-meta">${esc(repeatText)}</p>
              <p class="catalog-meta">${esc(assignText)}</p>
              <div class="catalog-actions">
                <button class="btn btn-secondary btn-sm" type="button" data-edit-task="${c.id}">Editar</button>
                <button class="btn ${c.active ? 'btn-danger' : 'btn-secondary'} btn-sm" type="button" data-toggle-catalog="${c.id}" data-catalog-title="${esc(c.title)}" data-catalog-active="${c.active ? '1' : '0'}">${c.active ? 'Desactivar' : 'Activar'}</button>
              </div>
            </div>`;
          })
          .join('')
      : `<div class="card empty"><p class="empty-title">${catalogData ? 'No hay tareas en esta área.' : 'Cargando catálogo…'}</p></div>`;

    return `<div class="stack">
      <button class="btn btn-success btn-block" type="button" data-new-task>+ Nueva tarea</button>
      <div class="chips-scroll">
        ${areaFilters
          .map(
            (f) =>
              `<button class="chip-btn ${ui.catalogArea === f.key ? 'active' : ''}" type="button" data-cat-area="${f.key}">${esc(f.label)}</button>`
          )
          .join('')}
      </div>
      ${items}
    </div>`;
  }

  function blankCatForm() {
    return {
      id: null,
      title: '',
      area: '',
      steps: '',
      shift: '',
      deadlineTime: '',
      repeatMode: 'daily',
      repeatDays: [],
      repeatHours: 2,
      assignMode: 'area',
      userIds: [],
      active: true,
    };
  }
  function catFormFromItem(c) {
    return {
      id: c.id,
      title: c.title,
      area: c.area,
      steps: (c.steps || []).join('\n'),
      shift: c.shift,
      deadlineTime: c.deadlineTime || '',
      repeatMode: c.repeatMode || 'daily',
      repeatDays: c.repeatDays || [],
      repeatHours: c.repeatHours || 2,
      assignMode: c.assignMode || 'area',
      userIds: c.userIds || [],
      active: !!c.active,
    };
  }

  function catalogFormHtml(f, employees) {
    const areaOpts = AREA_KEYS.map(
      (k) => `<option value="${k}" ${f.area === k ? 'selected' : ''}>${esc(AREA_LABELS[k])}</option>`
    ).join('');
    const shiftOpts = Object.keys(SHIFT_LABELS)
      .map((k) => `<option value="${k}" ${f.shift === k ? 'selected' : ''}>${SHIFT_LABELS[k]}</option>`)
      .join('');
    const daysHtml =
      f.repeatMode === 'days'
        ? `<div class="field"><span>Días específicos</span><div class="check-row">${WEEKDAYS.map(
            (d, i) =>
              `<label class="check"><input type="checkbox" id="cat-day-${i}" data-cat-day="${i}" ${f.repeatDays.includes(i) ? 'checked' : ''}><span>${d}</span></label>`
          ).join('')}</div></div>`
        : '';
    const hoursHtml =
      f.repeatMode === 'interval'
        ? `<label class="field" for="cat-hours">Cada cuántas horas dentro del turno
            <input id="cat-hours" type="number" min="1" max="8" step="1" value="${esc(f.repeatHours)}" data-cat-field="repeatHours">
          </label>`
        : `<label class="field" for="cat-deadline">Hora límite
            <input id="cat-deadline" type="time" value="${esc(f.deadlineTime)}" data-cat-field="deadlineTime">
          </label>`;
    const usersHtml =
      f.assignMode === 'specific'
        ? `<div class="field"><span>Empleados específicos</span><div class="check-row">${
            employees.length
              ? employees
                  .map(
                    (e) =>
                      `<label class="check"><input type="checkbox" id="cat-user-${e.id}" data-cat-user="${e.id}" ${f.userIds.includes(e.id) ? 'checked' : ''}><span>${esc(e.name)}</span></label>`
                  )
                  .join('')
              : '<span class="muted small">No hay empleados activos.</span>'
          }</div></div>`
        : '';
    return `<div class="stack">
      <button class="btn btn-secondary btn-sm" type="button" data-cat-cancel>‹ Volver al catálogo</button>
      <form class="card form-card" id="catalog-form" novalidate>
        <h2>${f.id ? 'Editar tarea' : 'Nueva tarea'}</h2>
        <label class="field" for="cat-title">Nombre de la tarea
          <input id="cat-title" type="text" value="${esc(f.title)}" data-cat-field="title" autocomplete="off">
        </label>
        <label class="field" for="cat-area">Área
          <select id="cat-area" data-cat-field="area" data-cat-rerender="1">
            <option value="">Elegir área…</option>
            ${areaOpts}
          </select>
        </label>
        <label class="field" for="cat-steps">Cómo se hace (un paso por línea)
          <textarea id="cat-steps" data-cat-field="steps" placeholder="Paso 1&#10;Paso 2&#10;Paso 3">${esc(f.steps)}</textarea>
        </label>
        <label class="field" for="cat-shift">Turno
          <select id="cat-shift" data-cat-field="shift" data-cat-rerender="1">
            <option value="">Elegir turno…</option>
            ${shiftOpts}
          </select>
        </label>
        ${hoursHtml}
        <label class="field" for="cat-repeat">Se repite
          <select id="cat-repeat" data-cat-field="repeatMode" data-cat-rerender="1">
            <option value="daily" ${f.repeatMode === 'daily' ? 'selected' : ''}>Todos los días</option>
            <option value="days" ${f.repeatMode === 'days' ? 'selected' : ''}>Días específicos</option>
            <option value="interval" ${f.repeatMode === 'interval' ? 'selected' : ''}>Cada N horas dentro del turno</option>
          </select>
        </label>
        ${daysHtml}
        <label class="field" for="cat-assign">Asignar a
          <select id="cat-assign" data-cat-field="assignMode" data-cat-rerender="1">
            <option value="area" ${f.assignMode === 'area' ? 'selected' : ''}>Área completa</option>
            <option value="specific" ${f.assignMode === 'specific' ? 'selected' : ''}>Empleados específicos</option>
          </select>
        </label>
        ${usersHtml}
        <label class="check"><input id="cat-active" type="checkbox" data-cat-field="active" data-cat-rerender="1" ${f.active ? 'checked' : ''}><span>Activa</span></label>
        <div class="form-actions">
          <button class="btn btn-secondary" type="button" data-cat-cancel>Cancelar</button>
          <button class="btn btn-success" type="button" data-cat-save>Guardar tarea</button>
        </div>
      </form>
    </div>`;
  }

  // ---------- PANTALLA 5: ALERTAS Y CIERRE ----------
  function alertasHtml() {
    const s = bossData;
    const groups = s.lateGroups || [];
    const groupsHtml = groups.length
      ? groups
          .map((g) => {
            const open = ui.openAlert === g.key;
            const people = open
              ? `<div class="alert-people">${g.employees
                  .map(
                    (e) =>
                      `<button class="alert-person" type="button" data-open-live="${e.id}">
                        <span>${esc(e.name)} · vencía ${esc(e.deadlineLabel)}</span>
                        <span>${e.minutesLate} min ›</span>
                      </button>`
                  )
                  .join('')}</div>`
              : '';
            return `<div class="alert-group">
              <button class="alert-group-btn" type="button" data-toggle-alert="${esc(g.key)}">
                <span class="row-main">
                  <span class="alert-group-title">${esc(g.title)}</span>
                  <span class="alert-group-meta">${esc(g.areaLabel)} · venció ${esc(g.deadlineLabel)} · ${g.minutesLate} min de atraso</span>
                </span>
                <span class="alert-group-count">${g.count} persona${g.count === 1 ? '' : 's'}<br>${open ? '▾' : '▸'}</span>
              </button>
              ${people}
            </div>`;
          })
          .join('')
      : '<div class="card empty"><p class="empty-title">Sin tareas atrasadas.</p><p class="muted">Todo al día por ahora.</p></div>';

    const helps = s.helpAlerts || [];
    const helpsHtml = helps.length
      ? `<h2 class="section-title">Pedidos de ayuda</h2>${helps
          .map(
            (x) => `<div class="alert-group" style="border-left-color:#F97316">
              <div class="alert-group-btn">
                <span class="row-main">
                  <span class="alert-group-title">${esc(x.employee)} pide ayuda</span>
                  <span class="alert-group-meta" style="color:#B45309">${x.minutesAgo < 1 ? 'Ahora mismo' : `Hace ${x.minutesAgo} min`}</span>
                </span>
                <button class="btn btn-danger btn-sm" type="button" data-resolve-help="${x.id}">Atender</button>
              </div>
            </div>`
          )
          .join('')}`
      : '';

    const summaries = s.summaries || [];
    const summariesHtml = summaries.length
      ? summaries
          .map((sm) => {
            const data = sm.data;
            const areaBlock = data && data.byArea
              ? `<div class="summary-block">${data.byArea
                  .filter((a) => a.total > 0)
                  .map(
                    (a) =>
                      `<div class="summary-line"><span>${esc(a.label)}</span><span>${a.done}/${a.total} · ${pctText(a.pct)}</span></div>`
                  )
                  .join('')}</div>`
              : '';
            const empBlock = data && data.byEmployee
              ? `<div class="summary-block">${data.byEmployee
                  .map(
                    (e) =>
                      `<div class="summary-line"><span>${esc(e.name)}</span><span>${e.done}/${e.total}${e.late ? ` · ${e.late} atrasada${e.late === 1 ? '' : 's'}` : ''}</span></div>`
                  )
                  .join('')}</div>`
              : '';
            const stats =
              sm.pct != null
                ? `<div class="summary-stats">
                    <span class="stat-pill"><strong>${pctText(sm.pct)}</strong>Avance</span>
                    <span class="stat-pill"><strong>${sm.done}/${sm.total}</strong>Concluidas</span>
                    <span class="stat-pill"><strong>${sm.late}</strong>Atrasadas</span>
                  </div>`
                : '';
            return `<div class="summary-card">
              <div>
                <p class="summary-head">${esc(sm.heading)}</p>
                <p class="summary-date">${esc(sm.dateLabel)}</p>
              </div>
              ${stats}
              ${areaBlock}
              ${empBlock}
              <p class="summary-text">${esc(sm.text)}</p>
            </div>`;
          })
          .join('')
      : '<div class="card empty"><p class="empty-title">Sin cierres guardados todavía.</p><p class="muted">Al terminar cada turno se guarda aquí su resumen: Mañana 14:00 · Tarde 22:00 · Noche 06:00.</p></div>';

    return `<div class="stack">
      <section class="alert-summary">
        <p class="alert-summary-num">${s.lateCount || 0} tareas atrasadas · ${s.lateDistinct || 0} tareas distintas</p>
        <p class="alert-summary-sub">Agrupadas por tarea. Toca una alerta para ver las personas.</p>
      </section>
      ${groupsHtml}
      ${helpsHtml}
      <h2 class="section-title">Resumen de cierre</h2>
      ${summariesHtml}
    </div>`;
  }

  // ---------- PANTALLA 6: ADMIN ----------
  function adminHtml() {
    const s = bossData;
    const members = s.members || [];
    const isAdmin = !!s.user.isAdmin;
    const a = ui.admin.add;
    const roleChecks = AREA_KEYS.map(
      (k) =>
        `<label class="check"><input type="checkbox" id="add-role-${k}" data-add-role="${k}" ${a.roles.includes(k) ? 'checked' : ''}><span>${esc(AREA_LABELS[k])}</span></label>`
    ).join('');

    const addBox = !isAdmin
      ? '<div class="helper-box">Solo el Administrador puede agregar personas, crear contraseñas o quitar personas. Los Jefes pueden ver la lista y gestionar áreas.</div>'
      : ui.admin.addOpen
        ? `<div class="card form-card">
            <h2>Agregar persona</h2>
            <label class="field" for="add-username">Usuario
              <input id="add-username" type="text" autocomplete="off" autocapitalize="none" spellcheck="false" value="${esc(a.username)}" data-add-field="username">
            </label>
            <label class="field" for="add-name">Nombre
              <input id="add-name" type="text" autocomplete="off" value="${esc(a.name)}" data-add-field="name">
            </label>
            <label class="field" for="add-type">Permiso
              <select id="add-type" data-add-field="type" data-add-rerender="1">
                <option value="empleado" ${a.type === 'empleado' ? 'selected' : ''}>Empleado</option>
                <option value="jefe" ${a.type === 'jefe' ? 'selected' : ''}>Jefe</option>
              </select>
            </label>
            ${
              a.type === 'empleado'
                ? `<div class="field"><span>Áreas</span><div class="check-row">${roleChecks}</div></div>`
                : ''
            }
            <label class="field" for="add-password">Contraseña (opcional, mínimo 8)
              <input id="add-password" type="password" autocomplete="new-password" value="${esc(a.password)}" data-add-field="password">
            </label>
            <p class="muted small">Si la dejas vacía, la persona queda «Sin contraseña» hasta que crees una.</p>
            <div class="form-actions">
              <button class="btn btn-secondary" type="button" data-admin-cancel>Cancelar</button>
              <button class="btn btn-primary" type="button" data-admin-create>Crear persona</button>
            </div>
          </div>`
        : '<button class="btn btn-primary btn-block" type="button" data-admin-add-toggle>+ Agregar persona</button>';

    const list = members
      .map((m) => {
        const kind = m.isAdmin ? 'Administrador' : m.isBoss ? 'Jefe' : 'Empleado';
        const kindClass = m.isAdmin ? 'tag-role-admin' : m.isBoss ? 'tag-role-boss' : 'tag-role-emp';
        const mainArea = (m.roles || [])[0] || '';
        const chips = (m.roles || [])
          .map(
            (k) =>
              `<span class="role-chip">${esc(AREA_SHORT[k] || areaLabel(k))}<button type="button" data-remove-role="${m.id}" data-role="${k}" data-member-name="${esc(m.name)}">Quitar</button></span>`
          )
          .join('');
        const available = AREA_KEYS.filter((k) => !(m.roles || []).includes(k));
        const pickValue = ui.admin.areaPick[m.id] || '';
        const areaEditor = !m.isBoss
          ? `<div class="member-areas">${chips || '<span class="muted small">Sin áreas</span>'}</div>
             ${
               available.length
                 ? `<div class="assign-row">
                     <select id="area-pick-${m.id}" data-area-pick="${m.id}" aria-label="Área para asignar a ${esc(m.name)}">
                       <option value="" ${pickValue === '' ? 'selected' : ''}>Elegir área…</option>
                       ${available
                         .map(
                           (k) =>
                             `<option value="${k}" ${pickValue === k ? 'selected' : ''}>${esc(AREA_LABELS[k])}</option>`
                         )
                         .join('')}
                     </select>
                     <button class="btn btn-secondary btn-sm" type="button" data-assign-role="${m.id}">+ Asignar</button>
                   </div>`
                 : ''
             }`
          : '<p class="muted small">Acceso total como ' + esc(kind) + ' · sin área específica</p>';

        const passRow =
          isAdmin && ui.admin.passFor === m.id
            ? `<div class="pass-row">
                <input id="pass-input-${m.id}" type="password" autocomplete="new-password" placeholder="Nueva contraseña (mín. 8)" value="${esc(ui.admin.passValue)}" data-pass-input="${m.id}">
                <button class="btn btn-primary btn-sm" type="button" data-save-pass="${m.id}">Guardar</button>
              </div>`
            : '';
        const actions = isAdmin
          ? `<div class="member-actions">
              <button class="btn btn-secondary btn-sm" type="button" data-pass-toggle="${m.id}">${ui.admin.passFor === m.id ? 'Cancelar' : 'Contraseña'}</button>
              ${
                m.id === s.user.id
                  ? ''
                  : `<button class="btn btn-danger btn-sm" type="button" data-delete-user="${m.id}" data-user-name="${esc(m.name)}">Quitar</button>`
              }
            </div>`
          : '';
        return `<div class="member-card" data-member-card="${m.id}">
          <div class="member-head">
            <span class="avatar ${areaClass(mainArea)}">${esc(initial(m.name))}</span>
            <div class="member-id">
              <p class="member-name">${esc(m.name)}</p>
              <p class="member-sub">@${esc(m.username)}</p>
              <div class="tags" style="margin-top:4px">
                <span class="tag ${kindClass}">${kind}</span>
                <span class="tag ${m.hasPassword ? 'tag-ok' : 'tag-warn'}">${m.hasPassword ? 'Con contraseña' : 'Sin contraseña'}</span>
              </div>
            </div>
          </div>
          ${areaEditor}
          ${passRow}
          ${actions}
        </div>`;
      })
      .join('');

    return `<div class="stack">
      ${addBox}
      <h2 class="section-title">Personas (${members.length})</h2>
      ${list}
    </div>`;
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
    const timer = setTimeout(() => el.remove(), 12000);
    el.querySelector('.btn-toast').addEventListener('click', () => {
      clearTimeout(timer);
      el.remove();
    });
  }

  // ---------- acciones ----------
  async function taskAction(id, action) {
    try {
      await api(`/api/tasks/${id}/${action}`, { method: 'POST' });
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo actualizar la tarea', body: e.message, kind: 'alerta' });
    }
  }
  async function reopenTask(id) {
    if (!window.confirm('¿Reabrir esta tarea concluida? Quedará registrado quién y cuándo.')) return;
    try {
      await api(`/api/tasks/${id}/reopen`, { method: 'POST' });
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo reabrir', body: e.message, kind: 'alerta' });
    }
  }
  async function openLive(id) {
    ui.liveBack = ui.tab;
    ui.liveId = Number(id);
    liveData = null;
    render();
    try {
      liveData = await api(`/api/employees/${ui.liveId}/live`);
    } catch (e) {
      showToast({ title: 'No se pudo abrir la vista', body: e.message, kind: 'alerta' });
      ui.liveId = null;
    }
    render();
  }
  async function saveCatalog() {
    const f = ui.catForm;
    if (!f) return;
    if (!f.title.trim()) return showToast({ title: 'Falta el nombre', body: 'Escribe el nombre de la tarea.', kind: 'alerta' });
    if (!f.area) return showToast({ title: 'Falta el área', body: 'Elige un área para la tarea.', kind: 'alerta' });
    if (!f.shift) return showToast({ title: 'Falta el turno', body: 'Elige un turno para la tarea.', kind: 'alerta' });
    if (f.repeatMode === 'days' && !f.repeatDays.length)
      return showToast({ title: 'Faltan los días', body: 'Elige al menos un día de la semana.', kind: 'alerta' });
    if (f.assignMode === 'specific' && !f.userIds.length)
      return showToast({ title: 'Faltan las personas', body: 'Elige al menos una persona.', kind: 'alerta' });
    const payload = {
      title: f.title.trim(),
      area: f.area,
      shift: f.shift,
      steps: f.steps
        .split('\n')
        .map((s) => s.trim())
        .filter(Boolean),
      repeatMode: f.repeatMode,
      repeatDays: f.repeatDays,
      repeatHours: Number(f.repeatHours) || 2,
      assignMode: f.assignMode,
      userIds: f.userIds,
      active: !!f.active,
    };
    if (f.repeatMode !== 'interval' && f.deadlineTime) payload.deadlineTime = f.deadlineTime;
    try {
      if (f.id) await api(`/api/catalog/${f.id}`, { method: 'PUT', body: payload });
      else await api('/api/catalog', { method: 'POST', body: payload });
      ui.catForm = null;
      await loadCatalog();
      await refreshData();
      showToast({ title: 'Tarea guardada', body: 'La tarea quedó en D1 y sus asignaciones están listas.' });
    } catch (e) {
      showToast({ title: 'No se pudo guardar', body: e.message, kind: 'alerta' });
    }
  }
  async function toggleCatalog(id, title, currentlyActive) {
    const msg = currentlyActive
      ? `¿Desactivar «${title}»? Dejará de generar tareas nuevas. No se borra el historial de tareas concluidas.`
      : `¿Activar «${title}»? Volverá a generar tareas en el turno.`;
    if (!window.confirm(msg)) return;
    try {
      await api(`/api/catalog/${id}/toggle`, { method: 'POST', body: { active: !currentlyActive } });
      await loadCatalog();
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo cambiar', body: e.message, kind: 'alerta' });
    }
  }
  async function resolveHelp(id) {
    try {
      await api(`/api/help/${id}/resolve`, { method: 'POST' });
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo atender', body: e.message, kind: 'alerta' });
    }
  }
  async function doHelp() {
    try {
      await api('/api/help', { method: 'POST' });
      showToast({ title: 'Ayuda enviada', body: 'Un jefe fue avisado. Sigue con otra tarea mientras llega.' });
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo enviar', body: e.message, kind: 'alerta' });
    }
  }

  // ----- acciones de administración -----
  async function createUser() {
    const f = ui.admin.add;
    const username = f.username.trim().toLowerCase();
    const name = f.name.trim();
    const type = f.type === 'jefe' ? 'jefe' : 'empleado';
    const roles = type === 'empleado' ? AREA_KEYS.filter((k) => f.roles.includes(k)) : [];
    if (!/^[a-z0-9._-]{2,30}$/.test(username)) {
      return showToast({ title: 'Revisa el usuario', body: 'Usa de 2 a 30 letras minúsculas, números, punto, guion o guion bajo.', kind: 'alerta' });
    }
    if (!name) return showToast({ title: 'Falta el nombre', body: 'Escribe el nombre de la persona.', kind: 'alerta' });
    if (type === 'empleado' && roles.length === 0)
      return showToast({ title: 'Falta el área', body: 'Elige al menos un área para el empleado.', kind: 'alerta' });
    if (f.password && f.password.length < 8)
      return showToast({ title: 'Contraseña corta', body: 'La contraseña debe tener al menos 8 caracteres.', kind: 'alerta' });
    try {
      await api('/api/admin/users', {
        method: 'POST',
        body: { username, name, type, roles, password: f.password || undefined },
      });
      ui.admin.addOpen = false;
      ui.admin.add = { username: '', name: '', type: 'empleado', roles: [], password: '' };
      await refreshData();
      showToast({ title: 'Persona agregada', body: `${name} (@${username}) ya está en el equipo.` });
    } catch (e) {
      showToast({ title: 'No se pudo agregar', body: e.message, kind: 'alerta' });
    }
  }
  async function savePassword(id) {
    const password = ui.admin.passValue;
    if (password.length < 8)
      return showToast({ title: 'Contraseña corta', body: 'La contraseña debe tener al menos 8 caracteres.', kind: 'alerta' });
    const m = (bossData.members || []).find((x) => x.id === id);
    try {
      await api(`/api/admin/users/${id}/password`, { method: 'POST', body: { password } });
      ui.admin.passFor = null;
      ui.admin.passValue = '';
      await refreshData();
      showToast({ title: 'Contraseña guardada', body: `${m ? m.name : 'La persona'} ya puede entrar con la nueva contraseña.` });
    } catch (e) {
      showToast({ title: 'No se pudo guardar', body: e.message, kind: 'alerta' });
    }
  }
  async function deleteUser(id) {
    const m = (bossData.members || []).find((x) => x.id === id);
    const label = m ? m.name : 'esta persona';
    if (!window.confirm(`¿Quitar a ${label}? Se borran su cuenta, sus tareas y sus sesiones.`)) return;
    try {
      await api(`/api/admin/users/${id}`, { method: 'DELETE' });
      if (ui.admin.passFor === id) {
        ui.admin.passFor = null;
        ui.admin.passValue = '';
      }
      await refreshData();
      showToast({ title: 'Persona quitada', body: `${label} ya no está en el equipo.` });
    } catch (e) {
      showToast({ title: 'No se pudo quitar', body: e.message, kind: 'alerta' });
    }
  }
  async function setRoles(userId, roles) {
    try {
      await api(`/api/team/${userId}/roles`, { method: 'PUT', body: { roles } });
      await refreshData();
    } catch (e) {
      showToast({ title: 'No se pudo guardar el área', body: e.message, kind: 'alerta' });
    }
  }
  async function removeRole(userId, role) {
    const m = (bossData.members || []).find((x) => x.id === userId);
    if (!m) return;
    const next = (m.roles || []).filter((k) => k !== role);
    if (next.length === 0) {
      return showToast({ title: 'No se puede quitar', body: 'Cada empleado debe tener al menos un área.', kind: 'alerta' });
    }
    await setRoles(userId, next);
  }
  async function assignRole(userId) {
    const m = (bossData.members || []).find((x) => x.id === userId);
    if (!m) return;
    const sel = document.getElementById(`area-pick-${userId}`);
    const value = sel ? sel.value : '';
    if (!value) {
      return showToast({ title: 'Elige un área', body: 'Selecciona un área del selector antes de asignar.', kind: 'alerta' });
    }
    const next = [...(m.roles || [])];
    if (!next.includes(value)) next.push(value);
    ui.admin.areaPick[userId] = '';
    await setRoles(userId, next);
  }

  // ---------- eventos ----------
  async function onClick(ev) {
    const tabBtn = ev.target.closest('[data-tab]');
    if (tabBtn) {
      ui.tab = tabBtn.dataset.tab;
      ui.liveId = null;
      liveData = null;
      ui.catForm = null;
      if (ui.tab === 'tareas') {
        await loadCatalog();
      }
      render();
      window.scrollTo({ top: 0 });
      return;
    }

    const el = ev.target.closest(
      '[data-open-live],[data-live-back],[data-toggle-steps],[data-start],[data-complete],[data-reopen],[data-emp-area],[data-new-task],[data-edit-task],[data-toggle-catalog],[data-cat-cancel],[data-cat-save],[data-toggle-alert],[data-resolve-help],[data-admin-add-toggle],[data-admin-cancel],[data-admin-create],[data-pass-toggle],[data-save-pass],[data-delete-user],[data-remove-role],[data-assign-role],#btn-logout,#btn-help'
    );
    if (!el || el.disabled) return;

    if (el.id === 'btn-logout') return logout();
    if (el.id === 'btn-help') return doHelp();

    if (el.dataset.openLive) return openLive(el.dataset.openLive);
    if (el.dataset.liveBack !== undefined) {
      ui.liveId = null;
      liveData = null;
      ui.tab = ui.liveBack || 'inicio';
      render();
      return;
    }
    if (el.dataset.toggleSteps) {
      const key = String(el.dataset.toggleSteps);
      if (ui.openTasks.has(key)) ui.openTasks.delete(key);
      else ui.openTasks.add(key);
      render();
      return;
    }
    if (el.dataset.start) return taskAction(el.dataset.start, 'start');
    if (el.dataset.complete) return taskAction(el.dataset.complete, 'complete');
    if (el.dataset.reopen) return reopenTask(el.dataset.reopen);
    if (el.dataset.empArea) {
      ui.empArea = el.dataset.empArea;
      render();
      return;
    }
    if (el.dataset.newTask !== undefined) {
      ui.catForm = blankCatForm();
      render();
      window.scrollTo({ top: 0 });
      return;
    }
    if (el.dataset.editTask) {
      const item = ((catalogData && catalogData.catalog) || []).find((c) => String(c.id) === String(el.dataset.editTask));
      if (item) {
        ui.catForm = catFormFromItem(item);
        render();
        window.scrollTo({ top: 0 });
      }
      return;
    }
    if (el.dataset.toggleCatalog) {
      return toggleCatalog(Number(el.dataset.toggleCatalog), el.dataset.catalogTitle || 'esta tarea', el.dataset.catalogActive === '1');
    }
    if (el.dataset.catCancel !== undefined) {
      ui.catForm = null;
      render();
      return;
    }
    if (el.dataset.catSave !== undefined) return saveCatalog();
    if (el.dataset.toggleAlert) {
      ui.openAlert = ui.openAlert === el.dataset.toggleAlert ? null : el.dataset.toggleAlert;
      render();
      return;
    }
    if (el.dataset.resolveHelp) return resolveHelp(Number(el.dataset.resolveHelp));
    if (el.dataset.adminAddToggle !== undefined) {
      ui.admin.addOpen = true;
      render();
      return;
    }
    if (el.dataset.adminCancel !== undefined) {
      ui.admin.addOpen = false;
      ui.admin.add = { username: '', name: '', type: 'empleado', roles: [], password: '' };
      render();
      return;
    }
    if (el.dataset.adminCreate !== undefined) return createUser();
    if (el.dataset.passToggle) {
      const id = Number(el.dataset.passToggle);
      ui.admin.passFor = ui.admin.passFor === id ? null : id;
      ui.admin.passValue = '';
      render();
      return;
    }
    if (el.dataset.savePass) return savePassword(Number(el.dataset.savePass));
    if (el.dataset.deleteUser) return deleteUser(Number(el.dataset.deleteUser));
    if (el.dataset.removeRole) return removeRole(Number(el.dataset.removeRole), el.dataset.role);
    if (el.dataset.assignRole) return assignRole(Number(el.dataset.assignRole));
  }

  function onInput(ev) {
    const el = ev.target;
    if (!el || !el.dataset) return;
    if (el.id === 'emp-search') {
      ui.empSearch = el.value;
      render();
      return;
    }
    if (el.dataset.catField) {
      if (!ui.catForm) return;
      const field = el.dataset.catField;
      if (el.type === 'checkbox') ui.catForm[field] = el.checked;
      else ui.catForm[field] = el.value;
      if (el.dataset.catRerender) render();
      return;
    }
    if (el.dataset.addField) {
      const field = el.dataset.addField;
      ui.admin.add[field] = el.value;
      if (el.dataset.addRerender) render();
      return;
    }
    if (el.dataset.passInput) {
      ui.admin.passValue = el.value;
      return;
    }
    if (el.dataset.areaPick) {
      ui.admin.areaPick[Number(el.dataset.areaPick)] = el.value;
      return;
    }
  }

  function onChange(ev) {
    const el = ev.target;
    if (!el || !el.dataset) return;
    if (el.dataset.catDay !== undefined) {
      if (!ui.catForm) return;
      const day = Number(el.dataset.catDay);
      const list = new Set(ui.catForm.repeatDays || []);
      if (el.checked) list.add(day);
      else list.delete(day);
      ui.catForm.repeatDays = [...list].sort((a, b) => a - b);
      return;
    }
    if (el.dataset.catUser !== undefined) {
      if (!ui.catForm) return;
      const uid = Number(el.dataset.catUser);
      const list = new Set(ui.catForm.userIds || []);
      if (el.checked) list.add(uid);
      else list.delete(uid);
      ui.catForm.userIds = [...list];
      return;
    }
    if (el.dataset.addRole) {
      const k = el.dataset.addRole;
      const list = [...(ui.admin.add.roles || [])];
      if (el.checked) {
        if (!list.includes(k)) list.push(k);
      } else {
        ui.admin.add.roles = list.filter((x) => x !== k);
        return;
      }
      ui.admin.add.roles = list;
      return;
    }
    onInput(ev);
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
    document.addEventListener('input', onInput);
    document.addEventListener('change', onChange);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && token) poll();
    });
    if (token) {
      startPolling();
      refreshData().catch(() => logoutLocal());
    } else {
      logoutLocal();
    }
  }

  init();
})();
