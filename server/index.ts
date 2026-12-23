import fs from 'node:fs';
import net from 'node:net';
import path from 'node:path';
import express, { type NextFunction, type Request, type Response } from 'express';
import { HttpError, loadSession, pruneSessions } from './auth.ts';
import { config } from './config.ts';
import { api } from './routes.ts';

// Node gives each address only 250 ms to connect before trying the next one. From far away
// (e.g. Australia to MusicBrainz in Germany) IPv4 needs longer than that, and with no IPv6 in
// Docker every connection then fails with ETIMEDOUT. Allow a realistic round trip instead.
net.setDefaultAutoSelectFamilyAttemptTimeout(config.connectAttemptTimeoutMs);

const app = express();
app.disable('x-powered-by');
app.set('trust proxy', config.trustProxy);

app.use((_req, res, next) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  next();
});

app.use('/api', express.json({ limit: '100kb' }), loadSession, api);
app.use('/api', (_req, _res, next) => next(new HttpError(404, 'Not found')));

// Serve the built web app with client-side routing fallback.
if (fs.existsSync(config.webDir)) {
  app.use(express.static(config.webDir, { index: false, maxAge: '1y', immutable: true }));
  app.get(/.*/, (_req, res) => {
    res.setHeader('Cache-Control', 'no-cache');
    res.sendFile(path.join(config.webDir, 'index.html'));
  });
} else {
  app.get('/', (_req, res) => res.type('text').send('Web UI not built. Run "npm run build" (or "npm run dev" for development).'));
}

app.use((err: Error & { status?: number; type?: string }, _req: Request, res: Response, _next: NextFunction) => {
  const status = err instanceof HttpError ? err.status : err.type === 'entity.parse.failed' ? 400 : (err.status ?? 500);
  if (status >= 500 && !(err instanceof HttpError)) console.error(err);
  res.status(status).json({ error: status >= 500 && !(err instanceof HttpError) ? 'Something went wrong' : err.message });
});

pruneSessions();
setInterval(pruneSessions, 6 * 60 * 60 * 1000).unref();

app.listen(config.port, config.host, () => {
  console.log(`Audiarr listening on http://${config.host}:${config.port} (data in ${config.dataDir})`);
});
