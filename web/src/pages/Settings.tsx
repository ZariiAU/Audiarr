import { useEffect, useState, type FormEvent } from 'react';
import { NavLink, Navigate, Route, Routes } from 'react-router-dom';
import { CheckCircle2, Loader2, Plug, Trash2, UserPlus } from 'lucide-react';
import { api, type LidarrSettings, type LidarrTestResult, type User } from '../lib/api';
import { useAuth } from '../lib/auth';
import { useToast } from '../lib/toast';
import { bytes } from '../lib/format';
import { ErrorBox, Spinner } from '../components/Common';

export function SettingsPage() {
  const { user } = useAuth();
  const admin = user?.role === 'admin';
  return (
    <div className="page">
      <div className="page-head">
        <h1>Settings</h1>
        <div className="tabs">
          {admin && <NavLink to="/settings/lidarr">Lidarr</NavLink>}
          {admin && <NavLink to="/settings/users">Users</NavLink>}
          <NavLink to="/settings/account">Account</NavLink>
        </div>
      </div>
      <Routes>
        <Route index element={<Navigate to={admin ? 'lidarr' : 'account'} replace />} />
        {admin && <Route path="lidarr" element={<LidarrSettingsForm />} />}
        {admin && <Route path="users" element={<UsersSettings />} />}
        <Route path="account" element={<AccountSettings />} />
        <Route path="*" element={<Navigate to="/settings" replace />} />
      </Routes>
    </div>
  );
}

const MONITOR_LABELS: Record<string, string> = {
  all: 'All albums',
  future: 'Future albums only',
  missing: 'Missing albums',
  existing: 'Existing albums',
  latest: 'Latest album',
  first: 'First album',
  none: 'None',
};
const NEW_ITEM_LABELS: Record<string, string> = {
  all: 'All new releases',
  new: 'Releases newer than the latest one',
  none: 'None',
};

