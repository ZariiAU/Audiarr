/** Turns Lidarr / MusicBrainz / ListenBrainz data into the shapes the web UI renders. */
import { pickImage, LidarrClient, type LidarrAlbum, type LidarrArtist } from './lidarr.ts';
import { albumStatus, artistStatus, getLibrary, type ItemStatus } from './library.ts';
import {
  artistReleaseGroups,
  bestReleaseGroupForRecording,
  coverArtUrl,
  creditName,
  pickRepresentativeRelease,
  release,
  releaseGroup,
  searchRecordings,
  type MbReleaseGroup,
} from './musicbrainz.ts';
import { trendingReleaseGroups } from './listenbrainz.ts';
import { getLidarrSettings } from './settings.ts';
import { HttpError } from './auth.ts';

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

type Library = Awaited<ReturnType<typeof getLibrary>>;

function lidarr(): LidarrClient {
  const s = getLidarrSettings();
  if (!s.url || !s.apiKey) throw new HttpError(409, 'Lidarr is not connected yet. An admin needs to set it up in Settings.');
  return new LidarrClient(s);
}

async function section<T>(load: () => Promise<T[]>): Promise<Section<T>> {
  try {
    return { items: await load(), error: null };
  } catch (err) {
    return { items: [], error: (err as Error).message };
  }
}

const trimText = (s: string | undefined | null, max = 600) =>
  s ? (s.length > max ? s.slice(0, max).replace(/\s+\S*$/, '') + '…' : s) : null;

export function artistItem(lib: Library, a: LidarrArtist): ArtistItem {
  return {
    kind: 'artist',
    mbid: a.foreignArtistId,
    name: a.artistName,
    disambiguation: a.disambiguation || null,
    artistType: a.artistType || null,
    overview: trimText(a.overview),
    genres: a.genres ?? [],
    image: pickImage(a.images, ['poster', 'fanart', 'banner'], a.remotePoster),
    fanart: pickImage(a.images, ['fanart', 'banner']),
    status: artistStatus(lib, a.foreignArtistId),
  };
}

export function albumItem(lib: Library, a: LidarrAlbum): AlbumItem {
  const artist = a.artist ?? (a.artistId ? lib.artistsById.get(a.artistId) : undefined);
  return {
    kind: 'album',
    mbid: a.foreignAlbumId,
    title: a.title,
    artistName: artist?.artistName ?? null,
    artistMbid: artist?.foreignArtistId ?? null,
    albumType: a.albumType || null,
    secondaryTypes: a.secondaryTypes ?? [],
    releaseDate: a.releaseDate ?? null,
    image: pickImage(a.images, ['cover', 'disc'], a.remoteCover) ?? coverArtUrl(a.foreignAlbumId),
    status: albumStatus(lib, a.foreignAlbumId),
  };
}

function releaseGroupItem(lib: Library, rg: MbReleaseGroup, artist?: { name: string | null; mbid: string | null }): AlbumItem {
  const credit = rg['artist-credit'];
  return {
    kind: 'album',
    mbid: rg.id,
    title: rg.title,
    artistName: artist?.name ?? (credit ? creditName(credit) : null),
    artistMbid: artist?.mbid ?? credit?.[0]?.artist.id ?? null,
    albumType: rg['primary-type'] ?? 'Other',
    secondaryTypes: rg['secondary-types'] ?? [],
    releaseDate: rg['first-release-date'] || null,
    image: coverArtUrl(rg.id),
    status: albumStatus(lib, rg.id),
  };
}

export async function search(term: string, types: Set<string>) {
  const lib = await getLibrary();
  const want = (t: string) => types.has('all') || types.has(t);
  const [artists, albums, songs] = await Promise.all([
    want('artists')
      ? section(async () => (await lidarr().lookupArtists(term)).slice(0, 30).map((a) => artistItem(lib, a)))
      : null,
    want('albums')
      ? section(async () => (await lidarr().lookupAlbums(term)).slice(0, 40).map((a) => albumItem(lib, a)))
      : null,
    want('songs') ? section(() => searchSongs(lib, term)) : null,
  ]);
  return { artists, albums, songs };
}

