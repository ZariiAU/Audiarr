import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { AlertCircle, Inbox, Trash2 } from 'lucide-react';
import { api, type RequestRow } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { timeAgo } from '../lib/format';
import { Empty, ErrorBox, Spinner } from '../components/Common';
import { Cover } from '../components/Cover';
import { StatusBadge } from '../components/StatusBadge';

const PAGE = 25;

export function RequestsPage() {
  const { user } = useAuth();
  const toast = useToast();
  const [mine, setMine] = useState(false);
  const [items, setItems] = useState<RequestRow[]>([]);
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [libraryError, setLibraryError] = useState<string | null>(null);

  async function load(offset: number) {
    setLoading(true);
    setError(null);
    try {
      const res = await api<{ total: number; items: RequestRow[]; libraryError: string | null }>(
        `/requests?limit=${PAGE}&offset=${offset}${mine ? '&mine=1' : ''}`,
      );
      setItems((prev) => (offset ? [...prev, ...res.items] : res.items));
      setTotal(res.total);
      setLibraryError(res.libraryError);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load(0);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mine]);

  async function remove(r: RequestRow) {
    try {
      await api(`/requests/${r.id}`, { method: 'DELETE' });
      setItems((xs) => xs.filter((x) => x.id !== r.id));
      setTotal((t) => t - 1);
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't remove request", body: (err as Error).message });
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <h1>Requests</h1>
        <div className="tabs">
          <button className={!mine ? 'active' : ''} onClick={() => setMine(false)}>
            Everyone
          </button>
          <button className={mine ? 'active' : ''} onClick={() => setMine(true)}>
            Mine
          </button>
        </div>
      </div>
      {libraryError && <ErrorBox message={`Status may be out of date. Couldn't read the Lidarr library: ${libraryError}`} />}
      {error && <ErrorBox message={error} />}
      {!loading && !error && items.length === 0 && (
        <Empty icon={<Inbox size={36} />} title="No requests yet">
          Search for something and hit Request.
        </Empty>
      )}
      <div className="request-list">
        {items.map((r) => {
          const href = r.type === 'artist' ? `/artist/${r.mbid}` : `/album/${r.mbid}`;
          const canDelete = user?.role === 'admin' || r.user_id === user?.id;
          return (
            <div key={r.id} className="request">
              <Link to={href} className="request-art">
                <Cover src={r.image_url} alt={r.title} round={r.type === 'artist'} />
              </Link>
              <div className="request-main">
                <Link to={href} className="request-title">
                  {r.title}
                </Link>
                <div className="request-sub">
                  {r.type === 'artist' ? (
                    'Artist'
                  ) : r.artist_mbid ? (
                    <Link to={`/artist/${r.artist_mbid}`}>{r.artist_name}</Link>
                  ) : (
                    r.artist_name
                  )}
                </div>
                {r.status === 'failed' && (
                  <div className="request-error">
                    <AlertCircle size={14} /> {r.error}
                  </div>
                )}
              </div>
              <div className="request-who">
                <div>{r.username ?? 'Deleted user'}</div>
                <div className="muted small" title={new Date(r.created_at).toLocaleString()}>
                  {timeAgo(r.created_at)}
                </div>
              </div>
              <div className="request-status">
                {r.status === 'failed' ? (
                  <span className="badge badge-failed">
                    <span className="badge-dot" />
                    Failed
                  </span>
                ) : r.live.availability === 'none' ? (
                  <span className="badge badge-unmonitored">
                    <span className="badge-dot" />
                    Removed from Lidarr
                  </span>
                ) : (
                  <StatusBadge status={r.live} type={r.type} />
                )}
              </div>
              {canDelete && (
                <button className="icon-btn" onClick={() => remove(r)} title="Remove from history (Lidarr is not changed)" aria-label="Remove from history">
                  <Trash2 size={16} />
                </button>
              )}
            </div>
          );
        })}
      </div>
      {loading && <Spinner />}
      {!loading && items.length < total && (
        <div className="center">
          <button className="btn btn-md btn-ghost" onClick={() => load(items.length)}>
            Load more
          </button>
        </div>
      )}
    </div>
  );
}
