/**
 * A small fake of the Lidarr v1 API plus the MusicBrainz / ListenBrainz endpoints Audiarr uses.
 * It mimics the parts of Lidarr's behaviour that matter for requests (add artist, add album,
 * monitoring options) so the request logic can be tested without a real Lidarr.
 */
import http from 'node:http';
import type { AddressInfo } from 'node:net';

export const API_KEY = 'test-api-key';

interface CatalogAlbum {
  mbid: string;
  title: string;
  type: 'Album' | 'EP' | 'Single';
  secondary?: string[];
  date: string;
  tracks: string[];
}
interface CatalogArtist {
  mbid: string;
  name: string;
  type: string;
  genres: string[];
  overview: string;
  albums: CatalogAlbum[];
}

const id = (n: number, prefix = 'a') => `${prefix.padEnd(8, '0').slice(0, 8)}-0000-4000-8000-${String(n).padStart(12, '0')}`;

export const CATALOG: CatalogArtist[] = [
  {
    mbid: id(1, 'aaaa'),
    name: 'The Velvet Static',
    type: 'Group',
    genres: ['indie rock', 'shoegaze', 'dream pop'],
    overview:
      'The Velvet Static are a four-piece from a rainy harbour town, known for walls of guitar noise wrapped around unexpectedly gentle melodies.\n\nTheir debut was recorded in a disused cinema over a single winter.',
    albums: [
      { mbid: id(11, 'bbbb'), title: 'Harbour Lights', type: 'Album', date: '2016-03-11', tracks: ['Low Tide', 'Neon Gulls', 'Harbour Lights', 'Paper Boats', 'Fog Machine'] },
      { mbid: id(12, 'bbbb'), title: 'Night Ferry', type: 'Album', date: '2019-09-20', tracks: ['Departure', 'Night Ferry', 'Static Bloom', 'Lantern', 'Return'] },
      { mbid: id(13, 'bbbb'), title: 'Signal / Noise', type: 'EP', date: '2021-05-07', tracks: ['Signal', 'Noise', 'Signal (Reprise)'] },
      { mbid: id(14, 'bbbb'), title: 'Neon Gulls', type: 'Single', date: '2016-01-15', tracks: ['Neon Gulls', 'Neon Gulls (Edit)'] },
      { mbid: id(15, 'bbbb'), title: 'Live at the Pier', type: 'Album', secondary: ['Live'], date: '2022-11-02', tracks: ['Low Tide (Live)', 'Night Ferry (Live)'] },
    ],
  },
  {
    mbid: id(2, 'aaaa'),
    name: 'Mira Okafor',
    type: 'Person',
    genres: ['soul', 'r&b'],
    overview: 'Singer-songwriter blending classic soul with modern production.',
    albums: [
      { mbid: id(21, 'bbbb'), title: 'Golden Hour Radio', type: 'Album', date: '2020-06-05', tracks: ['Intro', 'Golden Hour', 'Slow Burn', 'Velvet Static', 'Outro'] },
      { mbid: id(22, 'bbbb'), title: 'Second Wind', type: 'Album', date: '2023-02-17', tracks: ['Second Wind', 'Paper Boats', 'Home'] },
    ],
  },
];

const COLORS = ['#7c3aed', '#db2777', '#0891b2', '#16a34a', '#ea580c', '#4f46e5', '#be123c', '#0d9488'];

function svg(seed: string, label: string, round = false) {
  let h = 0;
  for (const c of seed) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const a = COLORS[h % COLORS.length];
  const b = COLORS[(h >> 3) % COLORS.length];
  const shape = round
    ? `<circle cx="150" cy="120" r="46" fill="rgba(255,255,255,.25)"/><rect x="80" y="180" width="140" height="90" rx="60" fill="rgba(255,255,255,.2)"/>`
    : `<circle cx="150" cy="150" r="${60 + (h % 50)}" fill="none" stroke="rgba(255,255,255,.35)" stroke-width="${6 + (h % 10)}"/><circle cx="150" cy="150" r="10" fill="rgba(255,255,255,.6)"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 300 300"><defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${a}"/><stop offset="1" stop-color="${b}"/></linearGradient></defs><rect width="300" height="300" fill="url(#g)"/>${shape}<text x="16" y="284" font-family="sans-serif" font-size="18" font-weight="700" fill="rgba(255,255,255,.85)">${label.replace(/[<&]/g, '')}</text></svg>`;
}