async function searchSongs(lib: Library, term: string): Promise<SongItem[]> {
  const recordings = await searchRecordings(term, 40);
  const seen = new Set<string>();
  const out: SongItem[] = [];
  for (const rec of recordings) {
    const rg = bestReleaseGroupForRecording(rec);
    const artistName = creditName(rec['artist-credit']);
    const key = `${rec.title.toLowerCase()}|${artistName.toLowerCase()}|${rg?.id ?? ''}`;
    if (seen.has(key)) continue;
    seen.add(key);
    const artistMbid = rec['artist-credit']?.[0]?.artist.id ?? null;
    out.push({
      kind: 'song',
      mbid: rec.id,
      title: rec.title,
      artistName,
      artistMbid,
      length: rec.length ?? null,
      album: rg
        ? releaseGroupItem(lib, { ...rg, 'first-release-date': rg['first-release-date'] ?? rec['first-release-date'] }, {
            name: artistName,
            mbid: artistMbid,
          })
        : null,
    });
    if (out.length >= 25) break;
  }
  return out;
}

export async function artistDetail(mbid: string) {
  const lib = await getLibrary();
  const client = lidarr();
  const [lookup] = await client.lookupArtists(`lidarr:${mbid}`);
  if (!lookup) throw new HttpError(404, 'Artist not found');
  const artist = artistItem(lib, lookup);
  const fullOverview = lookup.overview ?? null;

  const releases = await section<AlbumItem>(async () => {
    try {
      const groups = await artistReleaseGroups(mbid);
      return groups.map((rg) => releaseGroupItem(lib, rg, { name: artist.name, mbid }));
    } catch (err) {
      // MusicBrainz unreachable: fall back to what Lidarr already knows about this artist.
      const inLib = lib.artists.get(mbid);
      if (!inLib?.id) throw err;
      return (await client.albumsByArtist(inLib.id)).map((a) => albumItem(lib, { ...a, artist: inLib }));
    }
  });
  releases.items.sort((a, b) => (b.releaseDate ?? '').localeCompare(a.releaseDate ?? ''));

  return {
    artist: { ...artist, overview: fullOverview, links: lookup.links ?? [] },
    releases,
  };
}

export async function albumDetail(mbid: string) {
  const lib = await getLibrary();
  const [lookup] = await lidarr().lookupAlbums(`lidarr:${mbid}`);
  if (!lookup) throw new HttpError(404, 'Album not found');
  const album = albumItem(lib, lookup);

  const tracks = await section(async () => {
    const rg = await releaseGroup(mbid);
    const rel = pickRepresentativeRelease(rg.releases);
    if (!rel) return [];
    const full = await release(rel.id);
    return (full.media ?? []).flatMap((m) =>
      (m.tracks ?? []).map((t) => ({
        disc: m.position,
        number: t.number,
        title: t.title,
        length: t.length ?? null,
      })),
    );
  });

  return {
    album: { ...album, overview: lookup.overview ?? null, genres: lookup.genres ?? [] },
    artistStatus: album.artistMbid ? artistStatus(lib, album.artistMbid) : null,
    tracks,
  };
}

export async function trending(): Promise<Section<AlbumItem>> {
  const lib = await getLibrary();
  return section(async () =>
    (await trendingReleaseGroups(40)).map((t) => ({
      kind: 'album' as const,
      mbid: t.release_group_mbid!,
      title: t.release_group_name,
      artistName: t.artist_name,
      artistMbid: t.artist_mbids?.[0] ?? null,
      albumType: null,
      secondaryTypes: [],
      releaseDate: null,
      image:
        t.caa_release_mbid && t.caa_id
          ? `https://coverartarchive.org/release/${t.caa_release_mbid}/${t.caa_id}-250.jpg`
          : coverArtUrl(t.release_group_mbid!),
      status: albumStatus(lib, t.release_group_mbid!),
    })),
  );
}

export async function recentlyAdded(limit = 20): Promise<AlbumItem[]> {
  const lib = await getLibrary();
  return [...lib.albums.values()]
    .filter((a) => (a.statistics?.trackFileCount ?? 0) > 0)
    .sort((a, b) => String(b.added ?? '').localeCompare(String(a.added ?? '')))
    .slice(0, limit)
    .map((a) => albumItem(lib, a));
}
