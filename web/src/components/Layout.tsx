import { useEffect, useRef, useState } from 'react';
import { Link, NavLink, Outlet, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { Compass, ListMusic, LogOut, Menu, Search, Settings, X } from 'lucide-react';
import { useAuth } from '../lib/auth';

function SearchBox() {
  const navigate = useNavigate();
  const location = useLocation();
  const [params] = useSearchParams();
  const onSearchPage = location.pathname === '/search';
  const [value, setValue] = useState(onSearchPage ? (params.get('q') ?? '') : '');
  const timer = useRef<number | undefined>(undefined);

  // Keep the box in sync when navigating back/forward.
  useEffect(() => {
    if (onSearchPage) setValue(params.get('q') ?? '');
  }, [onSearchPage, params]);

  function go(q: string, replace: boolean) {
    const type = onSearchPage ? params.get('type') : null;
    const qs = new URLSearchParams({ q });
    if (type) qs.set('type', type);
    navigate(`/search?${qs}`, { replace });
  }

  function onChange(q: string) {
    setValue(q);
    window.clearTimeout(timer.current);
    if (q.trim().length >= 2) timer.current = window.setTimeout(() => go(q.trim(), onSearchPage), 450);
  }

  return (
    <form
      className="searchbox"
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        window.clearTimeout(timer.current);
        if (value.trim()) go(value.trim(), false);
      }}
    >
      <Search size={18} />
      <input
        type="search"
        placeholder="Search artists, albums and songs"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        aria-label="Search"
      />
      {value && (
        <button type="button" className="icon-btn" onClick={() => setValue('')} aria-label="Clear search">
          <X size={16} />
        </button>
      )}
    </form>
  );
}

export function Layout() {
  const { user, logout } = useAuth();
  const [open, setOpen] = useState(false);
  const location = useLocation();

  useEffect(() => setOpen(false), [location.pathname]);

  return (
    <div className="app">
      <aside className={`sidebar ${open ? 'open' : ''}`}>
        <Link to="/" className="brand">
          <img src="/favicon.svg" alt="" width={32} height={32} />
          <span>Audiarr</span>
        </Link>
        <nav>
          <NavLink to="/" end>
            <Compass size={20} /> Discover
          </NavLink>
          <NavLink to="/requests">
            <ListMusic size={20} /> Requests
          </NavLink>
          <NavLink to="/settings">
            <Settings size={20} /> Settings
          </NavLink>
        </nav>
        <div className="sidebar-foot">
          <div className="whoami">
            <div className="avatar">{user?.username.slice(0, 1).toUpperCase()}</div>
            <div>
              <div className="whoami-name">{user?.username}</div>
              <div className="whoami-role">{user?.role === 'admin' ? 'Admin' : 'User'}</div>
            </div>
          </div>
          <button className="icon-btn" onClick={logout} title="Sign out" aria-label="Sign out">
            <LogOut size={18} />
          </button>
        </div>
      </aside>
      {open && <div className="scrim" onClick={() => setOpen(false)} />}
      <div className="main">
        <header className="topbar">
          <button className="icon-btn menu-btn" onClick={() => setOpen(true)} aria-label="Open menu">
            <Menu size={22} />
          </button>
          <SearchBox />
        </header>
        <main className="content">
          <Outlet />
        </main>
      </div>
    </div>
  );
}
