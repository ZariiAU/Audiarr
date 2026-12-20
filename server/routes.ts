import { Router, type Request } from 'express';
import {
  authenticate,
  createUser,
  endAllSessions,
  endSession,
  getUser,
  hashPassword,
  HttpError,
  listUsers,
  requireAdmin,
  requireUser,
  startSession,
  userCount,
  validateCredentials,
  type Role,
} from './auth.ts';
import { albumDetail, artistDetail, recentlyAdded, search, trending } from './catalog.ts';
import { db } from './db.ts';
import { LidarrClient } from './lidarr.ts';
import { albumStatus, artistStatus, getLibrary, invalidateLibrary, libraryError } from './library.ts';
import { assertMbid, deleteRequest, getRequest, listRequests, requestAlbum, requestArtist } from './requests.ts';
import {
  ARTIST_MONITOR_OPTIONS,
  getLidarrSettings,
  isLidarrReady,
  NEW_ITEM_OPTIONS,
  saveLidarrSettings,
  type LidarrSettings,
} from './settings.ts';

export const api = Router();

// --- Login throttling: 10 failed attempts per IP per 15 minutes. ---
const failures = new Map<string, { count: number; resetAt: number }>();
function checkThrottle(req: Request) {
  const key = req.ip ?? 'unknown';
  const f = failures.get(key);
  if (f && f.resetAt > Date.now() && f.count >= 10) {
    throw new HttpError(429, 'Too many failed sign-in attempts. Try again in a few minutes.');
  }
}
function noteFailure(req: Request) {
  const key = req.ip ?? 'unknown';
  const f = failures.get(key);
  if (!f || f.resetAt < Date.now()) failures.set(key, { count: 1, resetAt: Date.now() + 15 * 60 * 1000 });
  else f.count++;
}

// --- Public ---

api.get('/status', (req, res) => {
  res.json({
    setupRequired: userCount() === 0,
    user: req.user ?? null,
    lidarrReady: isLidarrReady(),
  });
});

api.post('/setup', async (req, res) => {
  if (userCount() > 0) throw new HttpError(409, 'Audiarr is already set up');
  const { username, password } = validateCredentials(req.body?.username, req.body?.password);
  const user = await createUser(username, password, 'admin');
  startSession(res, user.id);
  res.json({ user });
});

api.post('/auth/login', async (req, res) => {
  checkThrottle(req);
  const user = await authenticate(String(req.body?.username ?? '').trim(), String(req.body?.password ?? ''));
  if (!user) {
    noteFailure(req);
    throw new HttpError(401, 'Wrong username or password');
  }
  failures.delete(req.ip ?? 'unknown');
  startSession(res, user.id);
  res.json({ user });
});

api.post('/auth/logout', (req, res) => {
  endSession(req, res);
  res.json({ ok: true });
});

// --- Signed-in users ---

api.use(requireUser);

api.post('/auth/password', async (req, res) => {
  const { current, password } = req.body ?? {};
  const user = req.user!;
  if (!(await authenticate(user.username, String(current ?? '')))) throw new HttpError(400, 'Current password is wrong');
  validateCredentials(user.username, password);
  db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
  endAllSessions(user.id);
  startSession(res, user.id);
  res.json({ ok: true });
});

api.get('/search', async (req, res) => {
  const q = String(req.query.q ?? '').trim();
  if (!q) throw new HttpError(400, 'Type something to search for');
  if (q.length > 200) throw new HttpError(400, 'Search is too long');
  const types = new Set(String(req.query.type ?? 'all').split(','));
  res.json(await search(q, types));
});

api.get('/artist/:mbid', async (req, res) => {
  res.json(await artistDetail(assertMbid(req.params.mbid)));
});

api.get('/album/:mbid', async (req, res) => {
  res.json(await albumDetail(assertMbid(req.params.mbid)));
});

