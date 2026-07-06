const state = {
  view: 'dashboard',
  clientFilter: '',
  dueFilter: 'hoy'
};

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => Array.from(document.querySelectorAll(selector));

const api = async (url, options = {}) => {
  const res = await fetch(url, {
    headers: { 'Content-Type': 'application/json' },
    ...options
  });
  if (!res.ok) {
    const detail = await res.json().catch(() => ({}));
    throw new Error(detail.error || detail.detail || 'No se pudo completar la accion');
  }
  return res.json();
};

const fmt = (value) => value === null || value === undefined || value === '' ? '-' : String(value);
const esc = (value) => fmt(value)
  .replaceAll('&', '&amp;')
  .replaceAll('<', '&lt;')
  .replaceAll('>', '&gt;')
  .replaceAll('"', '&quot;')
  .replaceAll("'", '&#39;');

const money = (value) => {
  const n = Number(value || 0);
  return n ? `$ ${n.toLocaleString('es-AR')}` : '$ 0';
};

const date = (value) => {
  if (!value) return '-';
  const s = String(value);
  return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : s;
};

const dateTime = (value) => {
  if (!value) return '-';
  const d = new Date(value);
  if (Number.isNaN(d.getTime())) return fmt(value);
  return d.toLocaleString('es-AR', { dateStyle: 'short', timeStyle: 'short' });
};

const shortText = (value, length = 74) => {
  const s = fmt(value);
  return s.length > length ? `${s.slice(0, length - 1)}...` : s;
};

const status = (value) => {
  const raw = String(value || '');
  const cls = raw.toLowerCase().replace(/[^a-z0-9_-]/g, '_');
  return `<span class="status ${cls}">${esc(value)}</span>`;
};

const toast = (message) => {
  const el = $('#toast');
  el.textContent = message;
  el.hidden = false;
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => { el.hidden = true; }, 3200);
};

const setView = async (view) => {
  state.view = view;
  $$('.nav-item').forEach(btn => btn.classList.toggle('active', btn.dataset.view === view));
  $$('.view').forEach(section => section.classList.toggle('active', section.id === `${view}View`));

  const titles = {
    dashboard: ['Panel', 'Resumen operativo del gimnasio'],
    clientes: ['Clientes', 'Gestion de socios, leads y membresias'],
    vencimientos: ['Vencimientos', 'Cuotas que requieren seguimiento'],
    pagos: ['Pagos', 'Comprobantes pendientes de revision'],
    clases: ['Clases de prueba', 'Solicitudes y agenda comercial'],
    leads: ['Leads', 'Contactos interesados que aun no estan activos'],
    actividad: ['Actividad', 'Ultimos eventos registrados']
  };
  const [title, subtitle] = titles[view];
  $('#pageTitle').textContent = title;
  $('#pageSubtitle').textContent = subtitle;
  await loadCurrentView();
};

const loadDashboard = async () => {
  const [kpis, today, activity] = await Promise.all([
    api('/api/kpis'),
    api('/api/vencimientos/hoy'),
    api('/api/actividad')
  ]);

  const cards = [
    ['Clientes activos', kpis.clientes_activos, 'members', 'Socios entrenando'],
    ['Vencen hoy', kpis.vencen_hoy, 'today', 'Cobrar o recordar'],
    ['Vencen 48 hs', kpis.vencen_48h, 'warning', 'Seguimiento cercano'],
    ['Vencidos', kpis.vencidos, 'danger', 'Recuperacion'],
    ['Comprobantes', kpis.comprobantes_pendientes, 'payments', 'Revision pendiente'],
    ['Clases prueba', kpis.clases_prueba_pendientes, 'classes', 'Agenda comercial'],
    ['Requieren humano', kpis.requieren_humano, 'human', 'Derivaciones'],
    ['Ingresos mes', money(kpis.ingresos_confirmados_mes), 'income', 'Pagos confirmados']
  ];

  $('#kpiGrid').innerHTML = cards.map(([label, value, kind, hint]) => `
    <article class="kpi ${kind}">
      <span>${label}</span>
      <strong>${esc(value)}</strong>
      <small>${hint}</small>
    </article>
  `).join('');

  renderAlertStrip(kpis);

  $('#todayDueRows').innerHTML = rowsOrEmpty(today, 4, today.map(row => `
    <tr>
      <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
      <td>${esc(row.telefono)}</td>
      <td>${esc(row.plan_nombre)}</td>
      <td>${date(row.fecha_vencimiento)}</td>
    </tr>
  `));

  $('#recentActivity').innerHTML = activity.slice(0, 10).map(activityItem).join('') || emptyBlock('Sin actividad reciente');
};

