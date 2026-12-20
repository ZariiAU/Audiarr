import { useSearchParams } from 'react-router-dom';
import { SearchX } from 'lucide-react';
import type { SearchResponse, Section } from '../lib/api';
import { useFetch } from '../lib/useFetch';
import { AlbumCard, ArtistCard } from '../components/Cards';
import { Empty, ErrorBox, Grid, Spinner } from '../components/Common';
import { SongList } from '../components/SongList';

const TABS = [
  { key: 'all', label: 'All' },
  { key: 'artists', label: 'Artists' },
  { key: 'albums', label: 'Albums' },
  { key: 'songs', label: 'Songs' },
] as const;

type Tab = (typeof TABS)[number]['key'];

export function SearchPage() {
  const [params, setParams] = useSearchParams();
  const q = params.get('q')?.trim() ?? '';
  const tab = (TABS.find((t) => t.key === params.get('type'))?.key ?? 'all') as Tab;
  // "All" fetches every category once; the tabs then just filter what's on screen.
  const { data, error, loading } = useFetch<SearchResponse>(q ? `/search?q=${encodeURIComponent(q)}` : null);

  const setTab = (t: Tab) => {
    const next = new URLSearchParams(params);
    if (t === 'all') next.delete('type');
    else next.set('type', t);
    setParams(next, { replace: true });
  };

  if (!q) return <Empty title="Search for music">Type an artist, album or song name in the search bar.</Empty>;

  const count = (s: Section<unknown> | null | undefined) => s?.items.length ?? 0;
  const total = data ? count(data.artists) + count(data.albums) + count(data.songs) : 0;
  const show = (t: Tab) => tab === 'all' || tab === t;
  const limit = (n: number) => (tab === 'all' ? n : undefined);

  return (
    <div className="page">
      <div className="page-head">
        <h1>
          Results for <span className="accent">“{q}”</span>
        </h1>
        <div className="tabs" role="tablist">
          {TABS.map((t) => (
            <button key={t.key} role="tab" aria-selected={tab === t.key} className={tab === t.key ? 'active' : ''} onClick={() => setTab(t.key)}>
              {t.label}
              {data && t.key !== 'all' && <span className="tab-count">{count(data[t.key])}</span>}
            </button>
          ))}
        </div>
      </div>

      {loading && <Spinner label="Searching…" />}
      {error && <ErrorBox message={error} />}

      {data && !loading && (
        <>
          {show('artists') && data.artists && (
            <ResultSection title="Artists" section={data.artists} showTitle={tab === 'all'} onMore={tab === 'all' && count(data.artists) > 12 ? () => setTab('artists') : undefined}>
              <Grid>
                {data.artists.items.slice(0, limit(12)).map((a) => (
                  <ArtistCard key={a.mbid} artist={a} />
                ))}
              </Grid>
            </ResultSection>
          )}
          {show('albums') && data.albums && (
            <ResultSection title="Albums" section={data.albums} showTitle={tab === 'all'} onMore={tab === 'all' && count(data.albums) > 12 ? () => setTab('albums') : undefined}>
              <Grid>
                {data.albums.items.slice(0, limit(12)).map((a) => (
                  <AlbumCard key={a.mbid} album={a} />
                ))}
              </Grid>
            </ResultSection>
          )}
          {show('songs') && data.songs && (
            <ResultSection title="Songs" section={data.songs} showTitle={tab === 'all'} onMore={tab === 'all' && count(data.songs) > 10 ? () => setTab('songs') : undefined}>
              <SongList songs={data.songs.items.slice(0, limit(10))} />
            </ResultSection>
          )}
          {total === 0 && !data.artists?.error && !data.albums?.error && !data.songs?.error && (
            <Empty icon={<SearchX size={36} />} title="Nothing found">
              Try a different spelling, or search for the artist instead.
            </Empty>
          )}
        </>
      )}
    </div>
  );
}

function ResultSection({
  title,
  section,
  showTitle,
  onMore,
  children,
}: {
  title: string;
  section: Section<unknown>;
  showTitle: boolean;
  onMore?: () => void;
  children: React.ReactNode;
}) {
  if (!section.error && section.items.length === 0 && showTitle) return null;
  return (
    <section className="result-section">
      {showTitle && (
        <div className="row-head">
          <h2>{title}</h2>
          {onMore && (
            <button className="link" onClick={onMore}>
              See all
            </button>
          )}
        </div>
      )}
      {section.error ? (
        <ErrorBox message={`${title} search failed: ${section.error}`} />
      ) : section.items.length === 0 ? (
        <Empty title={`No ${title.toLowerCase()} found`} />
      ) : (
        children
      )}
    </section>
  );
}
