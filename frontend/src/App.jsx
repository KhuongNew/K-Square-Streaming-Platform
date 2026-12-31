import { useEffect } from 'react';
import { Navigate, Route, Routes, useLocation } from 'react-router-dom';
import ToastProvider from './components/ToastProvider';
import { scrollToTop } from './utils/scroll';

/* ─── Client Layout & Pages ─── */
import Layout        from './components/Layout';
import Home          from './pages/Home';
import Login         from './pages/Login';
import Register      from './pages/Register';
import VerifyEmail   from './pages/VerifyEmail';
import ForgotPassword from './pages/ForgotPassword';
import Discover      from './pages/Discover';
import DiscoverTopic from './pages/DiscoverTopic';
import DiscoverCollection from './pages/DiscoverCollection';
import AlbumList     from './pages/AlbumList';
import AlbumDetail   from './pages/AlbumDetail';
import ArtistList    from './pages/ArtistList';
import ArtistDetail  from './pages/ArtistDetail';
import MediaDetail   from './pages/MediaDetail';
import MediaList     from './pages/MediaList';
import Plans         from './pages/Plans';
import Subscription  from './pages/Subscription';
import Search from './pages/Search';
import Profile       from './pages/Profile';
import Settings      from './pages/Settings';

/* ─── Library Pages ─── */
import Library       from './pages/Library';
import Favorites     from './pages/Favorites';
import PlaylistList  from './pages/PlaylistList';
import PlaylistDetail from './pages/PlaylistDetail';

import NotFound      from './pages/NotFound';

/* ─── Admin Layout & Pages ─── */
import AdminLayout     from './components/AdminLayout';
import AdminDashboard  from './pages/admin/AdminDashboard';
import AdminMediaList  from './pages/admin/AdminMediaList';
import AdminMediaForm  from './pages/admin/AdminMediaForm';
import AdminArtistList from './pages/admin/AdminArtistList';
import AdminArtistForm from './pages/admin/AdminArtistForm';
import AdminAlbumList  from './pages/admin/AdminAlbumList';
import AdminAlbumForm  from './pages/admin/AdminAlbumForm';
import AdminAlbumTracks from './pages/admin/AdminAlbumTracks';
import AdminAILyrics   from './pages/admin/AdminAILyrics';
import AdminAIModels   from './pages/admin/AdminAIModels';

/**
 * ScrollToTop
 * Tự động cuộn lên đầu trang mỗi khi chuyển route
 */
function ScrollToTop() {
  const { pathname } = useLocation();
  useEffect(() => { scrollToTop('auto'); }, [pathname]);
  return null;
}

function App() {
  return (
    <ToastProvider>
      <ScrollToTop />

      <Routes>
        {/* ════════════════════════════════════════
            PUBLIC ROUTES — Không có Layout chung
            ════════════════════════════════════════ */}
        <Route path="/login"           element={<Login />} />
        <Route path="/register"        element={<Register />} />
        <Route path="/verify-email"    element={<VerifyEmail />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />

        {/* ════════════════════════════════════════
            USER ROUTES — Có Header + Footer chung (Layout)
            ════════════════════════════════════════ */}
        <Route element={<Layout />}>
          <Route path="/"                      element={<Home />} />
          <Route path="/home/media/:type"      element={<MediaList />} />
          <Route path="/discover"                    element={<Discover />} />
          <Route path="/discover/topic/:slug"        element={<DiscoverTopic />} />
          <Route path="/discover/collection/:slug"   element={<DiscoverCollection />} />
          <Route path="/albums"                element={<AlbumList />} />
          <Route path="/albums/:albumId"       element={<AlbumDetail />} />
          <Route path="/artists"               element={<ArtistList />} />
          <Route path="/artists/:artistId"     element={<ArtistDetail />} />
          <Route path="/media/:id"             element={<MediaDetail />} />
          <Route path="/plans"                 element={<Plans />} />
          <Route path="/subscription"          element={<Subscription />} />
          <Route path="/search"                element={<Search />} />
          <Route path="/profile"               element={<Profile />} />
          <Route path="/settings"              element={<Settings />} />

          {/* ─── Library Routes ─── */}
          <Route path="/library"               element={<Library />} />
          <Route path="/library/favorites"     element={<Favorites />} />
          <Route path="/library/playlists"     element={<PlaylistList />} />
          <Route path="/playlists/:playlistId" element={<PlaylistDetail />} />
        </Route>

        {/* ════════════════════════════════════════
            ADMIN ROUTES — AdminLayout (Sidebar riêng, không có Header/Footer client)
            AdminLayout dùng <Outlet /> để render các trang bên dưới
            ════════════════════════════════════════ */}
        <Route path="/admin" element={<AdminLayout />}>
          {/* /admin → redirect về /admin/dashboard */}
          <Route index element={<Navigate to="dashboard" replace />} />

          {/* Dashboard */}
          <Route path="dashboard" element={<AdminDashboard />} />

          {/* Media Management */}
          <Route path="media"             element={<AdminMediaList />} />
          <Route path="media/new"         element={<AdminMediaForm />} />
          <Route path="media/:id/edit"    element={<AdminMediaForm />} />

          {/* Artist Management */}
          <Route path="artists"           element={<AdminArtistList />} />
          <Route path="artists/new"       element={<AdminArtistForm />} />
          <Route path="artists/:id/edit"  element={<AdminArtistForm />} />

          {/* Album Management */}
          <Route path="albums"            element={<AdminAlbumList />} />
          <Route path="albums/new"        element={<AdminAlbumForm />} />
          <Route path="albums/:id/edit"   element={<AdminAlbumForm />} />
          <Route path="albums/:id/tracks" element={<AdminAlbumTracks />} />

          {/* Tools */}
          <Route path="upload"            element={<Navigate to="/admin/media/new" replace />} />
          <Route path="ai-lyrics"         element={<AdminAILyrics />} />

          {/* Smart Mood — quản trị .sav LONGBLOB, thống kê 4 phân khúc, Bảo trì */}
          <Route path="ai-models"         element={<AdminAIModels />} />
        </Route>

        {/* ════════════════════════════════════════
            404 — Catch All
            ════════════════════════════════════════ */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </ToastProvider>
  );
}

export default App;