const loadClientes = async () => {
  const qs = new URLSearchParams();
  if (state.clientFilter) qs.set('bandeja', state.clientFilter);
  const rows = await api(`/api/clientes?${qs.toString()}`);
  $('#clientesCount').textContent = `${rows.length} registros`;
  $('#clientesRows').innerHTML = rowsOrEmpty(rows, 8, rows.map(clienteRow));
};

const loadVencimientos = async () => {
  const rows = await api(`/api/vencimientos/${state.dueFilter}`);
  $('#vencimientosCount').textContent = `${rows.length} registros`;
  $('#vencimientosTitle').textContent = {
    hoy: 'Vencen hoy',
    '48h': 'Vencen en 48 hs',
    vencidos: 'Vencidos'
  }[state.dueFilter];
  $('#vencimientosRows').innerHTML = rowsOrEmpty(rows, 8, rows.map(vencimientoRow));
};

const loadPagos = async () => {
  const rows = await api('/api/pagos/pendientes');
  $('#pagosCount').textContent = `${rows.length} pendientes`;
  $('#pagosRows').innerHTML = rowsOrEmpty(rows, 7, rows.map(pagoRow));
};

const loadClases = async () => {
  const rows = await api('/api/clases-prueba');
  $('#clasesCount').textContent = `${rows.length} pendientes`;
  $('#clasesRows').innerHTML = rowsOrEmpty(rows, 7, rows.map(claseRow));
};

const loadLeads = async () => {
  const rows = await api('/api/leads');
  $('#leadsCount').textContent = `${rows.length} leads`;
  $('#leadsRows').innerHTML = rowsOrEmpty(rows, 7, rows.map(leadRow));
};

const loadActividad = async () => {
  const rows = await api('/api/actividad');
  $('#actividadCount').textContent = `${rows.length} eventos`;
  $('#actividadRows').innerHTML = rows.map(activityItem).join('') || emptyBlock('Sin actividad reciente');
};

const loadCurrentView = async () => {
  try {
    const loaders = {
      dashboard: loadDashboard,
      clientes: loadClientes,
      vencimientos: loadVencimientos,
      pagos: loadPagos,
      clases: loadClases,
      leads: loadLeads,
      actividad: loadActividad
    };
    await loaders[state.view]();
  } catch (error) {
    toast(error.message);
  }
};

const rowsOrEmpty = (rows, colspan, htmlRows) => {
  if (!rows.length) return `<tr><td colspan="${colspan}">Sin registros para mostrar.</td></tr>`;
  return htmlRows.join('');
};

const emptyBlock = (message) => `<div class="activity-item"><strong>${message}</strong><span>No hay datos por ahora.</span></div>`;

const renderAlertStrip = (kpis) => {
  const alerts = [
    ['warning', 'pagos', kpis.comprobantes_pendientes, 'Comprobantes por revisar'],
    ['info', 'clases', kpis.clases_prueba_pendientes, 'Clases de prueba pendientes'],
    ['warning', 'vencimientos', kpis.vencen_48h, 'Socios por vencer en 48 hs'],
    ['danger', 'clientes', kpis.requieren_humano, 'Requieren atencion humana']
  ];

  $('#alertStrip').innerHTML = alerts.map(([tone, view, value, label]) => `
    <button class="alert-pill ${tone}" data-view-jump="${view}">
      <strong>${esc(value)}</strong>
      <span>${label}</span>
    </button>
  `).join('');
};

const clienteRow = (row) => `
  <tr>
    <td>#${esc(row.cliente_num)}</td>
    <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
    <td>${esc(row.telefono)}</td>
    <td>${status(row.bandeja_crm || row.estado_membresia || row.estado_crm)}</td>
    <td>${esc(row.plan_nombre)}</td>
    <td>${date(row.fecha_vencimiento)}</td>
    <td>${esc(row.dias_restantes)}</td>
    <td>${clientActions(row)}</td>
  </tr>
`;

const vencimientoRow = (row) => `
  <tr>
    <td>#${esc(row.cliente_num)}</td>
    <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
    <td>${esc(row.telefono)}</td>
    <td>${esc(row.plan_nombre)}</td>
    <td>${date(row.fecha_vencimiento)}</td>
    <td>${esc(row.dias_restantes)}</td>
    <td>${status(row.estado_membresia)}</td>
    <td>${clientActions(row)}</td>
  </tr>
`;

