import { useState, type FormEvent } from 'react';
import { Loader2 } from 'lucide-react';
import { api, type User } from '../lib/api';
import { useAuth } from '../lib/auth';

function AuthForm({ mode }: { mode: 'login' | 'setup' }) {
  const { setUser, refresh } = useAuth();
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    if (mode === 'setup' && password !== confirm) return setError("Passwords don't match");
    setBusy(true);
    try {
      const { user } = await api<{ user: User }>(mode === 'setup' ? '/setup' : '/auth/login', {
        body: { username, password },
      });
      setUser(user);
      refresh();
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="auth-page">
      <form className="auth-card" onSubmit={submit}>
        <div className="brand brand-lg">
          <img src="/favicon.svg" alt="" width={44} height={44} />
          <span>Audiarr</span>
        </div>
        {mode === 'setup' ? (
          <p className="muted">Welcome! Create the admin account. You can connect Lidarr and add more users afterwards.</p>
        ) : (
          <p className="muted">Sign in to request music.</p>
        )}
        <label>
          Username
          <input autoFocus autoComplete="username" value={username} onChange={(e) => setUsername(e.target.value)} required />
        </label>
        <label>
          Password
          <input
            type="password"
            autoComplete={mode === 'setup' ? 'new-password' : 'current-password'}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            required
            minLength={mode === 'setup' ? 8 : undefined}
          />
        </label>
        {mode === 'setup' && (
          <label>
            Confirm password
            <input type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} required />
          </label>
        )}
        {error && <div className="form-error">{error}</div>}
        <button className="btn btn-lg btn-primary btn-block" disabled={busy}>
          {busy && <Loader2 className="spin" size={18} />}
          {mode === 'setup' ? 'Create admin account' : 'Sign in'}
        </button>
      </form>
    </div>
  );
}

export const LoginPage = () => <AuthForm mode="login" />;
export const SetupPage = () => <AuthForm mode="setup" />;
