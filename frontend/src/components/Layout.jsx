import { Outlet } from 'react-router-dom';
import Header from './Header';
import Sidebar from './Sidebar';
import Footer from './Footer';
import MusicPlayer from './MusicPlayer';
import usePlayerStore from '../store/usePlayerStore';

function Layout() {
  const currentSong = usePlayerStore((state) => state.currentSong);
  const hasPlayer = Boolean(currentSong);

  return (
    <div className={`home-container ${hasPlayer ? 'has-player' : ''}`}>
      <Sidebar hasPlayer={hasPlayer} />

      <div className={`main-content ${hasPlayer ? 'has-player' : ''}`}>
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
