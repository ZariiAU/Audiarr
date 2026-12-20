import { useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ExternalLink } from 'lucide-react';
import type { AlbumItem, ItemStatus, Section } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/useFetch';
import { albumKind, duration, year } from '../lib/format';
import { ErrorBox, Spinner } from '../components/Common';
import { Cover } from '../components/Cover';
import { RequestButton } from '../components/RequestButton';
import { badgeAddsInfo, StatusBadge } from '../components/StatusBadge';

interface Track {
  disc: number;
  number: string;
  title: string;
  length: number | null;
}

interface AlbumResponse {
  album: AlbumItem & { overview: string | null; genres: string[] };
  artistStatus: ItemStatus | null;
  tracks: Section<Track>;
}

export function AlbumPage() {
  const { mbid } = useParams();
  const { user } = useAuth();
  const { data, setData, error, loading } = useFetch<AlbumResponse>(`/album/${mbid}`);
  const [expanded, setExpanded] = useState(false);

  if (loading && !data) return <Spinner />;
  if (error) return <ErrorBox message={error} />;
  if (!data) return null;

  const { album, tracks } = data;
  const discs = new Set(tracks.items.map((t) => t.disc)).size;
  const totalMs = tracks.items.reduce((sum, t) => sum + (t.length ?? 0), 0);
  const long = (album.overview?.length ?? 0) > 420;

  return (
    <div key={mbid}>
      <section className="hero">
        {album.image && <div className="hero-bg blur" style={{ backgroundImage: `url("${album.image}")` }} />}
        <div className="hero-inner">
          <Cover src={album.image} alt={album.title} className="hero-art" eager />
          <div className="hero-text">
            <div className="eyebrow">
              {[albumKind(album.albumType, album.secondaryTypes), year(album.releaseDate)].filter(Boolean).join(' · ')}
            </div>
            <h1>{album.title}</h1>
            {album.artistName && (
              <div className="hero-sub">
                {album.artistMbid ? <Link to={`/artist/${album.artistMbid}`}>{album.artistName}</Link> : album.artistName}
                {tracks.items.length > 0 && (
                  <span className="muted">
                    {' '}
                    · {tracks.items.length} tracks{totalMs ? `, ${Math.round(totalMs / 60000)} min` : ''}
                  </span>
                )}
              </div>
            )}
            {album.genres.length > 0 && (
              <div className="chips">
                {album.genres.slice(0, 6).map((g) => (
                  <span key={g} className="chip">
                    {g}
                  </span>
                ))}
              </div>
            )}
            <div className="hero-actions">
              {badgeAddsInfo(album.status) && <StatusBadge status={album.status} type="album" />}
              <RequestButton
                type="album"
                mbid={album.mbid}
                name={album.title}
                status={album.status}
                size="lg"
                onStatus={(status) => setData({ ...data, album: { ...album, status } })}
              />
              {user?.role === 'admin' && album.status.lidarrUrl && (
                <a className="btn btn-lg btn-ghost" href={album.status.lidarrUrl} target="_blank" rel="noreferrer">
                  <ExternalLink size={16} /> Open in Lidarr
                </a>
              )}
            </div>
            {album.overview && (
              <div className={`overview ${long && !expanded ? 'clamped' : ''}`}>
                <p>{album.overview}</p>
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

      <section className="page">
        <div className="row-head">
          <h2>Tracks</h2>
        </div>
        {tracks.error && <ErrorBox message={`Couldn't load the tracklist: ${tracks.error}`} />}
        {!tracks.error && tracks.items.length === 0 && <p className="muted">No tracklist available.</p>}
        {tracks.items.length > 0 && (
          <ol className="tracklist">
            {tracks.items.map((t, i) => (
              <li key={i}>
                {discs > 1 && (i === 0 || tracks.items[i - 1].disc !== t.disc) && <div className="disc">Disc {t.disc}</div>}
                <div className="track">
                  <span className="track-no">{t.number}</span>
                  <span className="track-title">{t.title}</span>
                  <span className="track-len">{duration(t.length)}</span>
                </div>
              </li>
            ))}
          </ol>
        )}
      </section>
    </div>
  );
}