export interface MockState {
  base: string;
  /** Answer this many MusicBrainz requests with 503 "busy" before serving normally. */
  mbBusy: number;
  mbCalls: number;
  calls: { method: string; path: string; body?: any }[];
  artists: any[];
  albums: any[];
  close: () => Promise<void>;
}

export async function startMock(): Promise<MockState> {
  const state: MockState = { base: '', mbBusy: 0, mbCalls: 0, calls: [], artists: [], albums: [], close: async () => {} };
  let nextArtistId = 1;
  let nextAlbumId = 1;

  const img = (kind: string, mbid: string, label: string) => `${state.base}/img/${kind}/${mbid}.svg?l=${encodeURIComponent(label)}`;
  const findCatArtist = (mbid: string) => CATALOG.find((a) => a.mbid === mbid);
  const findCatAlbum = (mbid: string) => {
    for (const ar of CATALOG) for (const al of ar.albums) if (al.mbid === mbid) return { artist: ar, album: al };
    return undefined;
  };

  const artistResource = (a: CatalogArtist) => ({
    id: 0,
    artistName: a.name,
    foreignArtistId: a.mbid,
    artistType: a.type,
    genres: a.genres,
    overview: a.overview,
    status: 'continuing',
    images: [
      { coverType: 'poster', url: '/MediaCover/x.jpg', remoteUrl: img('artist', a.mbid, a.name) },
      { coverType: 'fanart', remoteUrl: img('fanart', a.mbid, '') },
    ],
    links: [],
  });
  const albumResource = (ar: CatalogArtist, al: CatalogAlbum) => ({
    id: 0,
    title: al.title,
    foreignAlbumId: al.mbid,
    albumType: al.type,
    secondaryTypes: al.secondary ?? [],
    releaseDate: `${al.date}T00:00:00Z`,
    genres: ar.genres.slice(0, 2),
    overview: `${al.title} is a ${al.type.toLowerCase()} by ${ar.name}.`,
    images: [{ coverType: 'cover', remoteUrl: img('album', al.mbid, al.title) }],
    artist: artistResource(ar),
  });

  function addAlbumsForArtist(artist: any, monitorFor: (al: CatalogAlbum) => boolean) {
    const cat = findCatArtist(artist.foreignArtistId)!;
    for (const al of cat.albums) {
      if (state.albums.some((x) => x.foreignAlbumId === al.mbid)) continue;
      state.albums.push({
        ...albumResource(cat, al),
        id: nextAlbumId++,
        artistId: artist.id,
        monitored: monitorFor(al),
        artist: undefined,
        statistics: { trackFileCount: 0, trackCount: al.tracks.length, totalTrackCount: al.tracks.length, sizeOnDisk: 0 },
      });
    }
  }

  function addArtist(body: any) {
    if (state.artists.some((a) => a.foreignArtistId === body.foreignArtistId)) throw [400, [{ errorMessage: 'This artist has already been added' }]];
    for (const k of ['qualityProfileId', 'metadataProfileId', 'rootFolderPath']) if (!body[k]) throw [400, [{ errorMessage: `${k} is required` }]];
    const artist = { ...body, id: nextArtistId++, statistics: { trackFileCount: 0, trackCount: 0, totalTrackCount: 0, sizeOnDisk: 0 } };
    delete artist.addOptions;
    state.artists.push(artist);
    const opts = body.addOptions ?? {};
    const list: string[] = opts.albumsToMonitor ?? [];
    addAlbumsForArtist(artist, (al) => (list.length ? list.includes(al.mbid) : opts.monitor === 'all' || (opts.monitor === 'missing' && true)));
    return artist;
  }

  const server = http.createServer(async (req, res) => {
    const url = new URL(req.url!, 'http://x');
    const chunks: Buffer[] = [];
    for await (const c of req) chunks.push(c as Buffer);
    const raw = Buffer.concat(chunks).toString();
    const body = raw ? JSON.parse(raw) : undefined;
    const send = (status: number, data: unknown) => {
      res.writeHead(status, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(data));
    };
    const p = url.pathname;

    if (p.startsWith('/img/')) {
      const [, , kind, file] = p.split('/');
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' });
      return res.end(svg(file + kind, url.searchParams.get('l') ?? '', kind === 'artist'));
    }

    // ---- MusicBrainz ----
    if (p.startsWith('/ws/2/')) {
      state.mbCalls++;
      if (state.mbBusy > 0) {
        state.mbBusy--;
        return send(503, { error: 'The MusicBrainz web server is currently busy. Please try again later.' });
      }
      if (p === '/ws/2/recording') {
        const q = (url.searchParams.get('query') ?? '').toLowerCase();
        const recordings: unknown[] = [];
        for (const ar of CATALOG)
          for (const al of ar.albums)
            al.tracks.forEach((t, i) => {
              const words = q.replace(/[^a-z0-9 ]/g, ' ').split(/\s+/).filter((w) => w && !['recording', 'or'].includes(w) && w.length > 2);
              if (words.some((w) => t.toLowerCase().includes(w) || ar.name.toLowerCase().includes(w)))
                recordings.push({
                  id: id(1000 + recordings.length, 'cccc'),
                  title: t,
                  length: 180000 + i * 17000,
                  'artist-credit': [{ name: ar.name, joinphrase: '', artist: { id: ar.mbid, name: ar.name } }],
                  releases: [{ id: id(5000 + i, 'dddd'), title: al.title, status: 'Official', date: al.date, 'release-group': { id: al.mbid, title: al.title, 'primary-type': al.type, 'secondary-types': al.secondary ?? [] } }],
                });
            });
        return send(200, { recordings });
      }
      if (p === '/ws/2/release-group') {
        const ar = findCatArtist(url.searchParams.get('artist') ?? '');
        const groups = (ar?.albums ?? []).map((al) => ({ id: al.mbid, title: al.title, 'primary-type': al.type, 'secondary-types': al.secondary ?? [], 'first-release-date': al.date }));
        return send(200, { 'release-group-count': groups.length, 'release-groups': groups });
      }
      const rg = p.match(/^\/ws\/2\/release-group\/(.+)$/);
      if (rg) {
        const f = findCatAlbum(rg[1]);
        if (!f) return send(404, { error: 'Not Found' });
        return send(200, { id: f.album.mbid, title: f.album.title, releases: [{ id: `rel-${f.album.mbid}`, title: f.album.title, status: 'Official', date: f.album.date }] });
      }
      const rel = p.match(/^\/ws\/2\/release\/rel-(.+)$/);
      if (rel) {
        const f = findCatAlbum(rel[1]);
        if (!f) return send(404, { error: 'Not Found' });
        return send(200, { id: `rel-${f.album.mbid}`, title: f.album.title, media: [{ position: 1, tracks: f.album.tracks.map((t, i) => ({ id: `t${i}`, position: i + 1, number: String(i + 1), title: t, length: 180000 + i * 17000 })) }] });
      }
      return send(404, { error: 'Not Found' });
    }

    // ---- ListenBrainz ----
    if (p === '/1/stats/sitewide/release-groups') {
      const rgs = CATALOG.flatMap((ar) => ar.albums.filter((al) => !al.secondary).map((al) => ({ artist_name: ar.name, artist_mbids: [ar.mbid], release_group_mbid: al.mbid, release_group_name: al.title, listen_count: 1000 })));
      return send(200, { payload: { release_groups: rgs } });
    }

    // ---- Lidarr ----
    if (!p.startsWith('/api/v1/')) return send(404, {});
    if (req.headers['x-api-key'] !== API_KEY) return send(401, { error: 'Unauthorized' });
    state.calls.push({ method: req.method!, path: p + url.search, body });
    const route = `${req.method} ${p.replace('/api/v1', '')}`;
    try {
      if (route === 'GET /system/status') return send(200, { version: '3.1.0.4875' });
      if (route === 'GET /rootfolder') return send(200, [{ id: 1, path: '/music/', freeSpace: 2.5e12, defaultQualityProfileId: 2, defaultMetadataProfileId: 1 }]);
      if (route === 'GET /qualityprofile') return send(200, [{ id: 1, name: 'Any' }, { id: 2, name: 'Lossless' }]);
      if (route === 'GET /metadataprofile') return send(200, [{ id: 1, name: 'Standard' }]);
      if (route === 'GET /artist/lookup') {
        const term = (url.searchParams.get('term') ?? '').toLowerCase();
        const mb = term.startsWith('lidarr:') ? term.slice(7) : null;
        return send(200, CATALOG.filter((a) => (mb ? a.mbid === mb : a.name.toLowerCase().includes(term))).map((a) => {
          const existing = state.artists.find((x) => x.foreignArtistId === a.mbid);
          return existing ?? artistResource(a);
        }));
      }
      if (route === 'GET /album/lookup') {
        const term = (url.searchParams.get('term') ?? '').toLowerCase();
        const mb = term.startsWith('lidarr:') ? term.slice(7) : null;
        const out: unknown[] = [];
        for (const ar of CATALOG) for (const al of ar.albums) if (mb ? al.mbid === mb : al.title.toLowerCase().includes(term) || ar.name.toLowerCase().includes(term)) out.push(albumResource(ar, al));
        return send(200, out);
      }
      if (route === 'GET /artist') {
        const mbId = url.searchParams.get('mbId');
        return send(200, mbId ? state.artists.filter((a) => a.foreignArtistId === mbId) : state.artists);
      }
      if (route === 'POST /artist') return send(201, addArtist(body));
      const artistById = p.match(/^\/api\/v1\/artist\/(\d+)$/);
      if (artistById) {
        const a = state.artists.find((x) => x.id === Number(artistById[1]));
        if (!a) return send(404, { message: 'NotFound' });
        if (req.method === 'GET') return send(200, a);
        if (req.method === 'PUT') {
          Object.assign(a, body);
          return send(202, a);
        }
      }
      if (route === 'GET /album') {
        const artistId = url.searchParams.get('artistId');
        const fid = url.searchParams.get('foreignAlbumId');
        if (artistId) return send(200, state.albums.filter((a) => a.artistId === Number(artistId)));
        if (fid) return send(200, state.albums.filter((a) => a.foreignAlbumId === fid));
        return send(200, state.albums);
      }
      if (route === 'POST /album') {
        let artist = state.artists.find((a) => a.foreignArtistId === body.artist.foreignArtistId);
        if (!artist) {
          artist = { ...body.artist, id: nextArtistId++, statistics: { trackFileCount: 0, trackCount: 0, totalTrackCount: 0, sizeOnDisk: 0 } };
          delete artist.addOptions;
          state.artists.push(artist);
          const list: string[] = body.artist.addOptions?.albumsToMonitor ?? [];
          // Lidarr would add the artist's (profile-filtered) albums; the add options decide which are monitored.
          addAlbumsForArtist(artist, (al) => list.includes(al.mbid) || body.artist.addOptions?.monitor === 'all');
        }
        const existing = state.albums.find((a) => a.foreignAlbumId === body.foreignAlbumId);
        if (existing) {
          existing.monitored = body.monitored;
          return send(201, existing);
        }
        const f = findCatAlbum(body.foreignAlbumId)!;
        const album = { ...albumResource(f.artist, f.album), id: nextAlbumId++, artistId: artist.id, monitored: body.monitored, artist: undefined, statistics: { trackFileCount: 0, trackCount: f.album.tracks.length, totalTrackCount: f.album.tracks.length, sizeOnDisk: 0 } };
        state.albums.push(album);
        return send(201, album);
      }
      if (route === 'PUT /album/monitor') {
        for (const a of state.albums) if (body.albumIds.includes(a.id)) a.monitored = body.monitored;
        return send(202, {});
      }
      if (route === 'POST /command') return send(201, { id: 1, name: body.name });
      return send(404, { message: `No mock for ${route}` });
    } catch (err) {
      if (Array.isArray(err)) return send(err[0], err[1]);
      throw err;
    }
  });

  await new Promise<void>((r) => server.listen(0, '127.0.0.1', r));
  state.base = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
  state.close = () => new Promise((r) => server.close(() => r()));
  return state;
}

/** Mark an album as fully or partly downloaded in the mock. */
export function setDownloaded(state: MockState, albumMbid: string, files: number) {
  const a = state.albums.find((x) => x.foreignAlbumId === albumMbid);
  if (a) a.statistics.trackFileCount = files;
}
