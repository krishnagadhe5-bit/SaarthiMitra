import express from 'express';
import { existsSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadSession, csrfGuard, passwordChangeGate } from './lib/session.js';
import { HttpError, inputError } from './lib/http.js';
import authRoutes from './routes/auth.js';
import dashboardRoutes from './routes/dashboard.js';
import userRoutes from './routes/users.js';
import mechanicRoutes from './routes/mechanics.js';
import garageRoutes from './routes/garages.js';
import requestRoutes from './routes/requests.js';
import metaRoutes from './routes/meta.js';
import trackingRoutes from './routes/tracking.js';
import supportRoutes from './routes/support.js';
import reviewRoutes from './routes/reviews.js';
import notificationRoutes from './routes/notifications.js';
import staffRoutes from './routes/staff.js';
import settingsRoutes from './routes/settings.js';
import accountRoutes from './routes/account.js';
import auditRoutes from './routes/audit.js';
import financeRoutes from './routes/finance.js';
import kbRoutes from './routes/kb.js';
import reportRoutes from './routes/reports.js';
import { analyticsRouter as aiRoutes, ingestRouter } from './routes/ai.js';
import mobileRoutes from './routes/mobile/index.js';
import dataRoutes from './routes/data.js';
import driverVerificationRoutes from './routes/driverVerification.js';

export function createApp() {
  const app = express();
  app.disable('x-powered-by');
  if (process.env.SM_TRUST_PROXY) app.set('trust proxy', process.env.SM_TRUST_PROXY);

  // Behind a proxy without SM_TRUST_PROXY every visitor looks like one address (the proxy's), which
  // makes audit/sign-in addresses useless and shares the per-address attempt limits between everyone.
  // A forwarded-for header on a request is proof a proxy is there, so warn once.
  let warnedProxy = false;
  if (process.env.NODE_ENV === 'production' && !process.env.SM_TRUST_PROXY) {
    console.warn('[warning] SM_TRUST_PROXY is not set. If this server runs behind a proxy (Render, Railway), set SM_TRUST_PROXY=1 or every visitor will share one IP address.');
  }
  app.use((req, _res, next) => {
    if (!warnedProxy && !process.env.SM_TRUST_PROXY && req.headers['x-forwarded-for']) {
      warnedProxy = true;
      console.warn('[warning] Requests arrive through a proxy (X-Forwarded-For present) but SM_TRUST_PROXY is not set: all visitors share one IP address. Set SM_TRUST_PROXY=1.');
    }
    next();
  });

  // CSP: scripts only from this site; inline styles are needed by React/Leaflet; map tiles come from OpenStreetMap;
  // uploaded documents may redirect to the Supabase Storage host.
  const supabaseHost = (() => { try { return process.env.SUPABASE_URL ? new URL(process.env.SUPABASE_URL).origin : ''; } catch { return ''; } })();
  const csp = [
    "default-src 'self'", "script-src 'self'", "style-src 'self' 'unsafe-inline'",
    `img-src 'self' data: blob: https://tile.openstreetmap.org https://*.tile.openstreetmap.org ${supabaseHost}`.trim(),
    "font-src 'self' data:", "connect-src 'self'", "object-src 'none'", "base-uri 'self'", "form-action 'self'", "frame-ancestors 'none'",
  ].join('; ');
  app.use((_req, res, next) => {
    res.set({
      'Content-Security-Policy': csp,
      ...(process.env.NODE_ENV === 'production' ? { 'Strict-Transport-Security': 'max-age=15552000; includeSubDomains' } : {}),
      'X-Content-Type-Options': 'nosniff',
      'X-Frame-Options': 'DENY',
      'Referrer-Policy': 'same-origin',
      'Cross-Origin-Opener-Policy': 'same-origin',
    });
    next();
  });

  const api = express.Router();
  api.use((_req, res, next) => { res.set('Cache-Control', 'no-store'); next(); });
  api.use(express.json({ limit: '1mb' }));
  // Machine-to-machine endpoints: bearer API keys only, no cookies, so no CSRF exposure.
  api.use('/integrations', ingestRouter);
  api.use(loadSession);
  api.use(csrfGuard);
  api.use(passwordChangeGate);
  api.get('/health', (_req, res) => res.json({ ok: true }));
  api.use('/auth', authRoutes);
  api.use('/', metaRoutes);
  api.use('/dashboard', dashboardRoutes);
  api.use('/users', userRoutes);
  api.use('/mechanics', mechanicRoutes);
  api.use('/garages', garageRoutes);
  api.use('/requests', requestRoutes);
  api.use('/tracking', trackingRoutes);
  api.use('/support', supportRoutes);
  api.use('/reviews', reviewRoutes);
  api.use('/notifications', notificationRoutes);
  api.use('/staff', staffRoutes);
  api.use('/settings', settingsRoutes);
  api.use('/account', accountRoutes);
  api.use('/audit', auditRoutes);
  api.use('/finance', financeRoutes);
  api.use('/kb', kbRoutes);
  api.use('/reports', reportRoutes);
  api.use('/ai', aiRoutes);
  api.use('/data', dataRoutes);
  api.use('/driver-verification', driverVerificationRoutes);
  api.use((_req, _res, next) => next(new HttpError(404, 'API route not found.', 'not_found')));
  // The driver and mechanic apps. Mounted first so /api/v1 never reaches the staff API below.
  app.use('/api/v1', mobileRoutes);
  app.use('/api', api);

  // In production the server also serves the built admin frontend.
  const dist = resolve(dirname(fileURLToPath(import.meta.url)), '../../web/dist');
  if (existsSync(dist)) {
    app.use(express.static(dist, { index: false, maxAge: '1h' }));
    app.get(/^(?!\/api\/).*/, (_req, res) => res.sendFile(resolve(dist, 'index.html')));
  }

  // eslint-disable-next-line no-unused-vars
  app.use((err, req, res, _next) => {
    if (err?.type === 'entity.parse.failed') err = new HttpError(400, 'Malformed JSON body.', 'bad_json');
    if (err?.type === 'entity.too.large') err = new HttpError(413, 'Request body too large.', 'too_large');
    err = inputError(err) ?? err;
    if (err instanceof HttpError) {
      return res.status(err.status).json({ error: { message: err.message, code: err.code } });
    }
    console.error(`[error] ${req.method} ${req.originalUrl}`, err);
    res.status(500).json({ error: { message: 'Something went wrong on the server. Please try again.', code: 'server_error' } });
  });

  return app;
}
