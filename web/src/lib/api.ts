export type Availability = 'none' | 'unmonitored' | 'monitored' | 'partial' | 'available';

export interface ItemStatus {
  availability: Availability;
  requestable: boolean;
  lidarrId?: number;
  trackFileCount?: number;
  trackCount?: number;
  lidarrUrl?: string;
}

export interface User {
  id: number;
  username: string;
  role: 'admin' | 'user';
  created_at: string;
}

export interface ArtistItem {
  kind: 'artist';
  mbid: string;
  name: string;
  disambiguation: string | null;
  artistType: string | null;
  overview: string | null;
  genres: string[];
  image: string | null;
  fanart: string | null;
  status: ItemStatus;
}

export interface AlbumItem {
  kind: 'album';
  mbid: string;
  title: string;
  artistName: string | null;
  artistMbid: string | null;
  albumType: string | null;
  secondaryTypes: string[];
  releaseDate: string | null;
  image: string | null;
  status: ItemStatus;
}

export interface SongItem {
  kind: 'song';
  mbid: string;
  title: string;
  artistName: string;
  artistMbid: string | null;
  length: number | null;
  album: AlbumItem | null;
}

export interface Section<T> {
  items: T[];
  error: string | null;
}

export interface SearchResponse {
  artists: Section<ArtistItem> | null;
  albums: Section<AlbumItem> | null;
  songs: Section<SongItem> | null;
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
  live: ItemStatus;
}

export interface LidarrSettings {
  url: string;
  apiKey: string;
  externalUrl: string;
  rootFolderPath: string;
  qualityProfileId: number | null;
  metadataProfileId: number | null;
  artistMonitor: string;
  artistMonitorNewItems: string;
  searchOnRequest: boolean;
}

export interface LidarrTestResult {
  version: string;
  rootFolders: {
    path: string;
    name: string;
    freeSpace: number | null;
    defaultQualityProfileId: number | null;
    defaultMetadataProfileId: number | null;
  }[];
  qualityProfiles: { id: number; name: string }[];
  metadataProfiles: { id: number; name: string }[];
}

export class ApiError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

let onUnauthorized: (() => void) | null = null;
export function setUnauthorizedHandler(fn: () => void) {
  onUnauthorized = fn;
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  const res = await fetch(`/api${path}`, {
    method: init.method ?? (init.body !== undefined ? 'POST' : 'GET'),
    headers: init.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
    credentials: 'same-origin',
    signal: init.signal,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    if (res.status === 401 && !path.startsWith('/auth/')) onUnauthorized?.();
    throw new ApiError(res.status, data?.error ?? `Request failed (${res.status})`);
  }
  return data as T;
}
