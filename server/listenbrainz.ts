import { config } from './config.ts';
import { fetchJson, TtlCache } from './http.ts';

export interface TrendingReleaseGroup {
  artist_mbids?: string[];
  artist_name: string;
  release_group_mbid?: string | null;
  release_group_name: string;
  listen_count: number;
  caa_id?: number | null;
  caa_release_mbid?: string | null;
}

const cache = new TtlCache<TrendingReleaseGroup[]>(6 * 60 * 60 * 1000, 10);

// "Popular this week" is optional. If ListenBrainz can't be reached, remember that for a while
// so the Discover page doesn't wait for a timeout on every load.
const RETRY_AFTER_MS = 10 * 60 * 1000;
let lastFailure: { at: number; error: Error } | null = null;

/** Most-listened release groups across ListenBrainz this week. No API key needed. */
export async function trendingReleaseGroups(count = 40): Promise<TrendingReleaseGroup[]> {
  if (lastFailure && Date.now() - lastFailure.at < RETRY_AFTER_MS) throw lastFailure.error;
  try {
    const result = await cache.get(`rg:${count}`, async () => {
      const res = await fetchJson<{ payload: { release_groups: TrendingReleaseGroup[] } }>(
        'ListenBrainz',
        `${config.listenbrainzUrl}/1/stats/sitewide/release-groups?range=week&count=${count}`,
        { headers: { 'User-Agent': config.userAgent }, timeoutMs: 8000 },
      );
      return (res?.payload?.release_groups ?? []).filter((rg) => rg.release_group_mbid);
    });
    lastFailure = null;
    return result;
  } catch (err) {
    lastFailure = { at: Date.now(), error: err as Error };
    throw err;
  }
}