const pagoRow = (row) => `
  <tr>
    <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
    <td>${esc(row.telefono)}</td>
    <td>${status(row.pago_estado)}</td>
    <td>${money(row.monto)}</td>
    <td>${row.url_drive ? `<a href="${row.url_drive}" target="_blank" rel="noreferrer">Abrir</a>` : '-'}</td>
    <td>${date(row.pago_creado)}</td>
    <td>
      <div class="row-actions">
        <button class="small-button primary" data-pay-approve="${row.pago_id}" data-name="${esc(row.nombre)}" data-current-amount="${esc(row.monto)}">Aprobar</button>
        <button class="small-button" data-pay="${row.pago_id}" data-pay-status="rechazado">Rechazar</button>
      </div>
    </td>
  </tr>
`;

const claseRow = (row) => `
  <tr>
    <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
    <td>${esc(row.telefono)}</td>
    <td>${esc(row.actividad)}</td>
    <td>${date(row.fecha)}</td>
    <td>${esc(fmt(row.hora).slice(0, 5))}</td>
    <td>${status(row.estado)}</td>
    <td>
      <div class="row-actions">
        <button class="small-button primary" data-class="${row.clase_prueba_id}" data-class-status="agendada">Confirmar</button>
        <button class="small-button" data-class="${row.clase_prueba_id}" data-class-status="asistio">Asistio</button>
        <button class="small-button" data-class="${row.clase_prueba_id}" data-class-status="no_asistio">No asistio</button>
      </div>
    </td>
  </tr>
`;

const leadRow = (row) => `
  <tr>
    <td>#${esc(row.cliente_num)}</td>
    <td><button class="text-button strong" data-detail="${row.cliente_id}">${esc(row.nombre)}</button></td>
    <td>${esc(row.telefono)}</td>
    <td>${status(row.estado_crm)}</td>
    <td>${esc(row.actividad_interes || row.plan_interes || row.objetivo)}</td>
    <td>${esc(shortText(row.ultimo_mensaje))}</td>
    <td>${clientActions(row)}</td>
  </tr>
`;

const activityItem = (row) => `
  <div class="activity-item">
    <strong>${esc(row.tipo)} - ${esc(row.nombre || row.telefono)}</strong>
    <span>${date(row.fecha)} - ${esc(row.intencion)} - ${esc(shortText(row.detalle, 120))}</span>
  </div>
`;

const clientActions = (row) => `
  <div class="row-actions">
    <button class="small-button" data-detail="${row.cliente_id}">Ver</button>
    <button class="small-button primary" data-renew="${row.cliente_id}" data-name="${esc(row.nombre)}">Renovar</button>
    ${row.membresia_id ? `<button class="small-button" data-vencimiento="${row.membresia_id}" data-name="${esc(row.nombre)}">Vence</button>` : ''}
    <button class="small-button" data-client-state="${row.cliente_id}" data-state="requiere_humano">Humano</button>
  </div>
`;

const openClientDrawer = async (clienteId) => {
  const drawer = $('#clientDrawer');
  $('#drawerTitle').textContent = 'Cargando...';
  $('#drawerBody').innerHTML = '<div class="drawer-loading">Buscando datos del cliente...</div>';
  drawer.classList.add('open');
  drawer.setAttribute('aria-hidden', 'false');

  try {
    const data = await api(`/api/clientes/${clienteId}/detalle`);
    const c = data.cliente || {};
    $('#drawerKicker').textContent = `Cliente #${fmt(c.cliente_num)}`;
    $('#drawerTitle').textContent = fmt(c.nombre || c.telefono);
    $('#drawerBody').innerHTML = `
      <section class="drawer-summary">
        <div><span>Telefono</span><strong>${esc(c.telefono)}</strong></div>
        <div><span>Estado</span>${status(c.bandeja_crm || c.estado_membresia || c.estado_crm)}</div>
        <div><span>Plan actual</span><strong>${esc(c.plan_nombre)}</strong></div>
        <div><span>Vencimiento</span><strong>${date(c.fecha_vencimiento)} (${esc(c.dias_restantes)} dias)</strong></div>
      </section>
      ${detailSection('Membresias', data.membresias, membershipLine)}
      ${detailSection('Pagos', data.pagos, paymentLine)}
      ${detailSection('Clases de prueba', data.clases, classLine)}
      ${detailSection('Ultimos mensajes', data.mensajes, messageLine)}
    `;
  } catch (error) {
    $('#drawerTitle').textContent = 'No se pudo abrir';
    $('#drawerBody').innerHTML = `<div class="drawer-loading">${esc(error.message)}</div>`;
  }
};