api.get('/discover', async (_req, res) => {
  const lib = await getLibrary();
  const [popular, added] = await Promise.all([trending(), recentlyAdded(20)]);
  const recent = listRequests({ limit: 20, offset: 0 }).items.filter((r) => r.status === 'monitored');
  res.json({
    popular,
    recentlyAdded: added,
    recentRequests: recent.map((r) => ({ ...r, live: liveStatus(lib, r) })),
    libraryError: libraryError(),
  });
});

function liveStatus(lib: Awaited<ReturnType<typeof getLibrary>>, r: { type: string; mbid: string }) {
  return r.type === 'artist' ? artistStatus(lib, r.mbid) : albumStatus(lib, r.mbid);
}

api.post('/request', async (req, res) => {
  const { type, mbid } = req.body ?? {};
  if (type === 'artist') res.json(await requestArtist(req.user!, mbid));
  else if (type === 'album') res.json(await requestAlbum(req.user!, mbid));
  else throw new HttpError(400, 'type must be "artist" or "album"');
});

api.get('/requests', async (req, res) => {
  const limit = Math.min(Math.max(Number(req.query.limit) || 25, 1), 100);
  const offset = Math.max(Number(req.query.offset) || 0, 0);
  const mine = req.query.mine === '1' || req.query.mine === 'true';
  const lib = await getLibrary();
  const { total, items } = listRequests({ limit, offset, userId: mine ? req.user!.id : undefined });
  res.json({ total, items: items.map((r) => ({ ...r, live: liveStatus(lib, r) })), libraryError: libraryError() });
});

api.delete('/requests/:id', (req, res) => {
  const r = getRequest(Number(req.params.id));
  if (!r) throw new HttpError(404, 'Request not found');
  if (req.user!.role !== 'admin' && r.user_id !== req.user!.id) throw new HttpError(403, 'You can only remove your own requests');
  // Only removes Audiarr's history entry; Lidarr is left untouched.
  deleteRequest(r.id);
  res.json({ ok: true });
});

// --- Admin ---

const publicSettings = (s: LidarrSettings) => ({ ...s, apiKey: s.apiKey ? '********' : '' });

api.get('/settings/lidarr', requireAdmin, (_req, res) => {
  res.json({
    settings: publicSettings(getLidarrSettings()),
    options: { artistMonitor: ARTIST_MONITOR_OPTIONS, artistMonitorNewItems: NEW_ITEM_OPTIONS },
  });
});

