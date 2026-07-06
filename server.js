import 'dotenv/config';
import express from 'express';
import cors from 'cors';
import pg from 'pg';
import path from 'path';
import { fileURLToPath } from 'url';

const { Pool } = pg;
const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const app = express();
const port = Number(process.env.PORT || 3000);
const defaultPlanPrices = {
  libre: 25000,
  '3xsemana': 20000,
  '3_veces_por_semana': 20000,
  funcional: 22000,
  personalizado: 45000
};

const normalizePlanKey = (value = '') => String(value)
  .toLowerCase()
  .normalize('NFD')
  .replace(/[\u0300-\u036f]/g, '')
  .replace(/[^a-z0-9]+/g, '_')
  .replace(/^_+|_+$/g, '');

const planPrices = (() => {
  try {
    return { ...defaultPlanPrices, ...JSON.parse(process.env.PLAN_PRICES_JSON || '{}') };
  } catch (_error) {
    return defaultPlanPrices;
  }
})();

const inferPlanPrice = (...values) => {
  for (const value of values) {
    const key = normalizePlanKey(value);
    if (planPrices[key]) return Number(planPrices[key]);
    if (key.includes('personal')) return Number(planPrices.personalizado || 0);
    if (key.includes('funcional')) return Number(planPrices.funcional || 0);
    if (key.includes('3') || key.includes('tres')) return Number(planPrices['3xsemana'] || 0);
    if (key.includes('libre')) return Number(planPrices.libre || 0);
  }
  return 0;
};

app.use(cors());
app.use(express.json({ limit: '1mb' }));

const databaseUrl = process.env.DATABASE_URL;
const pool = databaseUrl
  ? new Pool({
      connectionString: databaseUrl,
      ssl: databaseUrl.includes('sslmode=require')
        ? { rejectUnauthorized: false }
        : undefined
    })
  : null;

const asyncRoute = (handler) => async (req, res, next) => {
  try {
    await handler(req, res, next);
  } catch (error) {
    next(error);
  }
};

const optionalBasicAuth = (req, res, next) => {
  const user = process.env.ADMIN_USER;
  const pass = process.env.ADMIN_PASSWORD;
  if (!user || !pass) return next();

  const header = req.headers.authorization || '';
  const [type, encoded] = header.split(' ');
  if (type === 'Basic' && encoded) {
    const [givenUser, givenPass] = Buffer.from(encoded, 'base64').toString().split(':');
    if (givenUser === user && givenPass === pass) return next();
  }

  res.setHeader('WWW-Authenticate', 'Basic realm="CRM Gimnasio"');
  res.status(401).send('Autenticacion requerida');
};

app.use(optionalBasicAuth);

const q = async (text, params = []) => {
  if (!pool) {
    const error = new Error('Falta configurar DATABASE_URL');
    error.statusCode = 503;
    throw error;
  }
  const result = await pool.query(text, params);
  return result.rows;
};

const notifyAutomation = async (event, payload = {}) => {
  const url = process.env.CRM_NOTIFY_WEBHOOK_URL;
  if (!url) return { sent: false, reason: 'CRM_NOTIFY_WEBHOOK_URL no configurado' };

  try {
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        ...(process.env.CRM_NOTIFY_SECRET ? { 'X-CRM-Secret': process.env.CRM_NOTIFY_SECRET } : {})
      },
      body: JSON.stringify({
        event,
        source: 'wolf-gym-crm',
        createdAt: new Date().toISOString(),
        payload
      })
    });
    return { sent: res.ok, status: res.status };
  } catch (error) {
    console.error('Error enviando notificacion CRM:', error.message);
    return { sent: false, error: error.message };
  }
};

const getClientSnapshot = async (clienteId) => {
  const [row] = await q('select * from v_crm_clientes where cliente_id = $1::uuid limit 1', [clienteId]);
  return row || null;
};

app.get('/api/health', asyncRoute(async (_req, res) => {
  const [row] = await q('select now() as now');
  res.json({ ok: true, now: row.now });
}));

app.get('/api/kpis', asyncRoute(async (_req, res) => {
  const [row] = await q('select * from v_crm_kpis');
  res.json(row || {});
}));

