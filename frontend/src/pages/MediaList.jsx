import { useParams, useNavigate } from 'react-router-dom';
import { useEffect, useState } from 'react';
import usePlayerStore from '../store/usePlayerStore';
import '../assets/css/home.css'; // Tái sử dụng lại CSS grid của trang chủ công thức chung

// Dữ liệu mô phỏng mở rộng (sau này khi gắn API, bạn có thể gọi từ services/mediaApi.js)
const EXTENDED_DATA_MAP = {
  'weekly-top': {
    title: 'Bài Hát Top Tuần',
    items: [
      { id: 1, title: 'Whatever It Takes', artist: 'Imagine Dragons' },
      { id: 2, title: 'Believer', artist: 'Imagine Dragons' },
      { id: 3, title: 'Thunder', artist: 'Imagine Dragons' },
      { id: 4, title: 'Demons', artist: 'Imagine Dragons' },
      { id: 5, title: 'Radioactive', artist: 'Imagine Dragons' },
      { id: 6, title: 'Natural', artist: 'Imagine Dragons' },
      { id: 7, title: 'Enemy', artist: 'Imagine Dragons' },
    ]
  },
  'new-releases': {
    title: 'Bài Hát Phát Hành Mới',
    items: [
      { id: 11, title: 'New Song 1', artist: 'Artist Name' },
      { id: 12, title: 'New Song 2', artist: 'Artist Name' },
      { id: 13, title: 'New Song 3', artist: 'Artist Name' },
      { id: 14, title: 'New Song 4', artist: 'Artist Name' },
      { id: 15, title: 'New Song 5', artist: 'Artist Name' },
    ]
  },
  'trending': {
    title: 'Bài Hát Xu Hướng',
    items: [
      { id: 101, title: 'Blinding Lights', artist: 'The Weeknd' },
      { id: 102, title: 'As It Was', artist: 'Harry Styles' },
      { id: 103, title: 'Gravy', artist: 'Stray' },
      { id: 104, title: 'Lights On Me', artist: 'Pattaya' },
      { id: 105, title: 'Catch Us Night', artist: 'Boston' },
      { id: 106, title: 'Water', artist: 'Stray' },
    ]
  },
  'artists': {
    title: 'Nghệ Sĩ Nổi Tiếng',
    isArtist: true,
    items: [
      { id: 21, name: 'Eminem' },
      { id: 22, name: 'The Weeknd' },
      { id: 23, name: 'Adele' },
      { id: 24, name: 'Lisa Der Key' },
      { id: 25, name: 'Olivia' },
      { id: 26, name: 'Dua Lipa' },
    ]
  },
  'videos': {
    title: 'Video Âm Nhạc',
    items: [
      { id: 31, title: 'GOSSIP', artist: 'Gossip' },
      { id: 32, title: 'Shape Of You', artist: 'Shaper' },
      { id: 33, title: 'Someone Like You', artist: 'Like You' },
    ]
  },
  'albums': {
    title: 'Album Hàng Đầu',
    items: [
      { id: 41, title: 'Album 1', artist: 'Artist Name' },
      { id: 42, title: 'Imagine', artist: 'Imagine Dragons' },
      { id: 43, title: 'Sunset Album', artist: 'Sunset' },
      { id: 44, title: 'Dark Vibe', artist: 'Dark Vibes' },
      { id: 45, title: 'Melody Bell', artist: 'Beauty' },
    ]
  }
};

function MediaList() {
  const { type } = useParams(); // Lấy loại danh sách từ URL động
  const navigate = useNavigate();
  const playSong = usePlayerStore((state) => state.playSong);
  const [categoryData, setCategoryData] = useState({ title: '', items: [], isArtist: false });

  useEffect(() => {
    // Tìm kiếm dữ liệu tương ứng dựa trên type
    if (EXTENDED_DATA_MAP[type]) {
      setCategoryData(EXTENDED_DATA_MAP[type]);
    } else {
      // Nếu nhập sai type không tồn tại, tự động chuyển về trang NotFound
      navigate('/not-found');
    }
  }, [type, navigate]);

  return (
    <div className="media-list-page" style={{ padding: '40px 20px' }}>
      {/* Nút quay lại tiện lợi */}
      <button 
        onClick={() => navigate(-1)} 
        style={{
          background: 'none',
          border: '1px solid var(--text-pink, #ff4081)',
          color: 'inherit',
          padding: '8px 16px',
          borderRadius: '20px',
          cursor: 'pointer',
          marginBottom: '30px',
          fontSize: '14px'
        }}
      >
        ← Quay lại trang chủ
      </button>

      {/* Tiêu đề mục chi tiết */}
      <div className="section-header" style={{ marginBottom: '30px' }}>
        <h2 className="section-title">
          Danh Sách <span className="text-pink">{categoryData.title}</span>
        </h2>
      </div>

      {/* Tái sử dụng grid layout từ trang chủ */}
      <div className={categoryData.isArtist ? "artists-grid" : "music-grid"}>
        {categoryData.items.map((item) => (
          <div key={item.id} className={categoryData.isArtist ? "artist-card" : "music-card"}>
            <div className={categoryData.isArtist ? "" : "music-card-image-wrapper"}>
              <img
                src={`https://picsum.photos/300/300?random=${item.id}`}
                alt={item.title || item.name}
                className={categoryData.isArtist ? "artist-avatar" : "music-card-image"}
              />
              
              {/* Nếu không phải là Nghệ Sĩ thì hiển thị nút phát bài nhạc */}
              {!categoryData.isArtist && (
                <button 
                  className="play-hover-btn"
                  onClick={() => playSong(item)}
                  title={`Phát bài ${item.title}`}
                >
                  <img src="/Play.svg" alt="Play" />
                </button>
              )}
            </div>
            
            <h3 className={categoryData.isArtist ? "artist-name" : "music-card-title"}>
              {item.title || item.name}
            </h3>
            {item.artist && <p className="music-card-artist">{item.artist}</p>}
          </div>
        ))}
      </div>
    </div>
  );
}

export default MediaList;