/** Test a connection and return the root folders/profiles to choose from. */
api.post('/settings/lidarr/test', requireAdmin, async (req, res) => {
  const saved = getLidarrSettings();
  const url = String(req.body?.url ?? saved.url).trim().replace(/\/+$/, '');
  let apiKey = String(req.body?.apiKey ?? '');
  if (!apiKey || apiKey === '********') apiKey = saved.apiKey;
  if (!/^https?:\/\//i.test(url)) throw new HttpError(400, 'Lidarr URL must start with http:// or https://');
  if (!apiKey) throw new HttpError(400, 'Enter the Lidarr API key (Lidarr → Settings → General)');
  const client = new LidarrClient({ url, apiKey });
  const status = await client.systemStatus();
  const [rootFolders, qualityProfiles, metadataProfiles] = await Promise.all([
    client.rootFolders(),
    client.qualityProfiles(),
    client.metadataProfiles(),
  ]);
  res.json({
    version: status.version,
    rootFolders: rootFolders.map((f) => ({
      path: f.path,
      name: f.name ?? f.path,
      freeSpace: f.freeSpace ?? null,
      defaultQualityProfileId: f.defaultQualityProfileId ?? null,
      defaultMetadataProfileId: f.defaultMetadataProfileId ?? null,
    })),
    qualityProfiles: qualityProfiles.map((p) => ({ id: p.id, name: p.name })),
    metadataProfiles: metadataProfiles.map((p) => ({ id: p.id, name: p.name })),
  });
});

api.put('/settings/lidarr', requireAdmin, (req, res) => {
  const b = req.body ?? {};
  const patch: Partial<LidarrSettings> = {};
  if (typeof b.url === 'string') {
    if (b.url && !/^https?:\/\//i.test(b.url.trim())) throw new HttpError(400, 'Lidarr URL must start with http:// or https://');
    patch.url = b.url;
  }
  if (typeof b.apiKey === 'string' && b.apiKey !== '********') patch.apiKey = b.apiKey.trim();
  if (typeof b.externalUrl === 'string') patch.externalUrl = b.externalUrl;
  if (typeof b.rootFolderPath === 'string') patch.rootFolderPath = b.rootFolderPath;
  if (b.qualityProfileId !== undefined) patch.qualityProfileId = b.qualityProfileId ? Number(b.qualityProfileId) : null;
  if (b.metadataProfileId !== undefined) patch.metadataProfileId = b.metadataProfileId ? Number(b.metadataProfileId) : null;
  if (b.artistMonitor !== undefined) {
    if (!ARTIST_MONITOR_OPTIONS.includes(b.artistMonitor)) throw new HttpError(400, 'Invalid artist monitor option');
    patch.artistMonitor = b.artistMonitor;
  }
  if (b.artistMonitorNewItems !== undefined) {
    if (!NEW_ITEM_OPTIONS.includes(b.artistMonitorNewItems)) throw new HttpError(400, 'Invalid new release option');
    patch.artistMonitorNewItems = b.artistMonitorNewItems;
  }
  if (b.searchOnRequest !== undefined) patch.searchOnRequest = Boolean(b.searchOnRequest);
  const saved = saveLidarrSettings(patch);
  invalidateLibrary();
  res.json({ settings: publicSettings(saved), lidarrReady: isLidarrReady(saved) });
});

api.get('/users', requireAdmin, (_req, res) => {
  const counts = db.prepare('SELECT user_id, COUNT(*) AS n FROM requests GROUP BY user_id').all() as {
    user_id: number;
    n: number;
  }[];
  const byUser = new Map(counts.map((c) => [c.user_id, c.n]));
  res.json(listUsers().map((u) => ({ ...u, requestCount: byUser.get(u.id) ?? 0 })));
});

const asRole = (r: unknown): Role => {
  if (r !== 'admin' && r !== 'user') throw new HttpError(400, 'Role must be admin or user');
  return r;
};

api.post('/users', requireAdmin, async (req, res) => {
  const { username, password } = validateCredentials(req.body?.username, req.body?.password);
  res.json(await createUser(username, password, asRole(req.body?.role ?? 'user')));
});

api.patch('/users/:id', requireAdmin, async (req, res) => {
  const user = getUser(Number(req.params.id));
  if (!user) throw new HttpError(404, 'User not found');
  if (req.body?.role !== undefined) {
    const role = asRole(req.body.role);
    if (user.role === 'admin' && role !== 'admin' && adminCount() <= 1) throw new HttpError(400, 'There must be at least one admin');
    db.prepare('UPDATE users SET role = ? WHERE id = ?').run(role, user.id);
  }
  if (req.body?.password) {
    const { password } = validateCredentials(user.username, req.body.password);
    db.prepare('UPDATE users SET password_hash = ? WHERE id = ?').run(await hashPassword(password), user.id);
    if (user.id !== req.user!.id) endAllSessions(user.id);
  }
  res.json(getUser(user.id));
});

api.delete('/users/:id', requireAdmin, (req, res) => {
  const user = getUser(Number(req.params.id));
  if (!user) throw new HttpError(404, 'User not found');
  if (user.id === req.user!.id) throw new HttpError(400, "You can't delete yourself");
  if (user.role === 'admin' && adminCount() <= 1) throw new HttpError(400, 'There must be at least one admin');
  db.prepare('DELETE FROM users WHERE id = ?').run(user.id);
  res.json({ ok: true });
});

function adminCount() {
  return (db.prepare("SELECT COUNT(*) AS n FROM users WHERE role = 'admin'").get() as { n: number }).n;
}
