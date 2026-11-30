import path from 'node:path';
import { pathToFileURL } from 'node:url';
import cors from 'cors';
import express from 'express';
import helmet from 'helmet';
import { assertBackendConfiguration, config } from './config.js';
import { logger } from './logger.js';
import ambassadorsRouter from './routes/ambassadors.js';
import emailRouter from './routes/email.js';
import financeRouter from './routes/finance.js';
import notificationsRouter from './routes/notifications.js';
import { supabaseProxy } from './routes/supabaseProxy.js';
import { emailService } from './services/email.js';

const app = express();

app.disable('x-powered-by');
app.set('trust proxy', 1);
app.use(helmet());

const devOrigins = [
  'http://localhost:5173',
  'http://localhost:5199',
  'http://127.0.0.1:5173',
  'http://127.0.0.1:5199',
];

// APP_URL points at the deployed sub-path (https://host/cite), while browsers
// send a bare origin (https://host), so compare origins only.
function appOrigin() {
  try {
    return new URL(config.appUrl).origin;
  } catch {
    return '';
  }
}

const allowedOrigin = appOrigin();

app.use(
  cors({
    origin(origin, callback) {
      if (!origin) return callback(null, true);
      if (origin === allowedOrigin) return callback(null, true);
      if (!config.isProduction && devOrigins.includes(origin)) return callback(null, true);
      if (!config.isProduction && /^http:\/\/localhost:\d+$/.test(origin)) {
        return callback(null, true);
      }
      return callback(new Error('Origin is not allowed by CORS.'));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'Authorization', 'apikey', 'x-client-info', 'x-supabase-api-version', 'prefer', 'accept-profile', 'content-profile'],
  })
);

// Nginx strips /cite/api/ before proxying here, so the routers live at the root.
// The Supabase gateway is mounted before the JSON parser because it forwards the
// raw request body untouched. Finance manages its own JSON body limits so the
// 3 MB receipt upload endpoint does not widen the global 1 MB limit.
app.use('/supabase', supabaseProxy);
app.use('/finance', financeRouter);
app.use(express.json({ limit: '1mb' }));

app.get('/health', (req, res) => {
  res.json({
    ok: true,
    service: 'cite-email-backend',
    provider: emailService.provider,
    configured: emailService.configured,
    // Vercel injects the deployed commit; lets us confirm which build is live.
    commit: process.env.VERCEL_GIT_COMMIT_SHA?.slice(0, 7) || null,
    time: new Date().toISOString(),
  });
});

app.use('/email', emailRouter);
app.use('/ambassadors', ambassadorsRouter);
app.use('/notifications', notificationsRouter);

app.use((req, res) => {
  res.status(404).json({ error: 'Not found.' });
});

// eslint-disable-next-line no-unused-vars
app.use((error, req, res, next) => {
  logger.error('Unhandled backend error', {
    error: error?.message,
    path: req.originalUrl,
  });

  if (error?.message === 'Origin is not allowed by CORS.') {
    return res.status(403).json({ error: 'Origin is not allowed.' });
  }

  if (error?.status === 413 || error?.type === 'entity.too.large') {
    return res.status(413).json({ error: 'Request payload is too large.' });
  }

  if (error?.type === 'entity.parse.failed') {
    return res.status(400).json({ error: 'Invalid JSON request body.' });
  }

  return res.status(500).json({ error: 'Internal server error.' });
});

export function startServer() {
  assertBackendConfiguration();

  return app.listen(config.port, config.host, () => {
    logger.info('CITE email backend listening', {
      host: config.host,
      port: config.port,
      provider: emailService.provider,
      appUrl: config.appUrl,
      production: config.isProduction,
    });

    if (emailService.provider === 'mock') {
      logger.info('Mock email mode is active; captured messages are written locally', {
        outbox: path.relative(process.cwd(), config.mockOutboxDir),
      });
    }
  });
}

const isMainModule =
  process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;

if (isMainModule) {
  startServer();
}

export default app;