app.get('/api/clientes', asyncRoute(async (req, res) => {
  const search = String(req.query.search || '').trim();
  const bandeja = String(req.query.bandeja || '').trim();
  const estado = String(req.query.estado || '').trim();

  if (search) {
    const rows = await q('select * from buscar_cliente_crm($1)', [search]);
    res.json(rows);
    return;
  }

  const params = [];
  const where = [];
  if (bandeja) {
    params.push(bandeja);
    where.push(`bandeja_crm = $${params.length}`);
  }
  if (estado) {
    params.push(estado);
    where.push(`coalesce(estado_membresia, estado_crm) = $${params.length}`);
  }

  const rows = await q(`
    select *
    from v_crm_clientes
    ${where.length ? `where ${where.join(' and ')}` : ''}
    order by
      case bandeja_crm
        when 'requiere_humano' then 1
        when 'pago_pendiente' then 2
        when 'vence_hoy' then 3
        when 'vence_48h' then 4
        when 'vencido' then 5
        else 9
      end,
      updated_at desc nulls last
    limit 250
  `, params);
  res.json(rows);
}));

app.get('/api/clientes/:id/detalle', asyncRoute(async (req, res) => {
  const clienteId = req.params.id;
  const [cliente] = await q('select * from v_crm_clientes where cliente_id = $1::uuid limit 1', [clienteId]);
  if (!cliente) return res.status(404).json({ error: 'Cliente no encontrado' });

  const [membresias, pagos, clases, mensajes, comprobantes] = await Promise.all([
    q(`
      select *
      from membresias
      where cliente_id = $1::uuid
      order by created_at desc
      limit 10
    `, [clienteId]),
    q(`
      select *
      from pagos
      where cliente_id = $1::uuid
      order by created_at desc
      limit 10
    `, [clienteId]),
    q(`
      select *
      from clases_prueba
      where cliente_id = $1::uuid
      order by created_at desc
      limit 10
    `, [clienteId]),
    q(`
      select direccion, tipo, texto, intencion, confianza, created_at
      from mensajes
      where cliente_id = $1::uuid
      order by created_at desc
      limit 12
    `, [clienteId]),
    q(`
      select *
      from comprobantes
      where cliente_id = $1::uuid
      order by created_at desc
      limit 10
    `, [clienteId])
  ]);

  res.json({ cliente, membresias, pagos, clases, mensajes, comprobantes });
}));

app.get('/api/vencimientos/:tipo', asyncRoute(async (req, res) => {
  const tipo = req.params.tipo;
  const view = {
    hoy: 'v_crm_vencen_hoy',
    '48h': 'v_crm_vencen_48h',
    vencidos: 'v_crm_vencidos'
  }[tipo];
  if (!view) return res.status(400).json({ error: 'Tipo invalido' });
  res.json(await q(`select * from ${view} limit 250`));
}));

app.get('/api/pagos/pendientes', asyncRoute(async (_req, res) => {
  res.json(await q('select * from v_crm_comprobantes_pendientes limit 250'));
}));

app.get('/api/clases-prueba', asyncRoute(async (_req, res) => {
  res.json(await q('select * from v_crm_clases_prueba_pendientes limit 250'));
}));

app.get('/api/leads', asyncRoute(async (_req, res) => {
  res.json(await q('select * from v_crm_leads limit 250'));
}));

app.get('/api/actividad', asyncRoute(async (_req, res) => {
  res.json(await q('select * from v_crm_actividad_reciente limit 100'));
}));

app.post('/api/clientes/:id/renovar', asyncRoute(async (req, res) => {
  const { planId = 'libre', planNombre = 'Plan Libre', fechaInicio, duracionDias = 30 } = req.body || {};
  const [row] = await q(
    'select activar_membresia($1::uuid, $2::text, $3::text, coalesce($4::date, current_date), $5::int) as membresia_id',
    [req.params.id, planId, planNombre, fechaInicio || null, Number(duracionDias)]
  );
  const cliente = await getClientSnapshot(req.params.id);
  const notification = await notifyAutomation('membresia_renovada', { cliente, membresiaId: row?.membresia_id });
  res.json({ ...row, notification });
}));

