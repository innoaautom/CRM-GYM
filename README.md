# Wolf Gym CRM

CRM web propio para el flujo de gimnasio conectado a Neon.

## Funcionalidades

- Dashboard con KPIs.
- Banda de prioridades para pagos, clases, vencimientos y atencion humana.
- Clientes con buscador por nombre, telefono o numero.
- Ficha lateral completa de cada cliente.
- Vencimientos de hoy, 48 hs y vencidos.
- Comprobantes pendientes.
- Clases de prueba.
- Leads.
- Actividad reciente.
- Acciones rapidas: renovar, cambiar vencimiento, marcar humano, aprobar/rechazar pago, confirmar clases.

## Requisitos

Antes de correr la app, en Neon debe estar ejecutado:

```text
CRM_Gimnasio_01_Neon_Vistas.sql
```

## Variables de entorno

Crear `.env` local o variables en Coolify:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require&channel_binding=require
PORT=3000
APP_NAME=Wolf Gym CRM
ADMIN_USER=admin
ADMIN_PASSWORD=cambiar_esta_clave
PLAN_PRICES_JSON={"libre":25000,"3xsemana":20000,"funcional":22000,"personalizado":45000}
CRM_NOTIFY_WEBHOOK_URL=https://TU-N8N/webhook/crm-gimnasio-notificaciones
CRM_NOTIFY_SECRET=cambiar_este_secreto
```

`ADMIN_PASSWORD` es opcional solo para pruebas locales. En Coolify debe estar configurado siempre; si queda vacio, la app no pide login.

`PLAN_PRICES_JSON` permite que el CRM complete el monto de un pago cuando el comprobante llega sin monto pero el cliente ya tenia un plan elegido o una membresia asociada.

`CRM_NOTIFY_WEBHOOK_URL` conecta los botones del CRM con n8n para enviar WhatsApp. Si queda vacio, el CRM actualiza Neon pero no envia avisos.

## Local

```bash
npm install
npm start
```

Abrir:

```text
http://localhost:3000
```

## Coolify

1. Rotar la password de Neon si fue compartida en chats o capturas.
2. Subir esta carpeta a un repositorio GitHub.
3. Crear proyecto en Coolify.
4. Elegir build con Dockerfile.
5. Configurar variables de entorno:

```env
DATABASE_URL=postgresql://USER:PASSWORD@HOST/neondb?sslmode=require&channel_binding=require
PORT=3000
ADMIN_USER=admin
ADMIN_PASSWORD=tu_clave
PLAN_PRICES_JSON={"libre":25000,"3xsemana":20000,"funcional":22000,"personalizado":45000}
CRM_NOTIFY_WEBHOOK_URL=https://TU-N8N/webhook/crm-gimnasio-notificaciones
CRM_NOTIFY_SECRET=cambiar_este_secreto
```

6. Deploy.
7. Abrir `/api/health` para confirmar conexion.
8. Abrir `/dashboard` o la URL principal del dominio.

## Configuracion recomendada en Coolify

- Build Pack: Dockerfile.
- Base Directory: `/` si subis solo esta carpeta como repositorio.
- Dockerfile Location: `/Dockerfile`.
- Port: `3000`.
- Healthcheck Path: `/api/health`.
- Dominio: el subdominio que quieras usar para el CRM.

## Notificaciones WhatsApp desde botones

El archivo `../WF-60_CRM_Notificaciones_WAHA.json` es el workflow de n8n para los avisos desde el CRM.

Eventos que dispara el CRM:

- `pago_confirmado`
- `pago_rechazado`
- `clase_prueba_actualizada`
- `membresia_renovada`
- `vencimiento_actualizado`
- `cliente_estado_actualizado`

Pasos:

1. Importar `WF-60_CRM_Notificaciones_WAHA.json` en n8n.
2. En el nodo `Preparar Mensaje`, reemplazar:
   - `https://TU-WAHA-URL`
   - `TU-WAHA-API-KEY`
   - `GIMNACIO`, si tu sesion WAHA se llama distinto.
   - `CAMBIAR_SECRETO`, usando el mismo valor que `CRM_NOTIFY_SECRET`.
3. Activar el workflow.
4. Copiar la URL productiva del webhook.
5. Pegar esa URL en `CRM_NOTIFY_WEBHOOK_URL` dentro de Coolify.
6. Probar aprobando o rechazando un pago desde el CRM.

## Checklist antes de publicar

- Neon tiene ejecutado `CRM_Gimnasio_01_Neon_Vistas.sql`.
- `DATABASE_URL` usa la password vigente.
- `ADMIN_USER` y `ADMIN_PASSWORD` estan configurados.
- El dominio abre la pantalla principal.
- `/api/health` responde `ok: true`.
- Clientes, pagos y clases cargan datos reales.

## Healthcheck

```text
/api/health
```

Si responde `{ "ok": true }`, la app conecto con Neon.
