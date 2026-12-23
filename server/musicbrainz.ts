import { config } from './config.ts';
import { fetchJson, TtlCache, UpstreamError } from './http.ts';

const MB = `${config.musicbrainzUrl}/ws/2`;

export interface ArtistCredit {
  name: string;
  joinphrase?: string;
  artist: { id: string; name: string };
}

export interface MbReleaseGroup {
  id: string;
  title: string;
  'primary-type'?: string | null;
  'secondary-types'?: string[];
  'first-release-date'?: string;
  disambiguation?: string;
  'artist-credit'?: ArtistCredit[];
  releases?: MbRelease[];
}

export interface MbRelease {
  id: string;
  title: string;
  status?: string;
  date?: string;
  country?: string;
  'release-group'?: MbReleaseGroup;
  media?: MbMedium[];
}

export interface MbMedium {
  position: number;
  format?: string;
  'track-count'?: number;
  tracks?: { id: string; position: number; number: string; title: string; length?: number | null }[];
}

export interface MbRecording {
  id: string;
  title: string;
  score?: number;
  length?: number | null;
  disambiguation?: string;
  'first-release-date'?: string;
  'artist-credit'?: ArtistCredit[];
  releases?: MbRelease[];
}

// musicbrainz.org allows ~1 request per second per client. Queue requests to stay under it (not needed for mirrors).
const minGapMs = config.musicbrainzUrl === 'https://musicbrainz.org' ? 1100 : 0;
let queue: Promise<unknown> = Promise.resolve();
let last = 0;
function throttled<T>(fn: () => Promise<T>): Promise<T> {
  const run = queue.then(async () => {
    const wait = last + minGapMs - Date.now();
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    last = Date.now();
    return fn();
  });
  queue = run.catch(() => undefined);
  return run;
}

const cache = new TtlCache<unknown>(60 * 60 * 1000, 1000);

/** Waits before retrying a "server is busy" (503) answer. Exported so tests can shorten it. */
export const retryDelaysMs = [2000, 4000];

/**
 * MusicBrainz answers 503 both when a client goes over its rate limit and when its servers are
 * simply overloaded. Either way the right move is to wait and try again rather than fail.
 */
async function withRetries<T>(fn: () => Promise<T>): Promise<T> {
  for (let attempt = 0; ; attempt++) {
    try {
      return await throttled(fn);
    } catch (err) {
      const e = err as UpstreamError;
      if (e.upstreamStatus !== 503 || attempt >= retryDelaysMs.length) throw err;
      const wait = Math.min(Math.max(retryDelaysMs[attempt], (e.retryAfter ?? 0) * 1000), 10_000);
      await new Promise((r) => setTimeout(r, wait));
    }
  }
}

function mb<T>(path: string): Promise<T> {
  const url = `${MB}${path}${path.includes('?') ? '&' : '?'}fmt=json`;
  return cache.get(url, () =>
    withRetries(() =>
      fetchJson<T>('MusicBrainz', url, { headers: { 'User-Agent': config.userAgent, Accept: 'application/json' } }),
    ),
  ) as Promise<T>;
}

export function creditName(credits?: ArtistCredit[]): string {
  return (credits ?? []).map((c) => c.name + (c.joinphrase ?? '')).join('');
}

/** Escape Lucene special characters for MusicBrainz search queries. */
function lucene(s: string): string {
  return s.replace(/([+\-&|!(){}[\]^"~*?:\\/])/g, '\\$1');
}

export async function searchRecordings(term: string, limit = 25): Promise<MbRecording[]> {
  const q = lucene(term.trim());
  // Match the title strongly, but also let "artist title" style queries hit.
  const query = `recording:(${q})^3 OR (${q})`;
  const res = await mb<{ recordings: MbRecording[] }>(
    `/recording?query=${encodeURIComponent(query)}&limit=${limit}`,
  );
  return res.recordings ?? [];
}

export async function artistReleaseGroups(artistMbid: string): Promise<MbReleaseGroup[]> {
  const all: MbReleaseGroup[] = [];
  let offset = 0;
  // Browse in pages of 100; cap at 500 so huge discographies stay responsive.
  while (offset < 500) {
    const page = await mb<{ 'release-groups': MbReleaseGroup[]; 'release-group-count': number }>(
      `/release-group?artist=${artistMbid}&limit=100&offset=${offset}`,
    );
    all.push(...(page['release-groups'] ?? []));
    offset += 100;
    if (offset >= (page['release-group-count'] ?? 0)) break;
  }
  return all;
}

export function releaseGroup(mbid: string): Promise<MbReleaseGroup> {
  return mb<MbReleaseGroup>(`/release-group/${mbid}?inc=releases+artist-credits`);
}

export function release(mbid: string): Promise<MbRelease> {
  return mb<MbRelease>(`/release/${mbid}?inc=recordings`);
}

/** Pick the release whose tracklist best represents the album: official, earliest, preferring digital/CD. */
export function pickRepresentativeRelease(releases: MbRelease[] = []): MbRelease | undefined {
  const official = releases.filter((r) => (r.status ?? 'Official') === 'Official');
  const pool = official.length ? official : releases;
  return [...pool].sort((a, b) => (a.date || '9999').localeCompare(b.date || '9999'))[0];
}

/**
 * A recording usually appears on several releases (album, singles, compilations).
 * Choose the release group that is most likely "the album this song is from".
 */
export function bestReleaseGroupForRecording(rec: MbRecording): MbReleaseGroup | undefined {
  const typeRank = (rg: MbReleaseGroup) => {
    const primary = rg['primary-type'] ?? '';
    const secondary = rg['secondary-types'] ?? [];
    let rank = primary === 'Album' ? 0 : primary === 'EP' ? 1 : primary === 'Single' ? 2 : 3;
    if (secondary.length) rank += 4; // compilations, live, soundtracks, remixes...
    return rank;
  };
  const candidates = (rec.releases ?? [])
    .filter((r) => r['release-group'])
    .map((r) => ({ rg: r['release-group']!, official: (r.status ?? 'Official') === 'Official', date: r.date || '9999' }));
  candidates.sort(
    (a, b) =>
      Number(b.official) - Number(a.official) || typeRank(a.rg) - typeRank(b.rg) || a.date.localeCompare(b.date),
  );
  return candidates[0]?.rg;
}

export function coverArtUrl(releaseGroupMbid: string, size: 250 | 500 = 250): string {
  return `https://coverartarchive.org/release-group/${releaseGroupMbid}/front-${size}`;
}
