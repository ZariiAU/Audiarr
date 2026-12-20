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

/** Most-listened release groups across ListenBrainz this week. No API key needed. */
export function trendingReleaseGroups(count = 40): Promise<TrendingReleaseGroup[]> {
  return cache.get(`rg:${count}`, async () => {
    const res = await fetchJson<{ payload: { release_groups: TrendingReleaseGroup[] } }>(
      'ListenBrainz',
      `${config.listenbrainzUrl}/1/stats/sitewide/release-groups?range=week&count=${count}`,
      { headers: { 'User-Agent': config.userAgent } },
    );
    return (res?.payload?.release_groups ?? []).filter((rg) => rg.release_group_mbid);
  });
}
