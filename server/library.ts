import { LidarrClient, type LidarrAlbum, type LidarrArtist } from './lidarr.ts';
import { getLidarrSettings } from './settings.ts';

/**
 * none        – not in Lidarr (or in Lidarr but filtered out of the artist's albums)
 * unmonitored – in Lidarr but not monitored, so nothing will fetch it
 * monitored   – monitored and wanted; Soularr/slskd will pick it up
 * partial     – some tracks downloaded
 * available   – all tracks downloaded
 */
export type Availability = 'none' | 'unmonitored' | 'monitored' | 'partial' | 'available';

export interface ItemStatus {
  availability: Availability;
  /** Whether clicking Request would change anything. */
  requestable: boolean;
  lidarrId?: number;
  trackFileCount?: number;
  trackCount?: number;
  lidarrUrl?: string;
}

interface Snapshot {
  artists: Map<string, LidarrArtist>;
  artistsById: Map<number, LidarrArtist>;
  albums: Map<string, LidarrAlbum>;
  fetchedAt: number;
}

const EMPTY: Snapshot = { artists: new Map(), artistsById: new Map(), albums: new Map(), fetchedAt: 0 };
const TTL_MS = 60_000;

let current: Snapshot = EMPTY;
let inflight: Promise<Snapshot> | null = null;
let lastError: string | null = null;

export function invalidateLibrary() {
  current = { ...current, fetchedAt: 0 };
}

export function libraryError() {
  return lastError;
}

export async function getLibrary(): Promise<Snapshot> {
  const settings = getLidarrSettings();
  if (!settings.url || !settings.apiKey) return EMPTY;
  if (Date.now() - current.fetchedAt < TTL_MS) return current;
  if (!inflight) {
    const client = new LidarrClient(settings);
    inflight = Promise.all([client.artists(), client.albums()])
      .then(([artists, albums]) => {
        lastError = null;
        current = {
          artists: new Map(artists.map((a) => [a.foreignArtistId, a])),
          artistsById: new Map(artists.filter((a) => a.id).map((a) => [a.id!, a])),
          albums: new Map(albums.map((a) => [a.foreignAlbumId, a])),
          fetchedAt: Date.now(),
        };
        return current;
      })
      .catch((err: Error) => {
        // Keep serving the last good snapshot (or an empty one) so search still works.
        lastError = err.message;
        current = { ...current, fetchedAt: Date.now() - TTL_MS + 10_000 };
        return current;
      })
      .finally(() => {
        inflight = null;
      });
  }
  return inflight;
}

function lidarrBase() {
  const s = getLidarrSettings();
  return (s.externalUrl || s.url).replace(/\/+$/, '');
}

function availabilityFromStats(stats: LidarrAlbum['statistics'], monitored: boolean): Availability {
  const have = stats?.trackFileCount ?? 0;
  const want = stats?.trackCount ?? 0;
  if (want > 0 && have >= want) return 'available';
  if (have > 0) return 'partial';
  return monitored ? 'monitored' : 'unmonitored';
}

export function albumStatus(lib: Snapshot, albumMbid: string): ItemStatus {
  const album = lib.albums.get(albumMbid);
  if (!album) return { availability: 'none', requestable: true };
  const artist = album.artistId ? lib.artistsById.get(album.artistId) : undefined;
  // Lidarr only treats an album as wanted when both the album and its artist are monitored.
  const monitored = Boolean(album.monitored && (artist?.monitored ?? true));
  const availability = availabilityFromStats(album.statistics, monitored);
  return {
    availability,
    requestable: !monitored && availability !== 'available',
    lidarrId: album.id,
    trackFileCount: album.statistics?.trackFileCount ?? 0,
    trackCount: album.statistics?.trackCount ?? 0,
    lidarrUrl: `${lidarrBase()}/album/${albumMbid}`,
  };
}

export function artistStatus(lib: Snapshot, artistMbid: string): ItemStatus {
  const artist = lib.artists.get(artistMbid);
  if (!artist) return { availability: 'none', requestable: true };
  const monitored = Boolean(artist.monitored);
  const availability = availabilityFromStats(artist.statistics, monitored);
  return {
    availability,
    // An artist that was only added for a single album (new releases not monitored) can still be requested in full.
    requestable: !monitored || artist.monitorNewItems === 'none',
    lidarrId: artist.id,
    trackFileCount: artist.statistics?.trackFileCount ?? 0,
    trackCount: artist.statistics?.trackCount ?? 0,
    lidarrUrl: `${lidarrBase()}/artist/${artistMbid}`,
  };
}
