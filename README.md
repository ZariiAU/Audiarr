# Audiarr

A request app for music, in the spirit of Seerr. Search for artists, albums or songs and click **Request**: Audiarr tells [Lidarr](https://lidarr.audio) to monitor them.

Audiarr never downloads anything and by default never asks Lidarr to search. Monitored albums show up in Lidarr's **Wanted → Missing** list, which is where [Soularr](https://github.com/mrusse/soularr) picks them up and fetches them through slskd.

## What a request does

| You request… | What happens in Lidarr |
| --- | --- |
| **An album** (or the album a song is on) | The album is monitored. If the artist isn't in Lidarr yet, it is added with **only that album** monitored and "monitor new releases" set to none. If the artist is unmonitored, it is monitored again, because Lidarr only lists an album as wanted when its artist is monitored too. |
| **An artist** | The artist is added (or re-monitored) using your **Monitor existing albums** and **Monitor new releases** settings. The defaults are all albums and all new releases. |

Songs are looked up on MusicBrainz and matched to the album they come from. Audiarr prefers the official studio album over singles and compilations. Lidarr works with whole albums, so that album is what gets requested.

## Features

- Search artists and albums (through Lidarr's own metadata) and songs (through MusicBrainz)
- Artist pages with a full discography split into albums, EPs and singles, with live releases and compilations hidden behind a toggle
- Album pages with a tracklist
- Live status for every item, read from your Lidarr library: Requested, Partially available (3/12) or Available
- Discover page with recent requests, what's popular on ListenBrainz this week, and recently added albums
- Request history showing who requested what
- Multiple users: admins manage settings and users, users search and request
- Works on mobile

## Running it

### Docker Compose

```sh
git clone https://github.com/zariiau/audiarr.git
cd audiarr
docker compose up -d --build
```

The included `docker-compose.yml` publishes port 5055 and keeps the database in `./config`. Put it on the same Docker network as Lidarr if you want to reach Lidarr by container name.

Then open `http://your-server:5055`:

1. Create the admin account.
2. Go to **Settings → Lidarr**. Enter Lidarr's URL (for example `http://lidarr:8686`) and its API key (Lidarr → Settings → General), then click **Test connection**.
3. Choose the root folder, quality profile and metadata profile that new artists should use, then **Save**.

Leave **Ask Lidarr to search for requested music** turned off if slskd + Soularr handle your downloads.

### Without Docker

You need Node.js 22.18 or newer.

```sh
npm ci
npm run build
npm start          # http://localhost:5055
```

## Configuration

Everything is set in the web UI. These environment variables are optional:

| Variable | Default | |
| --- | --- | --- |
| `PORT` | `5055` | |
| `DATA_DIR` | `./data` (`/config` in Docker) | Where the SQLite database lives |
| `LIDARR_URL`, `LIDARR_API_KEY` | | Pre-fill the Lidarr connection |
| `SECURE_COOKIES` | `false` | Set to `true` when serving over HTTPS, so login cookies are marked Secure |
| `TRUST_PROXY` | private ranges | Express "trust proxy" setting, for correct client IPs behind a reverse proxy |
| `CONNECT_ATTEMPT_TIMEOUT_MS` | `2500` | How long each IPv4/IPv6 address gets to connect. Node's own default (250 ms) is too short for far-away servers, e.g. MusicBrainz from Australia |
| `MUSICBRAINZ_URL` | `https://musicbrainz.org` | Point this at a MusicBrainz mirror if you run one |
| `MUSICBRAINZ_USER_AGENT` | `Audiarr/0.1.0 (self-hosted)` | MusicBrainz asks API clients to identify themselves, ideally with contact details |

Audiarr also needs outbound access to `musicbrainz.org` (song search, discographies and tracklists), `api.listenbrainz.org` (popular this week) and `coverartarchive.org` (cover art, loaded by the browser).

## Development

```sh
npm install
npm run dev        # API on :5055 with reload, UI on http://localhost:5173
npm test           # request logic, tested against a fake Lidarr
npm run typecheck
```

The server is TypeScript run directly by Node (type stripping), with Express and the built-in `node:sqlite`. The UI is React + Vite.