const closeClientDrawer = () => {
  const drawer = $('#clientDrawer');
  drawer.classList.remove('open');
  drawer.setAttribute('aria-hidden', 'true');
};

const detailSection = (title, rows, renderer) => `
  <section class="detail-section">
    <header><h3>${title}</h3><span>${rows?.length || 0}</span></header>
    <div class="detail-list">
      ${(rows || []).length ? rows.map(renderer).join('') : '<p class="muted">Sin registros.</p>'}
    </div>
  </section>
`;

const membershipLine = (row) => `
  <article class="detail-line">
    <strong>${esc(row.plan_nombre || row.plan_id)}</strong>
    <span>${date(row.fecha_inicio)} al ${date(row.fecha_vencimiento)} - ${esc(row.estado)}</span>
  </article>
`;

const paymentLine = (row) => `
  <article class="detail-line">
    <strong>${money(row.monto)} - ${esc(row.estado)}</strong>
    <span>${dateTime(row.created_at)}${row.url_drive ? ` - <a href="${row.url_drive}" target="_blank" rel="noreferrer">comprobante</a>` : ''}</span>
  </article>
`;

const classLine = (row) => `
  <article class="detail-line">
    <strong>${esc(row.actividad)} - ${esc(row.estado)}</strong>
    <span>${date(row.fecha)} ${esc(fmt(row.hora).slice(0, 5))}</span>
  </article>
`;

const messageLine = (row) => `
  <article class="detail-line">
    <strong>${esc(row.direccion)} - ${esc(row.intencion)}</strong>
    <span>${dateTime(row.created_at)} - ${esc(shortText(row.texto, 110))}</span>
  </article>
`;

const openDialog = ({ title, body, confirmText = 'Confirmar', onConfirm }) => {
  const dialog = $('#actionDialog');
  $('#dialogTitle').textContent = title;
  $('#dialogBody').innerHTML = body;
  $('#dialogConfirm').textContent = confirmText;
  $('#dialogConfirm').onclick = async (event) => {
    event.preventDefault();
    try {
      await onConfirm(new FormData(dialog.querySelector('form')));
      dialog.close();
      await loadCurrentView();
      toast('Accion completada');
    } catch (error) {
      toast(error.message);
    }
  };
  dialog.showModal();
};

const renewDialog = (clienteId, name) => {
  openDialog({
    title: `Renovar membresia - ${name}`,
    confirmText: 'Renovar',
    body: `
      <div class="field">
        <label>Plan</label>
        <select name="planId">
          <option value="libre">Plan Libre</option>
          <option value="3xsemana">Plan 3 veces por semana</option>
          <option value="funcional">Plan Funcional</option>
          <option value="personalizado">Plan Personalizado</option>
        </select>
      </div>
      <div class="field">
        <label>Fecha de inicio</label>
        <input type="date" name="fechaInicio" value="${new Date().toISOString().slice(0, 10)}" />
      </div>
      <div class="field">
        <label>Duracion en dias</label>
        <input type="number" name="duracionDias" value="30" min="1" max="365" />
      </div>
    `,
    onConfirm: async (form) => {
      const planId = form.get('planId');
      const planNames = {
        libre: 'Plan Libre',
        '3xsemana': 'Plan 3 veces por semana',
        funcional: 'Plan Funcional',
        personalizado: 'Plan Personalizado'
      };
      await api(`/api/clientes/${clienteId}/renovar`, {
        method: 'POST',
        body: JSON.stringify({
          planId,
          planNombre: planNames[planId],
          fechaInicio: form.get('fechaInicio'),
          duracionDias: Number(form.get('duracionDias') || 30)
        })
      });
    }
  });
};

const vencimientoDialog = (membresiaId, name) => {
  openDialog({
    title: `Cambiar vencimiento - ${name}`,
    confirmText: 'Guardar',
    body: `
      <div class="field">
        <label>Nueva fecha de vencimiento</label>
        <input type="date" name="fechaVencimiento" required />
      </div>
    `,
    onConfirm: async (form) => {
      await api(`/api/membresias/${membresiaId}/vencimiento`, {
        method: 'POST',
        body: JSON.stringify({ fechaVencimiento: form.get('fechaVencimiento') })
      });
    }
  });
};

