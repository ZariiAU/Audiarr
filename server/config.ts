import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');

export const config = {
  port: Number(process.env.PORT ?? 5055),
  host: process.env.HOST ?? '0.0.0.0',
  dataDir: path.resolve(process.env.DATA_DIR ?? path.join(root, 'data')),
  webDir: path.join(root, 'dist', 'web'),
  /** Optional: pre-fill the Lidarr connection on first run. */
  lidarrUrl: process.env.LIDARR_URL ?? '',
  lidarrApiKey: process.env.LIDARR_API_KEY ?? '',
  /** Point these at a mirror if you run one. */
  musicbrainzUrl: (process.env.MUSICBRAINZ_URL ?? 'https://musicbrainz.org').replace(/\/+$/, ''),
  listenbrainzUrl: (process.env.LISTENBRAINZ_URL ?? 'https://api.listenbrainz.org').replace(/\/+$/, ''),
  /** MusicBrainz asks API clients to identify themselves. */
  userAgent: process.env.MUSICBRAINZ_USER_AGENT ?? 'Audiarr/0.1.0 (self-hosted)',
  /** Set to "true" when Audiarr runs behind an HTTPS reverse proxy so session cookies are marked Secure. */
  secureCookies: process.env.SECURE_COOKIES === 'true',
  /** How long each IPv4/IPv6 address gets to connect before the next is tried (Node's default is 250 ms). */
  connectAttemptTimeoutMs: Number(process.env.CONNECT_ATTEMPT_TIMEOUT_MS ?? 2500),
  trustProxy: process.env.TRUST_PROXY ?? 'loopback, linklocal, uniquelocal',
};
