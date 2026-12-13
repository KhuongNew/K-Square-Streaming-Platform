import { Outlet } from 'react-router-dom';
import Header from './Header';
import Sidebar from './Sidebar';
import Footer from './Footer';
import MusicPlayer from './MusicPlayer';
import usePlayerStore from '../store/usePlayerStore';

function Layout() {
  const currentSong = usePlayerStore((state) => state.currentSong);

  return (
    <div className="home-container">
      <Sidebar />

      <div className={`main-content ${currentSong ? 'has-player' : ''}`}>
        <Header />

        <div className="page-view-wrapper" style={{ minHeight: 'calc(100vh - 280px)' }}>
          <Outlet />
        </div>

        <Footer />
      </div>

      {currentSong && <MusicPlayer />}
    </div>
  );
}

export default Layout;