const approvePaymentDialog = (pagoId, name, currentAmount) => {
  const amountValue = Number(currentAmount || 0) > 0 ? Number(currentAmount) : '';
  openDialog({
    title: `Aprobar pago - ${name}`,
    confirmText: 'Aprobar',
    body: `
      <div class="field">
        <label>Monto confirmado</label>
        <input type="number" name="monto" value="${amountValue}" min="0" step="100" placeholder="Dejar vacio para inferir por plan" />
      </div>
      <p class="muted">Si el cliente tiene un plan detectado, el CRM completa el monto automaticamente.</p>
    `,
    onConfirm: async (form) => {
      const rawAmount = String(form.get('monto') || '').trim();
      const payload = { estado: 'confirmado' };
      if (rawAmount) payload.monto = Number(rawAmount);
      await api(`/api/pagos/${pagoId}/estado`, {
        method: 'POST',
        body: JSON.stringify(payload)
      });
    }
  });
};

document.addEventListener('click', async (event) => {
  const target = event.target;
  if (!(target instanceof HTMLElement)) return;

  const nav = target.closest('[data-view]');
  const jump = target.closest('[data-view-jump]');
  const closeDrawer = target.closest('[data-close-drawer]');
  if (nav) return setView(nav.dataset.view);
  if (jump) return setView(jump.dataset.viewJump);
  if (closeDrawer) return closeClientDrawer();

  const clientFilter = target.closest('[data-client-filter]');
  if (clientFilter) {
    state.clientFilter = clientFilter.dataset.clientFilter;
    $$('[data-client-filter]').forEach(btn => btn.classList.toggle('active', btn === clientFilter));
    return loadClientes();
  }

  const dueFilter = target.closest('[data-due-filter]');
  if (dueFilter) {
    state.dueFilter = dueFilter.dataset.dueFilter;
    $$('[data-due-filter]').forEach(btn => btn.classList.toggle('active', btn === dueFilter));
    return loadVencimientos();
  }

  const detail = target.closest('[data-detail]');
  if (detail) return openClientDrawer(detail.dataset.detail);

  const renew = target.closest('[data-renew]');
  if (renew) return renewDialog(renew.dataset.renew, renew.dataset.name);

  const vencimiento = target.closest('[data-vencimiento]');
  if (vencimiento) return vencimientoDialog(vencimiento.dataset.vencimiento, vencimiento.dataset.name);

  const clientState = target.closest('[data-client-state]');
  if (clientState) {
    await api(`/api/clientes/${clientState.dataset.clientState}/estado`, {
      method: 'POST',
      body: JSON.stringify({ estado: clientState.dataset.state })
    });
    toast('Cliente actualizado');
    return loadCurrentView();
  }

  const pay = target.closest('[data-pay]');
  if (pay) {
    await api(`/api/pagos/${pay.dataset.pay}/estado`, {
      method: 'POST',
      body: JSON.stringify({ estado: pay.dataset.payStatus })
    });
    toast('Pago actualizado');
    return loadPagos();
  }

  const payApprove = target.closest('[data-pay-approve]');
  if (payApprove) {
    return approvePaymentDialog(
      payApprove.dataset.payApprove,
      payApprove.dataset.name,
      payApprove.dataset.currentAmount
    );
  }

  const classButton = target.closest('[data-class]');
  if (classButton) {
    await api(`/api/clases-prueba/${classButton.dataset.class}/estado`, {
      method: 'POST',
      body: JSON.stringify({ estado: classButton.dataset.classStatus })
    });
    toast('Clase actualizada');
    return loadClases();
  }
});

document.addEventListener('keydown', (event) => {
  if (event.key === 'Escape') closeClientDrawer();
});

$('#refreshAll').addEventListener('click', loadCurrentView);

$('#openSearch').addEventListener('click', async () => {
  const value = $('#globalSearch').value.trim();
  if (!value) {
    await setView('clientes');
    return;
  }
  await setView('clientes');
  try {
    const rows = await api(`/api/clientes?search=${encodeURIComponent(value)}`);
    $('#clientesCount').textContent = `${rows.length} resultados`;
    $('#clientesRows').innerHTML = rowsOrEmpty(rows, 8, rows.map(clienteRow));
  } catch (error) {
    toast(error.message);
  }
});

$('#globalSearch').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') $('#openSearch').click();
});

setView('dashboard');
