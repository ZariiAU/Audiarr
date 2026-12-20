import { config } from './config.ts';
import { db } from './db.ts';

export const ARTIST_MONITOR_OPTIONS = ['all', 'future', 'missing', 'existing', 'latest', 'first', 'none'] as const;
export const NEW_ITEM_OPTIONS = ['all', 'new', 'none'] as const;

export type ArtistMonitor = (typeof ARTIST_MONITOR_OPTIONS)[number];
export type NewItemMonitor = (typeof NEW_ITEM_OPTIONS)[number];

export interface LidarrSettings {
  /** Base URL Audiarr uses to talk to Lidarr, e.g. http://lidarr:8686 */
  url: string;
  apiKey: string;
  /** Optional URL used for "Open in Lidarr" links, if different from `url`. */
  externalUrl: string;
  rootFolderPath: string;
  qualityProfileId: number | null;
  metadataProfileId: number | null;
  /** Which existing albums to monitor when a whole artist is requested. */
  artistMonitor: ArtistMonitor;
  /** Which future releases to monitor when a whole artist is requested. */
  artistMonitorNewItems: NewItemMonitor;
  /**
   * Ask Lidarr to search its own indexers after a request. Off by default:
   * slskd + Soularr pick up monitored albums from Lidarr's Wanted list.
   */
  searchOnRequest: boolean;
}

const LIDARR_DEFAULTS: LidarrSettings = {
  url: '',
  apiKey: '',
  externalUrl: '',
  rootFolderPath: '',
  qualityProfileId: null,
  metadataProfileId: null,
  artistMonitor: 'all',
  artistMonitorNewItems: 'all',
  searchOnRequest: false,
};

function read<T>(key: string): Partial<T> | undefined {
  const row = db.prepare('SELECT value FROM settings WHERE key = ?').get(key) as { value: string } | undefined;
  return row ? (JSON.parse(row.value) as Partial<T>) : undefined;
}

function write(key: string, value: unknown) {
  db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value').run(
    key,
    JSON.stringify(value),
  );
}

export function getLidarrSettings(): LidarrSettings {
  const stored = read<LidarrSettings>('lidarr') ?? {};
  const merged = { ...LIDARR_DEFAULTS, ...stored };
  if (!merged.url && config.lidarrUrl) merged.url = config.lidarrUrl;
  if (!merged.apiKey && config.lidarrApiKey) merged.apiKey = config.lidarrApiKey;
  merged.url = merged.url.replace(/\/+$/, '');
  return merged;
}

export function saveLidarrSettings(patch: Partial<LidarrSettings>): LidarrSettings {
  const next = { ...getLidarrSettings(), ...patch };
  next.url = next.url.trim().replace(/\/+$/, '');
  next.externalUrl = next.externalUrl.trim().replace(/\/+$/, '');
  write('lidarr', next);
  return next;
}

/** True once Audiarr has everything it needs to add artists/albums to Lidarr. */
export function isLidarrReady(s: LidarrSettings = getLidarrSettings()): boolean {
  return Boolean(s.url && s.apiKey && s.rootFolderPath && s.qualityProfileId && s.metadataProfileId);
}
