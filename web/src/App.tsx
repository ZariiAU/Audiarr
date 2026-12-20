import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './lib/auth';
import { ToastProvider } from './lib/toast';
import { Layout } from './components/Layout';
import { Spinner } from './components/Common';
import { LoginPage, SetupPage } from './pages/Login';
import { DiscoverPage } from './pages/Discover';
import { SearchPage } from './pages/Search';
import { ArtistPage } from './pages/Artist';
import { AlbumPage } from './pages/Album';
import { RequestsPage } from './pages/Requests';
import { SettingsPage } from './pages/Settings';

function Gate() {
  const { loading, setupRequired, user } = useAuth();
  if (loading) return <Spinner />;
  if (setupRequired) return <SetupPage />;
  if (!user) return <LoginPage />;
  return (
    <Routes>
      <Route element={<Layout />}>
        <Route index element={<DiscoverPage />} />
        <Route path="search" element={<SearchPage />} />
        <Route path="artist/:mbid" element={<ArtistPage />} />
        <Route path="album/:mbid" element={<AlbumPage />} />
        <Route path="requests" element={<RequestsPage />} />
        <Route path="settings/*" element={<SettingsPage />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}

export function App() {
  return (
    <BrowserRouter>
      <ToastProvider>
        <AuthProvider>
          <Gate />
        </AuthProvider>
      </ToastProvider>
    </BrowserRouter>
  );
}
