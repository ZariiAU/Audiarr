import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { after, before, describe, test } from 'node:test';
import { API_KEY, CATALOG, setDownloaded, startMock, type MockState } from './testing/mockServices.ts';

// config.ts reads the environment on import, so set it up before loading the app modules.
const mock: MockState = await startMock();
const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'audiarr-test-'));
process.env.DATA_DIR = dataDir;
process.env.MUSICBRAINZ_URL = mock.base;
process.env.LISTENBRAINZ_URL = mock.base;

const { saveLidarrSettings } = await import('./settings.ts');
const { createUser } = await import('./auth.ts');
const { requestAlbum, requestArtist, albumsToMonitor } = await import('./requests.ts');
const { invalidateLibrary } = await import('./library.ts');
const { search, artistDetail, albumDetail } = await import('./catalog.ts');
const { bestReleaseGroupForRecording, retryDelaysMs } = await import('./musicbrainz.ts');
retryDelaysMs.splice(0, retryDelaysMs.length, 10, 10); // keep retry waits short in tests

const VELVET = CATALOG[0];
const MIRA = CATALOG[1];
const [HARBOUR, NIGHT_FERRY, SIGNAL_EP, NEON_SINGLE] = VELVET.albums;
const writes = () => mock.calls.filter((c) => c.method !== 'GET');

let user: Awaited<ReturnType<typeof createUser>>;

before(async () => {
  user = await createUser('tester', 'password123', 'admin');
});

after(async () => {
  await mock.close();
  fs.rmSync(dataDir, { recursive: true, force: true });
});

