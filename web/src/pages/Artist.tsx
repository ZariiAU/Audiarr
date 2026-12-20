import { useMemo, useState } from 'react';
import { useParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { AlbumItem, ArtistItem, ItemStatus, Section } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/useFetch';
import { AlbumCard } from '../components/Cards';
import { Empty, ErrorBox, Grid, Spinner } from '../components/Common';
import { Cover } from '../components/Cover';
import { RequestButton } from '../components/RequestButton';
import { badgeAddsInfo, StatusBadge } from '../components/StatusBadge';

interface ArtistResponse {
  artist: ArtistItem & { links: { url: string; name: string }[] };
  releases: Section<AlbumItem>;
}

const TYPES = ['Album', 'EP', 'Single', 'Other'] as const;

export function ArtistPage() {
  const { mbid } = useParams();
  const { data, setData, error, loading } = useFetch<ArtistResponse>(`/artist/${mbid}`);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return null;

  const setStatus = (status: ItemStatus) => setData({ ...data, artist: { ...data.artist, status } });
  return (
    <div key={mbid}>
      <ArtistHero artist={data.artist} onStatus={setStatus} />
      <Discography releases={data.releases} />
    </div>
  );
}

function ArtistHero({ artist, onStatus }: { artist: ArtistResponse['artist']; onStatus: (s: ItemStatus) => void }) {
  const { user } = useAuth();
  const [expanded, setExpanded] = useState(false);
  const long = (artist.overview?.length ?? 0) > 420;
  return (
    <section className="hero">
      {artist.fanart && <div className="hero-bg" style={{ backgroundImage: `url("${artist.fanart}")` }} />}
      <div className="hero-inner">
        <Cover src={artist.image} alt={artist.name} round className="hero-art" eager />
        <div className="hero-text">
          <div className="eyebrow">{[artist.artistType, artist.disambiguation].filter(Boolean).join(' · ') || 'Artist'}</div>
          <h1>{artist.name}</h1>
          {artist.genres.length > 0 && (
            <div className="chips">
              {artist.genres.slice(0, 6).map((g) => (
                <span key={g} className="chip">
                  {g}
                </span>
              ))}
            </div>
          )}
          <div className="hero-actions">
            {badgeAddsInfo(artist.status) && <StatusBadge status={artist.status} type="artist" />}
            <RequestButton type="artist" mbid={artist.mbid} name={artist.name} status={artist.status} onStatus={onStatus} size="lg" />
            {user?.role === 'admin' && artist.status.lidarrUrl && (
              <a className="btn btn-lg btn-ghost" href={artist.status.lidarrUrl} target="_blank" rel="noreferrer">
                <ExternalLink size={16} /> Open in Lidarr
              </a>
            )}
          </div>
          {artist.status.requestable && artist.status.availability !== 'none' && (
            <p className="hint">
              This artist is in Lidarr, but not all of their releases are monitored. Requesting the artist monitors their
              catalogue and new releases.
            </p>
          )}
          {artist.overview && (
            <div className={`overview ${long && !expanded ? 'clamped' : ''}`}>
              <p>{artist.overview}</p>
              {long && (
                <button className="link" onClick={() => setExpanded(!expanded)}>
                  {expanded ? 'Show less' : 'Read more'}
                </button>
              )}
            </div>
          )}
        </div>
      </div>
    </section>
  );
}

function typeOf(a: AlbumItem): (typeof TYPES)[number] {
  return (TYPES as readonly string[]).includes(a.albumType ?? '') ? (a.albumType as (typeof TYPES)[number]) : 'Other';
}

function Discography({ releases }: { releases: Section<AlbumItem> }) {
  const [type, setType] = useState<(typeof TYPES)[number] | 'All'>('Album');
  const [showSecondary, setShowSecondary] = useState(false);

  const counts = useMemo(() => {
    const c: Record<string, number> = { All: 0 };
    for (const r of releases.items) {
      if (!showSecondary && r.secondaryTypes.length) continue;
      c.All++;
      c[typeOf(r)] = (c[typeOf(r)] ?? 0) + 1;
    }
    return c;
  }, [releases.items, showSecondary]);

  const effectiveType = type !== 'All' && !counts[type] && counts.All ? 'All' : type;
  const visible = releases.items.filter(
    (r) => (showSecondary || !r.secondaryTypes.length) && (effectiveType === 'All' || typeOf(r) === effectiveType),
  );
  const hidden = releases.items.filter((r) => r.secondaryTypes.length).length;

  return (
    <section className="page">
      <div className="row-head wrap">
        <h2>Discography</h2>
        <div className="tabs">
          {(['All', ...TYPES] as const).map((t) =>
            t === 'All' || counts[t] ? (
              <button key={t} className={effectiveType === t ? 'active' : ''} onClick={() => setType(t)}>
                {t === 'All' ? 'All' : t === 'Other' ? 'Other' : `${t}s`}
                <span className="tab-count">{counts[t] ?? 0}</span>
              </button>
            ) : null,
          )}
        </div>
      </div>
      {hidden > 0 && (
        <label className="toggle-line">
          <input type="checkbox" checked={showSecondary} onChange={(e) => setShowSecondary(e.target.checked)} />
          Show live albums, compilations, remixes and soundtracks ({hidden})
        </label>
      )}
      {releases.error && <ErrorBox message={`Couldn't load the discography: ${releases.error}`} />}
      {!releases.error && visible.length === 0 && <Empty title="No releases found" />}
      <Grid>
        {visible.map((a) => (
          <AlbumCard key={a.mbid} album={a} showArtist={false} />
        ))}
      </Grid>
    </section>
  );
}