function LidarrSettingsForm() {
  const toast = useToast();
  const { refresh } = useAuth();
  const [form, setForm] = useState<LidarrSettings | null>(null);
  const [options, setOptions] = useState<{ artistMonitor: string[]; artistMonitorNewItems: string[] }>({
    artistMonitor: [],
    artistMonitorNewItems: [],
  });
  const [test, setTest] = useState<LidarrTestResult | null>(null);
  const [testError, setTestError] = useState<string | null>(null);
  const [testing, setTesting] = useState(false);
  const [saving, setSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);

  async function runTest(f: LidarrSettings, quiet = false) {
    setTesting(true);
    setTestError(null);
    try {
      const res = await api<LidarrTestResult>('/settings/lidarr/test', { body: { url: f.url, apiKey: f.apiKey } });
      setTest(res);
      // Fill sensible defaults from Lidarr when nothing has been chosen yet.
      setForm((cur) => {
        if (!cur) return cur;
        const root = res.rootFolders.find((r) => r.path === cur.rootFolderPath) ?? res.rootFolders[0];
        return {
          ...cur,
          rootFolderPath: cur.rootFolderPath || root?.path || '',
          qualityProfileId:
            cur.qualityProfileId ?? root?.defaultQualityProfileId ?? res.qualityProfiles[0]?.id ?? null,
          metadataProfileId:
            cur.metadataProfileId ?? root?.defaultMetadataProfileId ?? res.metadataProfiles[0]?.id ?? null,
        };
      });
      if (!quiet) toast({ kind: 'success', title: `Connected to Lidarr ${res.version}` });
    } catch (err) {
      setTest(null);
      setTestError((err as Error).message);
    } finally {
      setTesting(false);
    }
  }

  useEffect(() => {
    api<{ settings: LidarrSettings; options: typeof options }>('/settings/lidarr')
      .then((res) => {
        setForm(res.settings);
        setOptions(res.options);
        if (res.settings.url && res.settings.apiKey) runTest(res.settings, true);
      })
      .catch((err) => setLoadError(err.message));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (loadError) return <ErrorBox message={loadError} />;
  if (!form) return <Spinner />;

  const set = <K extends keyof LidarrSettings>(k: K, v: LidarrSettings[K]) => setForm({ ...form, [k]: v });

  async function save(e: FormEvent) {
    e.preventDefault();
    setSaving(true);
    try {
      const res = await api<{ settings: LidarrSettings; lidarrReady: boolean }>('/settings/lidarr', { method: 'PUT', body: form });
      setForm(res.settings);
      await refresh();
      toast(
        res.lidarrReady
          ? { kind: 'success', title: 'Settings saved', body: 'Requests will now go to Lidarr.' }
          : { kind: 'error', title: 'Saved, but not finished', body: 'Pick a root folder and both profiles so requests can be sent.' },
      );
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't save settings", body: (err as Error).message });
    } finally {
      setSaving(false);
    }
  }

  return (
    <form className="settings-form" onSubmit={save}>
      <fieldset>
        <legend>Connection</legend>
        <label>
          Lidarr URL
          <input
            placeholder="http://lidarr:8686"
            value={form.url}
            onChange={(e) => set('url', e.target.value)}
            required
          />
          <small>The address Audiarr uses to reach Lidarr. Include the URL base if you set one, e.g. http://host:8686/lidarr</small>
        </label>
        <label>
          API key
          <input
            type="password"
            autoComplete="off"
            placeholder="Lidarr → Settings → General → API Key"
            value={form.apiKey}
            onChange={(e) => set('apiKey', e.target.value)}
            required
          />
        </label>
        <label>
          <span>
            External URL <span className="muted">(optional)</span>
          </span>
          <input
            placeholder="https://lidarr.example.com"
            value={form.externalUrl}
            onChange={(e) => set('externalUrl', e.target.value)}
          />
          <small>Used for the "Open in Lidarr" links, if your browser reaches Lidarr at a different address.</small>
        </label>
        <div className="form-row">
          <button type="button" className="btn btn-md btn-ghost" onClick={() => runTest(form)} disabled={testing || !form.url}>
            {testing ? <Loader2 className="spin" size={16} /> : <Plug size={16} />} Test connection
          </button>
          {test && (
            <span className="ok">
              <CheckCircle2 size={16} /> Connected to Lidarr {test.version}
            </span>
          )}
        </div>
        {testError && <ErrorBox message={testError} />}
      </fieldset>

      <fieldset disabled={!test}>
        <legend>Where new artists go</legend>
        {!test && <p className="muted">Test the connection to load root folders and profiles from Lidarr.</p>}
        <label>
          Root folder
          <select value={form.rootFolderPath} onChange={(e) => set('rootFolderPath', e.target.value)} required>
            <option value="">Choose…</option>
            {form.rootFolderPath && !test?.rootFolders.some((r) => r.path === form.rootFolderPath) && (
              <option value={form.rootFolderPath}>{form.rootFolderPath}</option>
            )}
            {test?.rootFolders.map((r) => (
              <option key={r.path} value={r.path}>
                {r.path}
                {r.freeSpace != null ? ` (${bytes(r.freeSpace)} free)` : ''}
              </option>
            ))}
          </select>
        </label>
        <div className="form-grid">
          <label>
            Quality profile
            <select value={form.qualityProfileId ?? ''} onChange={(e) => set('qualityProfileId', Number(e.target.value) || null)} required>
              <option value="">Choose…</option>
              {test?.qualityProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
          <label>
            Metadata profile
            <select value={form.metadataProfileId ?? ''} onChange={(e) => set('metadataProfileId', Number(e.target.value) || null)} required>
              <option value="">Choose…</option>
              {test?.metadataProfiles.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </label>
        </div>
      </fieldset>

      <fieldset>
        <legend>Requests</legend>
        <p className="muted">
          Requesting an <strong>album</strong> (or a song's album) monitors just that album. Requesting an <strong>artist</strong> does
          this:
        </p>
        <div className="form-grid">
          <label>
            Monitor existing albums
            <select value={form.artistMonitor} onChange={(e) => set('artistMonitor', e.target.value)}>
              {options.artistMonitor.map((o) => (
                <option key={o} value={o}>
                  {MONITOR_LABELS[o] ?? o}
                </option>
              ))}
            </select>
          </label>
          <label>
            Monitor new releases
            <select value={form.artistMonitorNewItems} onChange={(e) => set('artistMonitorNewItems', e.target.value)}>
              {options.artistMonitorNewItems.map((o) => (
                <option key={o} value={o}>
                  {NEW_ITEM_LABELS[o] ?? o}
                </option>
              ))}
            </select>
          </label>
        </div>
        <label className="check">
          <input type="checkbox" checked={form.searchOnRequest} onChange={(e) => set('searchOnRequest', e.target.checked)} />
          <span>
            Ask Lidarr to search for requested music
            <small>
              Leave this off if slskd + Soularr do your downloading: they pick up monitored albums from Lidarr's Wanted list on
              their own.
            </small>
          </span>
        </label>
      </fieldset>

      <div className="form-actions">
        <button className="btn btn-lg btn-primary" disabled={saving}>
          {saving && <Loader2 className="spin" size={18} />} Save
        </button>
      </div>
    </form>
  );
}

function UsersSettings() {
  const { user: me } = useAuth();
  const toast = useToast();
  const [users, setUsers] = useState<(User & { requestCount: number })[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<'user' | 'admin'>('user');
  const [busy, setBusy] = useState(false);

  const load = () =>
    api<(User & { requestCount: number })[]>('/users')
      .then(setUsers)
      .catch((e) => setError(e.message));
  useEffect(() => {
    load();
  }, []);

  async function add(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    try {
      await api('/users', { body: { username, password, role } });
      toast({ kind: 'success', title: `Added ${username}` });
      setUsername('');
      setPassword('');
      setRole('user');
      load();
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't add user", body: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  async function update(u: User, body: Record<string, unknown>, done: string) {
    try {
      await api(`/users/${u.id}`, { method: 'PATCH', body });
      toast({ kind: 'success', title: done });
      load();
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't update user", body: (err as Error).message });
    }
  }

  async function remove(u: User) {
    if (!confirm(`Delete ${u.username}? Their request history stays, marked as "Deleted user".`)) return;
    try {
      await api(`/users/${u.id}`, { method: 'DELETE' });
      load();
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't delete user", body: (err as Error).message });
    }
  }

  if (error) return <ErrorBox message={error} />;
  if (!users) return <Spinner />;

  return (
    <div className="settings-form">
      <fieldset>
        <legend>Users</legend>
        <div className="user-list">
          {users.map((u) => (
            <div key={u.id} className="user-row">
              <div className="avatar">{u.username.slice(0, 1).toUpperCase()}</div>
              <div className="user-main">
                <strong>{u.username}</strong>
                {u.id === me?.id && <span className="muted"> (you)</span>}
                <div className="muted small">{u.requestCount} requests</div>
              </div>
              <select
                value={u.role}
                onChange={(e) => update(u, { role: e.target.value }, `${u.username} is now ${e.target.value === 'admin' ? 'an admin' : 'a user'}`)}
                aria-label={`Role for ${u.username}`}
              >
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
              <button
                type="button"
                className="btn btn-sm btn-ghost"
                onClick={() => {
                  const pw = prompt(`New password for ${u.username} (at least 8 characters)`);
                  if (pw) update(u, { password: pw }, `Password changed for ${u.username}`);
                }}
              >
                Reset password
              </button>
              <button
                type="button"
                className="icon-btn"
                disabled={u.id === me?.id}
                onClick={() => remove(u)}
                aria-label={`Delete ${u.username}`}
                title={u.id === me?.id ? "You can't delete yourself" : 'Delete user'}
              >
                <Trash2 size={16} />
              </button>
            </div>
          ))}
        </div>
      </fieldset>
      <form onSubmit={add}>
        <fieldset>
          <legend>Add a user</legend>
          <p className="muted">Users can search and request. Admins can also change settings and manage users.</p>
          <div className="form-grid three">
            <label>
              Username
              <input value={username} onChange={(e) => setUsername(e.target.value)} required autoComplete="off" />
            </label>
            <label>
              Password
              <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
            </label>
            <label>
              Role
              <select value={role} onChange={(e) => setRole(e.target.value as 'user' | 'admin')}>
                <option value="user">User</option>
                <option value="admin">Admin</option>
              </select>
            </label>
          </div>
          <div className="form-actions">
            <button className="btn btn-md btn-primary" disabled={busy}>
              {busy ? <Loader2 className="spin" size={16} /> : <UserPlus size={16} />} Add user
            </button>
          </div>
        </fieldset>
      </form>
    </div>
  );
}

function AccountSettings() {
  const toast = useToast();
  const { user } = useAuth();
  const [current, setCurrent] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPw, setConfirmPw] = useState('');
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    if (password !== confirmPw) return toast({ kind: 'error', title: "Passwords don't match" });
    setBusy(true);
    try {
      await api('/auth/password', { body: { current, password } });
      toast({ kind: 'success', title: 'Password changed', body: 'Other devices have been signed out.' });
      setCurrent('');
      setPassword('');
      setConfirmPw('');
    } catch (err) {
      toast({ kind: 'error', title: "Couldn't change password", body: (err as Error).message });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form className="settings-form" onSubmit={submit}>
      <fieldset>
        <legend>Change password for {user?.username}</legend>
        <label>
          Current password
          <input type="password" value={current} onChange={(e) => setCurrent(e.target.value)} required autoComplete="current-password" />
        </label>
        <div className="form-grid">
          <label>
            New password
            <input type="password" value={password} onChange={(e) => setPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
          </label>
          <label>
            Confirm new password
            <input type="password" value={confirmPw} onChange={(e) => setConfirmPw(e.target.value)} required autoComplete="new-password" />
          </label>
        </div>
        <div className="form-actions">
          <button className="btn btn-md btn-primary" disabled={busy}>
            {busy && <Loader2 className="spin" size={16} />} Change password
          </button>
        </div>
      </fieldset>
    </form>
  );
}
