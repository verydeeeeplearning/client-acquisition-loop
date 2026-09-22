import express from 'express';
import { createApp } from './app.mjs';

// Express default export for Vercel; initialization is shared within a warm instance.
// No listener, worker loop, migration or paid generation is started by this entrypoint.
const app = express();
let initialized;
app.use(async (request, response, next) => {
  try {
    initialized ??= import('../../packages/runtime/bootstrap.mjs').then(async ({ createServiceFromEnv }) => {
      const service = await createServiceFromEnv();
      if (!service.config?.mode) throw new Error('Portal service configuration mode is required');
      return createApp({ service, mode: service.config.mode, adminToken: process.env.CAL_ADMIN_TOKEN, webhookSecret: process.env.RESEND_WEBHOOK_SECRET, publicBaseUrl: process.env.CAL_PUBLIC_BASE_URL });
    }).catch(error => { initialized = undefined; throw error; });
    (await initialized)(request, response, next);
  } catch { response.status(503).json({ error: 'Portal service unavailable' }); }
});
export default app;