app.post('/api/clientes/:id/estado', asyncRoute(async (req, res) => {
  const { estado } = req.body || {};
  if (!estado) return res.status(400).json({ error: 'Falta estado' });
  const [row] = await q(
    'update clientes set estado = $2, updated_at = now() where id = $1::uuid returning *',
    [req.params.id, estado]
  );
  const notification = await notifyAutomation('cliente_estado_actualizado', { cliente: row, estado });
  res.json({ ...row, notification });
}));

app.post('/api/membresias/:id/vencimiento', asyncRoute(async (req, res) => {
  const { fechaVencimiento } = req.body || {};
  if (!fechaVencimiento) return res.status(400).json({ error: 'Falta fechaVencimiento' });
  const [row] = await q(
    'update membresias set fecha_vencimiento = $2::date, updated_at = now() where id = $1::uuid returning *',
    [req.params.id, fechaVencimiento]
  );
  const cliente = row?.cliente_id ? await getClientSnapshot(row.cliente_id) : null;
  const notification = await notifyAutomation('vencimiento_actualizado', { cliente, membresia: row });
  res.json({ ...row, notification });
}));

app.post('/api/clases-prueba/:id/estado', asyncRoute(async (req, res) => {
  const { estado } = req.body || {};
  if (!estado) return res.status(400).json({ error: 'Falta estado' });
  const [row] = await q(
    'update clases_prueba set estado = $2, updated_at = now() where id = $1::uuid returning *',
    [req.params.id, estado]
  );
  const cliente = row?.cliente_id ? await getClientSnapshot(row.cliente_id) : null;
  const notification = await notifyAutomation('clase_prueba_actualizada', { cliente, clase: row });
  res.json({ ...row, notification });
}));

app.post('/api/pagos/:id/estado', asyncRoute(async (req, res) => {
  const { estado, monto } = req.body || {};
  if (!estado) return res.status(400).json({ error: 'Falta estado' });
  let montoFinal = Number(monto || 0) || null;

  if (estado === 'confirmado' && !montoFinal) {
    const [context] = await q(`
      select
        p.monto as pago_monto,
        c.plan_interes,
        m.plan_id,
        m.plan_nombre
      from pagos p
      join clientes c on c.id = p.cliente_id
      left join lateral (
        select m1.*
        from membresias m1
        where m1.cliente_id = p.cliente_id
        order by
          case when m1.estado = 'activa' then 0 else 1 end,
          m1.created_at desc
        limit 1
      ) m on true
      where p.id = $1::uuid
      limit 1
    `, [req.params.id]);

    montoFinal = Number(context?.pago_monto || 0) || inferPlanPrice(
      context?.plan_id,
      context?.plan_nombre,
      context?.plan_interes
    ) || null;
  }

  const [row] = await q(
    `update pagos
     set estado = $2,
         monto = case
           when $2 = 'confirmado' and monto is null then $3
           else coalesce($3, monto)
         end,
         fecha_confirmacion = case when $2 = 'confirmado' then now() else fecha_confirmacion end,
         updated_at = now()
     where id = $1::uuid
     returning *`,
    [req.params.id, estado, montoFinal]
  );
  const cliente = row?.cliente_id ? await getClientSnapshot(row.cliente_id) : null;
  const notification = await notifyAutomation(
    estado === 'confirmado' ? 'pago_confirmado' : estado === 'rechazado' ? 'pago_rechazado' : 'pago_actualizado',
    { cliente, pago: row }
  );
  res.json({ ...row, notification });
}));

app.use(express.static(path.join(__dirname, 'public')));

app.get('*', (_req, res) => {
  res.sendFile(path.join(__dirname, 'public', 'index.html'));
});

app.use((error, _req, res, _next) => {
  console.error(error);
  res.status(error.statusCode || 500).json({
    error: 'Error interno',
    detail: process.env.NODE_ENV === 'production' ? undefined : error.message
  });
});

app.listen(port, () => {
  console.log(`CRM Gimnasio escuchando en http://localhost:${port}`);
});
