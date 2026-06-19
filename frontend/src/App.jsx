import { useEffect } from 'react';
import { Route, Routes, useLocation, Navigate } from 'react-router-dom';

import Layout from './components/Layout';
import Home from './pages/Home';
import ForgotPassword from './pages/ForgotPassword';
import Login from './pages/Login';
import Discover from './pages/Discover';
import AlbumList from './pages/AlbumList';
import AlbumDetail from './pages/AlbumDetail';
import ArtistList from './pages/ArtistList';
import ArtistDetail from './pages/ArtistDetail';
import MediaDetail from './pages/MediaDetail';
import MediaList from './pages/MediaList';
import NotFound from './pages/NotFound';
import Plans from './pages/Plans';
import Register from './pages/Register';
import SearchResults from './pages/SearchResults';
import Subscription from './pages/Subscription';
import Profile from './pages/Profile';

import AdminLayout from './components/AdminLayout';
import MediaManage from './pages/admin/MediaManage';

function ScrollToTop() {
  const { pathname } = useLocation();

  useEffect(() => {
    window.scrollTo(0, 0);
  }, [pathname]);

  return null;
}

// Các Component rỗng tạm thời cho các trang admin khác để không bị lỗi 404
const UploadMedia = () => <div style={{padding: '30px', color: '#fff'}}><h1>Upload Media</h1><p>Đang xây dựng...</p></div>;
const AILyricsJobs = () => <div style={{padding: '30px', color: '#fff'}}><h1>AI Lyrics Jobs</h1><p>Đang xây dựng...</p></div>;

function App() {
  return (
    <>
      <ScrollToTop /> 
      
      <Routes>
        {/* PUBLIC ROUTES */}
        <Route path="/login" element={<Login />} />
        <Route path="/forgot-password" element={<ForgotPassword />} />
        <Route path="/register" element={<Register />} />

        {/* USER ROUTES (Có Header, Footer chung) */}
        <Route element={<Layout />}>
          <Route path="/" element={<Home />} />
          <Route path="/home/media/:type" element={<MediaList />} />
          <Route path="/discover" element={<Discover />} />
          <Route path="/albums" element={<AlbumList />} />
          <Route path="/albums/:albumId" element={<AlbumDetail />} />
          <Route path="/artists" element={<ArtistList />} />
          <Route path="/artists/:artistId" element={<ArtistDetail />} />
          <Route path="/media/:id" element={<MediaDetail />} />
          <Route path="/plans" element={<Plans />} />
          <Route path="/subscription" element={<Subscription />} />
          <Route path="/search" element={<SearchResults />} />
          <Route path="/profile" element={<Profile />} />
        </Route>

        {/* ADMIN ROUTES (Sử dụng AdminLayout có Sidebar riêng, Tự động check chặn Forbidden bên trong) */}
        <Route path="/admin" element={<AdminLayout />}>
          <Route index element={<Navigate to="/admin/media" replace />} />
          <Route path="media" element={<MediaManage />} />
          <Route path="upload" element={<UploadMedia />} />
          <Route path="ai-lyrics" element={<AILyricsJobs />} />
        </Route>

        {/* 404 CATCH ALL */}
        <Route path="*" element={<NotFound />} />
      </Routes>
    </>
  );
}

export default App;
