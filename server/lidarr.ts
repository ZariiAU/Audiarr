import { fetchJson } from './http.ts';
import type { LidarrSettings } from './settings.ts';

export interface MediaCover {
  coverType: string;
  url?: string;
  remoteUrl?: string;
}

export interface LidarrStats {
  albumCount?: number;
  trackFileCount: number;
  trackCount: number;
  totalTrackCount: number;
  sizeOnDisk: number;
}

export interface LidarrArtist {
  id?: number;
  artistName: string;
  foreignArtistId: string;
  overview?: string;
  disambiguation?: string;
  artistType?: string;
  status?: string;
  genres?: string[];
  images?: MediaCover[];
  remotePoster?: string;
  monitored?: boolean;
  monitorNewItems?: string;
  links?: { url: string; name: string }[];
  statistics?: LidarrStats;
  [key: string]: unknown;
}

export interface LidarrAlbum {
  id?: number;
  title: string;
  foreignAlbumId: string;
  artistId?: number;
  disambiguation?: string;
  overview?: string;
  albumType?: string;
  secondaryTypes?: string[];
  releaseDate?: string;
  genres?: string[];
  images?: MediaCover[];
  remoteCover?: string;
  monitored?: boolean;
  artist?: LidarrArtist;
  statistics?: LidarrStats;
  [key: string]: unknown;
}

export interface RootFolder {
  id: number;
  path: string;
  name?: string;
  accessible?: boolean;
  freeSpace?: number;
  defaultQualityProfileId?: number;
  defaultMetadataProfileId?: number;
}

export interface Profile {
  id: number;
  name: string;
}

export class LidarrClient {
  private url: string;
  private apiKey: string;

  constructor(settings: Pick<LidarrSettings, 'url' | 'apiKey'>) {
    this.url = settings.url.replace(/\/+$/, '');
    this.apiKey = settings.apiKey;
  }

  private request<T>(method: string, path: string, body?: unknown, timeoutMs?: number): Promise<T> {
    return fetchJson<T>('Lidarr', `${this.url}/api/v1${path}`, {
      method,
      timeoutMs,
      headers: {
        'X-Api-Key': this.apiKey,
        Accept: 'application/json',
        ...(body !== undefined ? { 'Content-Type': 'application/json' } : {}),
      },
      body: body !== undefined ? JSON.stringify(body) : undefined,
    });
  }

  systemStatus() {
    return this.request<{ version: string; appName?: string }>('GET', '/system/status');
  }
  rootFolders() {
    return this.request<RootFolder[]>('GET', '/rootfolder');
  }
  qualityProfiles() {
    return this.request<Profile[]>('GET', '/qualityprofile');
  }
  metadataProfiles() {
    return this.request<Profile[]>('GET', '/metadataprofile');
  }

  lookupArtists(term: string) {
    return this.request<LidarrArtist[]>('GET', `/artist/lookup?term=${encodeURIComponent(term)}`, undefined, 30000);
  }
  lookupAlbums(term: string) {
    return this.request<LidarrAlbum[]>('GET', `/album/lookup?term=${encodeURIComponent(term)}`, undefined, 30000);
  }

  artists() {
    return this.request<LidarrArtist[]>('GET', '/artist', undefined, 60000);
  }
  artistByMbid(mbid: string) {
    return this.request<LidarrArtist[]>('GET', `/artist?mbId=${encodeURIComponent(mbid)}`);
  }
  artist(id: number) {
    return this.request<LidarrArtist>('GET', `/artist/${id}`);
  }
  albums() {
    return this.request<LidarrAlbum[]>('GET', '/album', undefined, 60000);
  }
  albumsByArtist(artistId: number) {
    return this.request<LidarrAlbum[]>('GET', `/album?artistId=${artistId}`);
  }
  albumByForeignId(mbid: string) {
    return this.request<LidarrAlbum[]>('GET', `/album?foreignAlbumId=${encodeURIComponent(mbid)}`);
  }

  addArtist(artist: LidarrArtist) {
    return this.request<LidarrArtist>('POST', '/artist', artist, 60000);
  }
  updateArtist(artist: LidarrArtist) {
    return this.request<LidarrArtist>('PUT', `/artist/${artist.id}`, artist);
  }
  addAlbum(album: LidarrAlbum) {
    return this.request<LidarrAlbum>('POST', '/album', album, 60000);
  }
  setAlbumsMonitored(albumIds: number[], monitored: boolean) {
    return this.request<unknown>('PUT', '/album/monitor', { albumIds, monitored });
  }
  command(name: string, body: Record<string, unknown>) {
    return this.request<unknown>('POST', '/command', { name, ...body });
  }
}

/** Prefer the original remote image URL: Lidarr's local /MediaCover URLs need the API key. */
export function pickImage(images: MediaCover[] | undefined, types: string[], fallback?: string): string | null {
  for (const type of types) {
    const img = images?.find((i) => i.coverType?.toLowerCase() === type);
    if (img?.remoteUrl) return img.remoteUrl;
  }
  return fallback || null;
}
