import { HttpError, type User } from './auth.ts';
import { db } from './db.ts';
import { LidarrClient, pickImage, type LidarrAlbum, type LidarrArtist } from './lidarr.ts';
import { albumStatus, artistStatus, getLibrary, invalidateLibrary, type ItemStatus } from './library.ts';
import { getLidarrSettings, isLidarrReady, type ArtistMonitor, type LidarrSettings } from './settings.ts';

const MBID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export function assertMbid(mbid: unknown): string {
  if (typeof mbid !== 'string' || !MBID.test(mbid)) throw new HttpError(400, 'Invalid MusicBrainz ID');
  return mbid.toLowerCase();
}

export interface RequestRow {
  id: number;
  user_id: number | null;
  username: string | null;
  type: 'artist' | 'album';
  mbid: string;
  artist_mbid: string | null;
  title: string;
  artist_name: string | null;
  image_url: string | null;
  status: 'monitored' | 'failed';
  error: string | null;
  created_at: string;
}

interface RequestRecord {
  type: 'artist' | 'album';
  mbid: string;
  artistMbid: string | null;
  title: string;
  artistName: string | null;
  imageUrl: string | null;
}

function record(user: User, r: RequestRecord, error?: string): RequestRow {
  const { lastInsertRowid } = db
    .prepare(
      `INSERT INTO requests (user_id, type, mbid, artist_mbid, title, artist_name, image_url, status, error)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(user.id, r.type, r.mbid, r.artistMbid, r.title, r.artistName, r.imageUrl, error ? 'failed' : 'monitored', error ?? null);
  return getRequest(Number(lastInsertRowid))!;
}

export function getRequest(id: number): RequestRow | undefined {
  return db
    .prepare(
      `SELECT r.*, u.username FROM requests r LEFT JOIN users u ON u.id = r.user_id WHERE r.id = ?`,
    )
    .get(id) as RequestRow | undefined;
}

export function listRequests(opts: { limit: number; offset: number; userId?: number }): { total: number; items: RequestRow[] } {
  const where = opts.userId ? 'WHERE r.user_id = ?' : '';
  const args = opts.userId ? [opts.userId] : [];
  const { n } = db.prepare(`SELECT COUNT(*) AS n FROM requests r ${where}`).get(...args) as { n: number };
  const items = db
    .prepare(
      `SELECT r.*, u.username FROM requests r LEFT JOIN users u ON u.id = r.user_id ${where}
       ORDER BY r.created_at DESC, r.id DESC LIMIT ? OFFSET ?`,
    )
    .all(...args, opts.limit, opts.offset) as unknown as RequestRow[];
  return { total: n, items };
}

export function deleteRequest(id: number) {
  db.prepare('DELETE FROM requests WHERE id = ?').run(id);
}

function readySettings(): LidarrSettings {
  const settings = getLidarrSettings();
  if (!isLidarrReady(settings)) {
    throw new HttpError(409, 'Lidarr is not set up yet. An admin needs to finish Settings → Lidarr.');
  }
  return settings;
}

async function findArtist(client: LidarrClient, mbid: string): Promise<LidarrArtist | undefined> {
  const found = await client.artistByMbid(mbid);
  return found[0];
}

/** Which of an existing artist's albums to monitor, mirroring Lidarr's own "Monitor" options. */
export function albumsToMonitor(albums: LidarrAlbum[], option: ArtistMonitor, now = new Date()): LidarrAlbum[] {
  const released = (a: LidarrAlbum) => !a.releaseDate || new Date(a.releaseDate) <= now;
  const byDate = [...albums].filter((a) => a.releaseDate).sort((a, b) => a.releaseDate!.localeCompare(b.releaseDate!));
  switch (option) {
    case 'all':
      return albums;
    case 'missing':
      return albums.filter((a) => released(a) && !(a.statistics?.trackFileCount ?? 0));
    case 'existing':
      return albums.filter((a) => (a.statistics?.trackFileCount ?? 0) > 0);
    case 'latest':
      return byDate.slice(-1);
    case 'first':
      return byDate.slice(0, 1);
    case 'future':
    case 'none':
      return [];
  }
}

async function ensureArtistMonitored(client: LidarrClient, artist: LidarrArtist, patch: Partial<LidarrArtist> = {}) {
  const needsUpdate = !artist.monitored || Object.entries(patch).some(([k, v]) => artist[k] !== v);
  if (!needsUpdate) return artist;
  return client.updateArtist({ ...artist, ...patch, monitored: true });
}

export async function requestArtist(user: User, rawMbid: string): Promise<{ request: RequestRow; status: ItemStatus }> {
  const mbid = assertMbid(rawMbid);
  const settings = readySettings();
  const client = new LidarrClient(settings);
  let info: RequestRecord = { type: 'artist', mbid, artistMbid: mbid, title: 'Unknown artist', artistName: null, imageUrl: null };

  try {
    const existing = await findArtist(client, mbid);
    if (existing) {
      info = {
        ...info,
        title: existing.artistName,
        imageUrl: pickImage(existing.images, ['poster', 'fanart', 'banner'], existing.remotePoster),
      };
      const updated = await ensureArtistMonitored(client, existing, { monitorNewItems: settings.artistMonitorNewItems });
      const albums = await client.albumsByArtist(updated.id!);
      const toMonitor = albumsToMonitor(albums, settings.artistMonitor).filter((a) => !a.monitored && a.id);
      if (toMonitor.length) await client.setAlbumsMonitored(toMonitor.map((a) => a.id!), true);
      if (settings.searchOnRequest) await client.command('MissingAlbumSearch', { artistId: updated.id });
    } else {
      const [lookup] = await client.lookupArtists(`lidarr:${mbid}`);
      if (!lookup) throw new HttpError(404, 'Lidarr could not find this artist in its metadata.');
      info = {
        ...info,
        title: lookup.artistName,
        imageUrl: pickImage(lookup.images, ['poster', 'fanart', 'banner'], lookup.remotePoster),
      };
      await client.addArtist({
        ...lookup,
        monitored: true,
        monitorNewItems: settings.artistMonitorNewItems,
        qualityProfileId: settings.qualityProfileId,
        metadataProfileId: settings.metadataProfileId,
        rootFolderPath: settings.rootFolderPath,
        addOptions: { monitor: settings.artistMonitor, searchForMissingAlbums: settings.searchOnRequest },
      });
    }
  } catch (err) {
    record(user, info, (err as Error).message);
    throw err;
  }

  const request = record(user, info);
  invalidateLibrary();
  const lib = await getLibrary();
  return { request, status: artistStatus(lib, mbid) };
}

export async function requestAlbum(user: User, rawMbid: string): Promise<{ request: RequestRow; status: ItemStatus }> {
  const mbid = assertMbid(rawMbid);
  const settings = readySettings();
  const client = new LidarrClient(settings);
  let info: RequestRecord = { type: 'album', mbid, artistMbid: null, title: 'Unknown album', artistName: null, imageUrl: null };

  try {
    const [existing] = await client.albumByForeignId(mbid);
    if (existing?.id) {
      const artist = await client.artist(existing.artistId!);
      info = {
        ...info,
        title: existing.title,
        artistMbid: artist.foreignArtistId,
        artistName: artist.artistName,
        imageUrl: pickImage(existing.images, ['cover', 'disc'], existing.remoteCover),
      };
      if (!existing.monitored) await client.setAlbumsMonitored([existing.id], true);
      // Lidarr only lists an album as Wanted if its artist is monitored too.
      await ensureArtistMonitored(client, artist);
      if (settings.searchOnRequest) await client.command('AlbumSearch', { albumIds: [existing.id] });
    } else {
      const [lookup] = await client.lookupAlbums(`lidarr:${mbid}`);
      if (!lookup) throw new HttpError(404, 'Lidarr could not find this album in its metadata.');
      const artistMbid = lookup.artist?.foreignArtistId ?? null;
      info = {
        ...info,
        title: lookup.title,
        artistMbid,
        artistName: lookup.artist?.artistName ?? null,
        imageUrl: pickImage(lookup.images, ['cover', 'disc'], lookup.remoteCover),
      };
      const existingArtist = artistMbid ? await findArtist(client, artistMbid) : undefined;
      let artist: LidarrArtist;
      if (existingArtist) {
        // The artist is in Lidarr but this release was filtered out (e.g. by the metadata profile).
        artist = await ensureArtistMonitored(client, existingArtist);
      } else {
        if (!lookup.artist) throw new HttpError(502, 'Lidarr returned this album without an artist.');
        // Add the artist without monitoring the rest of their catalogue: only this album.
        artist = {
          ...lookup.artist,
          monitored: true,
          monitorNewItems: 'none',
          qualityProfileId: settings.qualityProfileId,
          metadataProfileId: settings.metadataProfileId,
          rootFolderPath: settings.rootFolderPath,
          addOptions: { monitor: 'none', albumsToMonitor: [mbid], searchForMissingAlbums: false },
        };
      }
      await client.addAlbum({
        ...lookup,
        artist,
        monitored: true,
        addOptions: { searchForNewAlbum: settings.searchOnRequest },
      });
    }
  } catch (err) {
    record(user, info, (err as Error).message);
    throw err;
  }

  const request = record(user, info);
  invalidateLibrary();
  const lib = await getLibrary();
  return { request, status: albumStatus(lib, mbid) };
}