describe('requests', () => {
  test('refuses to request before Lidarr is configured', async () => {
    await assert.rejects(requestAlbum(user, HARBOUR.mbid), /not set up/);
  });

  test('album request for a new artist adds the artist with only that album monitored', async () => {
    saveLidarrSettings({
      url: mock.base,
      apiKey: API_KEY,
      rootFolderPath: '/music/',
      qualityProfileId: 2,
      metadataProfileId: 1,
      artistMonitor: 'all',
      artistMonitorNewItems: 'all',
      searchOnRequest: false,
    });
    mock.calls.length = 0;

    const { request, status } = await requestAlbum(user, NIGHT_FERRY.mbid);
    assert.equal(request.status, 'monitored');
    assert.equal(request.title, 'Night Ferry');
    assert.equal(request.artist_name, 'The Velvet Static');
    assert.equal(status.availability, 'monitored');
    assert.equal(status.requestable, false);

    const posts = writes();
    assert.equal(posts.length, 1, 'one POST /album, nothing else');
    const body = posts[0].body;
    assert.equal(posts[0].path, '/api/v1/album');
    assert.equal(body.monitored, true);
    assert.deepEqual(body.addOptions, { searchForNewAlbum: false });
    assert.equal(body.artist.monitored, true);
    assert.equal(body.artist.monitorNewItems, 'none');
    assert.equal(body.artist.rootFolderPath, '/music/');
    assert.equal(body.artist.qualityProfileId, 2);
    assert.deepEqual(body.artist.addOptions, { monitor: 'none', albumsToMonitor: [NIGHT_FERRY.mbid], searchForMissingAlbums: false });

    const monitored = mock.albums.filter((a) => a.monitored).map((a) => a.foreignAlbumId);
    assert.deepEqual(monitored, [NIGHT_FERRY.mbid]);
    assert.ok(!mock.calls.some((c) => c.path.includes('/command')), 'never triggers a Lidarr search');
  });

  test('album request for an existing, unmonitored album just flips monitoring on', async () => {
    mock.calls.length = 0;
    const { status } = await requestAlbum(user, HARBOUR.mbid);
    assert.equal(status.availability, 'monitored');
    const w = writes();
    assert.equal(w.length, 1);
    assert.equal(w[0].path, '/api/v1/album/monitor');
    const harbour = mock.albums.find((a) => a.foreignAlbumId === HARBOUR.mbid);
    assert.deepEqual(w[0].body, { albumIds: [harbour.id], monitored: true });
  });

  test('album request also re-monitors an unmonitored artist', async () => {
    const artist = mock.artists.find((a) => a.foreignArtistId === VELVET.mbid);
    artist.monitored = false;
    mock.calls.length = 0;
    await requestAlbum(user, SIGNAL_EP.mbid);
    const put = writes().find((c) => c.method === 'PUT' && c.path === `/api/v1/artist/${artist.id}`);
    assert.ok(put, 'artist was updated');
    assert.equal(put.body.monitored, true);
    assert.equal(put.body.monitorNewItems, 'none', 'keeps the artist new-release setting');
  });

  test('artist request for an artist already in Lidarr monitors the rest of the catalogue', async () => {
    invalidateLibrary();
    const before = await search('velvet', new Set(['artists']));
    assert.equal(before.artists!.items[0].status.requestable, true, 'artist added for one album can still be requested');

    mock.calls.length = 0;
    const { status } = await requestArtist(user, VELVET.mbid);
    assert.equal(status.requestable, false);
    const artist = mock.artists.find((a) => a.foreignArtistId === VELVET.mbid);
    assert.equal(artist.monitored, true);
    assert.equal(artist.monitorNewItems, 'all');
    assert.ok(mock.albums.filter((a) => a.artistId === artist.id).every((a) => a.monitored));
    assert.ok(!mock.calls.some((c) => c.path.includes('/command')));
  });

  test('artist request for a new artist posts the configured monitor options', async () => {
    saveLidarrSettings({ artistMonitor: 'missing', artistMonitorNewItems: 'new' });
    mock.calls.length = 0;
    const { request } = await requestArtist(user, MIRA.mbid);
    assert.equal(request.title, 'Mira Okafor');
    const [post] = writes();
    assert.equal(post.path, '/api/v1/artist');
    assert.equal(post.body.monitored, true);
    assert.equal(post.body.monitorNewItems, 'new');
    assert.equal(post.body.metadataProfileId, 1);
    assert.deepEqual(post.body.addOptions, { monitor: 'missing', searchForMissingAlbums: false });
  });

  test('searchOnRequest asks Lidarr to search', async () => {
    saveLidarrSettings({ searchOnRequest: true });
    const harbour = mock.albums.find((a) => a.foreignAlbumId === HARBOUR.mbid);
    harbour.monitored = false;
    mock.calls.length = 0;
    await requestAlbum(user, HARBOUR.mbid);
    const cmd = writes().find((c) => c.path === '/api/v1/command');
    assert.deepEqual(cmd?.body, { name: 'AlbumSearch', albumIds: [harbour.id] });
    saveLidarrSettings({ searchOnRequest: false });
  });

  test('failed requests are recorded and rethrown', async () => {
    saveLidarrSettings({ apiKey: 'wrong' });
    await assert.rejects(requestAlbum(user, NEON_SINGLE.mbid), /Lidarr: 401/);
    saveLidarrSettings({ apiKey: API_KEY });
    const { listRequests } = await import('./requests.ts');
    const latest = listRequests({ limit: 1, offset: 0 }).items[0];
    assert.equal(latest.status, 'failed');
    assert.match(latest.error!, /401/);
  });

  test('rejects invalid MBIDs', async () => {
    await assert.rejects(requestAlbum(user, 'not-an-id'), /Invalid MusicBrainz ID/);
  });
});

describe('catalog', () => {
  test('search returns artists, albums and songs with library status', async () => {
    invalidateLibrary();
    setDownloaded(mock, NIGHT_FERRY.mbid, NIGHT_FERRY.tracks.length);
    setDownloaded(mock, HARBOUR.mbid, 2);
    const res = await search('harbour', new Set(['all']));
    assert.equal(res.albums!.error, null);
    const harbour = res.albums!.items.find((a) => a.mbid === HARBOUR.mbid)!;
    assert.equal(harbour.status.availability, 'partial');
    assert.equal(harbour.artistName, 'The Velvet Static');

    const songs = (await search('ferry', new Set(['songs']))).songs!;
    assert.equal(songs.error, null);
    const song = songs.items.find((s) => s.title === 'Night Ferry')!;
    assert.equal(song.album?.mbid, NIGHT_FERRY.mbid);
    assert.equal(song.album?.status.availability, 'available');
  });

  test('artist and album detail', async () => {
    const artist = await artistDetail(VELVET.mbid);
    assert.equal(artist.artist.name, 'The Velvet Static');
    assert.equal(artist.releases.items.length, VELVET.albums.length);
    const album = await albumDetail(NIGHT_FERRY.mbid);
    assert.deepEqual(
      album.tracks.items.map((t) => t.title),
      NIGHT_FERRY.tracks,
    );
  });
});

