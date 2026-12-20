import { Link } from 'react-router-dom';
import { Settings, Sparkles } from 'lucide-react';
import type { AlbumItem, ItemStatus, RequestRow, Section } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useFetch } from '../lib/useFetch';
import { AlbumCard } from '../components/Cards';
import { Empty, ErrorBox, Row, Spinner } from '../components/Common';
import { Cover } from '../components/Cover';
import { StatusBadge } from '../components/StatusBadge';
import { timeAgo } from '../lib/format';

interface DiscoverResponse {
  popular: Section<AlbumItem>;
  recentlyAdded: AlbumItem[];
  recentRequests: (RequestRow & { live: ItemStatus })[];
  libraryError: string | null;
}

export function DiscoverPage() {
  const { lidarrReady, user } = useAuth();
  const { data, error, loading } = useFetch<DiscoverResponse>('/discover');

  return (
    <div className="page">
      {!lidarrReady && (
        <div className="callout">
          <Settings size={20} />
          <div>
            <strong>Lidarr isn't connected yet.</strong>{' '}
            {user?.role === 'admin' ? (
              <>
                Head to <Link to="/settings/lidarr">Settings → Lidarr</Link> to connect it so requests can be sent.
              </>
            ) : (
              'Ask an admin to finish setting up Audiarr.'
            )}
          </div>
        </div>
      )}
      {loading && !data && <Spinner />}
      {error && <ErrorBox message={error} />}
      {data?.libraryError && <ErrorBox message={`Couldn't read the Lidarr library: ${data.libraryError}`} />}
      {data && (
        <>
          {data.recentRequests.length > 0 && (
            <Row title="Recent requests" action={<Link to="/requests" className="link">See all</Link>}>
              {data.recentRequests.map((r) => (
                <Link key={r.id} to={r.type === 'artist' ? `/artist/${r.mbid}` : `/album/${r.mbid}`} className="card">
                  <div className="card-art">
                    <Cover src={r.image_url} alt={r.title} round={r.type === 'artist'} />
                    <div className="card-badge">
                      <StatusBadge status={r.live} type={r.type} compact />
                    </div>
                  </div>
                  <div className="card-body">
                    <div className="card-title">{r.title}</div>
                    <div className="card-sub">{r.type === 'artist' ? 'Artist' : r.artist_name}</div>
                    <div className="card-meta">
                      {r.username ?? 'Deleted user'} · {timeAgo(r.created_at)}
                    </div>
                  </div>
                </Link>
              ))}
            </Row>
          )}

          {data.popular.items.length > 0 ? (
            <Row title="Popular this week">
              {data.popular.items.map((a) => (
                <AlbumCard key={a.mbid} album={a} />
              ))}
            </Row>
          ) : (
            data.popular.error && (
              <section className="row">
                <div className="row-head">
                  <h2>Popular this week</h2>
                </div>
                <ErrorBox message={`Couldn't load trending albums from ListenBrainz: ${data.popular.error}`} />
              </section>
            )
          )}

          {data.recentlyAdded.length > 0 && (
            <Row title="Recently added to your library">
              {data.recentlyAdded.map((a) => (
                <AlbumCard key={a.mbid} album={a} />
              ))}
            </Row>
          )}

          {!data.recentRequests.length && !data.popular.items.length && !data.recentlyAdded.length && (
            <Empty icon={<Sparkles size={36} />} title="Find something to listen to">
              Search for an artist, album or song above, then hit Request to have Lidarr monitor it.
            </Empty>
          )}
        </>
      )}
    </div>
  );
}