describe('helpers', () => {
  test('bestReleaseGroupForRecording prefers the official studio album', () => {
    const rg = (id: string, type: string, secondary: string[] = []) => ({ id, title: id, 'primary-type': type, 'secondary-types': secondary });
    const pick = bestReleaseGroupForRecording({
      id: 'r',
      title: 'Song',
      releases: [
        { id: '1', title: 'Hits', status: 'Official', date: '2010', 'release-group': rg('comp', 'Album', ['Compilation']) },
        { id: '2', title: 'Song', status: 'Official', date: '2004-01', 'release-group': rg('single', 'Single') },
        { id: '3', title: 'Album', status: 'Bootleg', date: '2003', 'release-group': rg('boot', 'Album') },
        { id: '4', title: 'Album', status: 'Official', date: '2004-03', 'release-group': rg('album', 'Album') },
      ],
    });
    assert.equal(pick?.id, 'album');
  });

  test('albumsToMonitor mirrors Lidarr monitor options', () => {
    const albums = [
      { id: 1, title: 'a', foreignAlbumId: 'a', releaseDate: '2001-01-01', statistics: { trackFileCount: 5, trackCount: 5, totalTrackCount: 5, sizeOnDisk: 1 } },
      { id: 2, title: 'b', foreignAlbumId: 'b', releaseDate: '2005-01-01', statistics: { trackFileCount: 0, trackCount: 5, totalTrackCount: 5, sizeOnDisk: 0 } },
      { id: 3, title: 'c', foreignAlbumId: 'c', releaseDate: '2099-01-01', statistics: { trackFileCount: 0, trackCount: 5, totalTrackCount: 5, sizeOnDisk: 0 } },
    ];
    const ids = (o: Parameters<typeof albumsToMonitor>[1]) => albumsToMonitor(albums, o, new Date('2026-01-01')).map((a) => a.id);
    assert.deepEqual(ids('all'), [1, 2, 3]);
    assert.deepEqual(ids('missing'), [2]);
    assert.deepEqual(ids('existing'), [1]);
    assert.deepEqual(ids('latest'), [3]);
    assert.deepEqual(ids('first'), [1]);
    assert.deepEqual(ids('future'), []);
  });
});

describe('listenbrainz', () => {
  test('an unreachable ListenBrainz fails fast on later calls', async () => {
    const { config } = await import('./config.ts');
    const { trendingReleaseGroups } = await import('./listenbrainz.ts');
    const saved = config.listenbrainzUrl;
    config.listenbrainzUrl = 'http://127.0.0.1:1'; // nothing listens here
    try {
      await assert.rejects(trendingReleaseGroups(5), /ListenBrainz: could not connect/);
      const started = Date.now();
      await assert.rejects(trendingReleaseGroups(5), /ListenBrainz/);
      assert.ok(Date.now() - started < 50, 'second call should not hit the network');
    } finally {
      config.listenbrainzUrl = saved;
    }
  });
});

describe('musicbrainz', () => {
  test('retries when MusicBrainz says it is busy', async () => {
    mock.mbBusy = 2;
    const before = mock.mbCalls;
    const res = await search('lantern', new Set(['songs']));
    assert.equal(res.songs!.error, null);
    assert.ok(res.songs!.items.some((s) => s.title === 'Lantern'));
    assert.equal(mock.mbCalls - before, 3, 'two busy answers, then success');
  });

  test('gives up after repeated busy answers', async () => {
    mock.mbBusy = 10;
    const res = await search('departure', new Set(['songs']));
    assert.match(res.songs!.error ?? '', /503/);
    mock.mbBusy = 0;
  });
});
