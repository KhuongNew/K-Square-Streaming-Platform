const express = require('express');
const pool = require('../config/db');

const router = express.Router();

const MEDIA_SELECT = `
  m.id, m.title, m.slug, m.description, m.media_type, m.mood_label, m.album_id,
  m.cover_url, m.duration_seconds, m.release_date, m.visibility, m.status,
  m.access_tier, m.play_count, m.created_at,
  (SELECT al.title FROM albums al WHERE al.id = m.album_id LIMIT 1) AS album_title,
  (SELECT GROUP_CONCAT(ar.id ORDER BY ma.display_order, ar.name SEPARATOR ',')
   FROM media_artists ma JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = m.id) AS artist_ids,
  (SELECT GROUP_CONCAT(ar.name ORDER BY ma.display_order, ar.name SEPARATOR '||')
   FROM media_artists ma JOIN artists ar ON ar.id = ma.artist_id
   WHERE ma.media_item_id = m.id) AS artist_names,
  (SELECT GROUP_CONCAT(g.name ORDER BY g.name SEPARATOR ', ')
   FROM media_genres mg JOIN genres g ON g.id = mg.genre_id
   WHERE mg.media_item_id = m.id) AS genre_names,
  (SELECT COUNT(*) FROM user_favorites uf WHERE uf.media_item_id = m.id) AS favorite_count
`;

const BASE_WHERE = `m.status = 'ACTIVE' AND m.visibility = 'PUBLIC' AND m.media_type = 'AUDIO'`;

async function queryTracks(extraWhere = '', orderBy = 'favorite_count DESC, m.play_count DESC, m.id DESC', limit = 30, params = []) {
  const where = extraWhere ? `${BASE_WHERE} AND (${extraWhere})` : BASE_WHERE;
  const safeLimit = Math.min(Math.max(Number(limit) || 30, 1), 100);
  const [rows] = await pool.execute(
    `SELECT ${MEDIA_SELECT}
     FROM media_items m
     WHERE ${where}
     ORDER BY ${orderBy}
     LIMIT ${safeLimit}`,
    params
  );
  return rows;
}

function genreExists(names) {
  const list = names.map((n) => `'${n.replace(/'/g, "''")}'`).join(',');
  return `EXISTS (SELECT 1 FROM media_genres mg JOIN genres g ON g.id = mg.genre_id WHERE mg.media_item_id = m.id AND g.name IN (${list}))`;
}

function titleLike(words) {
  return words.map((w) => `LOWER(m.title) LIKE '%${w.toLowerCase().replace(/'/g, "''")}%'`).join(' OR ');
}

function artistLike(words) {
  return `EXISTS (SELECT 1 FROM media_artists ma JOIN artists ar ON ar.id = ma.artist_id WHERE ma.media_item_id = m.id AND (${words.map((w) => `LOWER(ar.name) LIKE '%${w.toLowerCase().replace(/'/g, "''")}%'`).join(' OR ')}))`;
}

const COLLECTION_DEFS = {
  // Banners & Charts
  'tiktok-trending': {
    title: 'TikTok Trending',
    subtitle: 'Những giai điệu đang phủ sóng TikTok 2026',
    gradient: 'linear-gradient(135deg, #1b1c26 0%, #ee10b0 100%)',
    where: `${genreExists(['V-Pop', 'EDM / Dance', 'Pop'])} AND (YEAR(m.release_date) >= 2023 OR ${titleLike(['remix', 'say hi', 'nếu lúc đó', 'mất kết nối', 'see tình', 'cắt đôi', 'đừng làm'])})`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },
  'nhung-ngay-cuoi-nam': {
    title: 'Những Ngày Cuối Năm',
    subtitle: 'Giai điệu ấm áp, sâu lắng cho mùa đông & cuối năm',
    gradient: 'linear-gradient(135deg, #4b3832 0%, #be9b7b 100%)',
    where: `${genreExists(['Ballad', 'Acoustic', 'Indie'])} OR ${titleLike(['mùa đông', 'cuối năm', 'tết', 'xuân', 'giáng sinh', 'christmas', 'santa', 'snow', 'winter'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'top-50-thinh-hanh': {
    title: 'Top 50 Bài Hát Thịnh Hành',
    subtitle: '50 ca khúc được yêu thích và nghe nhiều nhất trên K-Square',
    gradient: 'linear-gradient(180deg, #432b34 0%, #1d1519 100%)',
    where: '',
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },
  'top-50-nhac-viet': {
    title: 'Top 50 Nhạc Việt',
    subtitle: 'Bảng xếp hạng V-Pop, Ballad và Rap Việt dẫn đầu',
    gradient: 'linear-gradient(180deg, #3c4523 0%, #191d11 100%)',
    where: genreExists(['V-Pop', 'Ballad', 'Hip-Hop / Rap']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },
  'top-50-nhac-hoa': {
    title: 'Top 50 Nhạc Hoa',
    subtitle: 'Tuyển tập C-Pop và nhạc Hoa hot Douyin, TikTok',
    gradient: 'linear-gradient(180deg, #332559 0%, #161124 100%)',
    where: genreExists(['C-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },
  'top-50-nhac-remix': {
    title: 'Top 50 Nhạc Remix',
    subtitle: 'Remix Việt, Vinahouse, EDM cực cháy',
    gradient: 'linear-gradient(180deg, #4c4d1b 0%, #1d1e0e 100%)',
    where: `${genreExists(['EDM / Dance'])} OR ${titleLike(['remix', 'mix', 'drill', 'vinahouse', 'lofi'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },
  'top-50-jpop-quoc-te': {
    title: 'Top 50 J-Pop & Quốc Tế',
    subtitle: 'Top 200 Spotify Nhật Bản & hit Quốc tế nổi bật',
    gradient: 'linear-gradient(180deg, #522332 0%, #201016 100%)',
    where: genreExists(['J-Pop', 'Pop', 'K-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },

  // Replay 2026 (Ảnh 3)
  'nghe-si-xuat-sac-2026': {
    title: 'Nghệ Sĩ Xuất Sắc 2026',
    subtitle: 'Những gương mặt nổi bật nhất năm 2026',
    where: artistLike(['sơn tùng', 'tlinh', 'orange', 'lâm bảo ngọc', 'wren evans', 'hieuthuhai', 'đen', 'mỹ tâm', 'bảo anh', 'quang hùng', 'hoàng dũng']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'top-thinh-hanh-2026': {
    title: 'Top Thịnh Hành 2026',
    subtitle: 'Những bản hit tạo bão trên mọi bảng xếp hạng',
    where: '',
    order: 'm.play_count DESC, favorite_count DESC',
    limit: 40
  },
  'top-vpop-2026': {
    title: 'Top V-Pop 2026',
    subtitle: 'Tuyển chọn V-Pop đỉnh cao năm 2026',
    where: genreExists(['V-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'top-cpop-2026': {
    title: 'Top C-Pop 2026',
    subtitle: 'Nhạc Hoa được nghe nhiều nhất 2026',
    where: genreExists(['C-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'ket-hop-an-tuong-2026': {
    title: 'Kết Hợp Ấn Tượng 2026',
    subtitle: 'Những màn song ca và kết hợp bùng nổ',
    where: `(SELECT COUNT(*) FROM media_artists ma_c WHERE ma_c.media_item_id = m.id) >= 2`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'top-kpop-2026': {
    title: 'Top K-Pop 2026',
    subtitle: 'Bản hit K-Pop dẫn đầu xu hướng',
    where: genreExists(['K-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'top-usuk-2026': {
    title: 'Top US-UK 2026',
    subtitle: 'Nhạc Âu Mỹ đình đám nhất năm',
    where: genreExists(['Pop', 'R&B', 'Rock']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 40
  },
  'top-jpop-2026': {
    title: 'Top J-Pop 2026',
    subtitle: 'Tinh hoa Top 200 Spotify Nhật Bản',
    where: genreExists(['J-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 50
  },

  // Vũ Trụ Nhạc Việt (Ảnh 4)
  'hit-viet-quoc-dan': {
    title: 'Hit Việt Quốc Dân',
    subtitle: 'Những ca khúc V-Pop ai cũng thuộc nằm lòng',
    where: genreExists(['V-Pop']),
    order: 'm.play_count DESC',
    limit: 35
  },
  'vpop-thinh-hanh': {
    title: 'V-Pop Thịnh Hành',
    subtitle: 'Cập nhật nhanh nhất những bản hit nhạc Việt',
    where: `${genreExists(['V-Pop'])} AND YEAR(m.release_date) >= 2022`,
    order: 'favorite_count DESC, m.release_date DESC',
    limit: 35
  },
  'gen-gi-gen-z': {
    title: 'Gen Gì Gen Z',
    subtitle: 'Âm nhạc cá tính từ thế hệ nghệ sĩ Gen Z',
    where: artistLike(['tlinh', 'wren evans', 'grey d', 'amee', 'mono', 'low g', 'mck', 'vstra', 'marzuz', '52hz', 'hieuthuhai', 'obito', 'dương domic', 'rhyder', 'pháp kiều']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'ballad-viet': {
    title: 'Ballad Việt',
    subtitle: 'Những bản tình ca nhẹ nhàng, sâu lắng',
    where: `${genreExists(['Ballad'])} AND NOT (${titleLike(['duyên phận', 'sầu tím', 'bolero', 'vùng lá me'])})`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'nhac-moi-trien-vong': {
    title: 'Nhạc Mới Triển Vọng',
    subtitle: 'Làn gió mới của âm nhạc Việt Nam',
    where: genreExists(['V-Pop', 'Indie']),
    order: 'm.release_date DESC, favorite_count DESC',
    limit: 30
  },
  'ban-sac-viet': {
    title: 'Bản Sắc Việt',
    subtitle: 'Âm hưởng truyền thống hòa quyện hơi thở hiện đại',
    where: `${artistLike(['hoàng thùy linh', 'hòa minzy', 'phương mỹ chi', 'bùi công nam', 'tùng dương', 'hà anh tuấn', 'mỹ tâm'])} OR ${titleLike(['việt', 'bắc', 'xuân', 'tết', 'sài gòn', 'hà nội'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 30
  },
  'vpop-ket-hop': {
    title: 'V-Pop Kết Hợp',
    subtitle: 'Các bản song ca, kết hợp Việt đáng nghe nhất',
    where: `${genreExists(['V-Pop', 'Ballad', 'Hip-Hop / Rap'])} AND (SELECT COUNT(*) FROM media_artists ma_c WHERE ma_c.media_item_id = m.id) >= 2`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'vpop-live-stage': {
    title: 'V-Pop Live Stage',
    subtitle: 'Sân khấu live, Em Xinh, Anh Trai Say Hi, Ca Sĩ Mặt Nạ',
    where: `${titleLike(['live', 'say hi', 'tmsg', 'our song', 'acoustic', 'mặt nạ', 'phòng trà'])} OR ${artistLike(['lâm bảo ngọc', 'orange', 'hà trần', 'trần thu hà', 'quân a.p'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },

  // Tâm Trạng Hôm Nay (Ảnh 4)
  'nhac-drill-cuc-cang': {
    title: 'Nhạc Drill & Rap Cực Căng',
    subtitle: 'Flow căng đét, beat cháy hết mình',
    where: genreExists(['Hip-Hop / Rap']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'hoi-uc-8x-9x': {
    title: 'Hồi Ức 8x 9x',
    subtitle: 'Giai điệu thanh xuân một thời không thể quên',
    where: `YEAR(m.release_date) <= 2018`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'that-tinh-that-chill': {
    title: 'Thật Tình Thật Chill',
    subtitle: 'Nhẹ nhàng thả trôi cảm xúc cùng Indie & Acoustic',
    where: genreExists(['Indie', 'Acoustic', 'R&B']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'tu-tiktok-qua-day': {
    title: 'Từ TikTok Qua Đây...',
    subtitle: 'Những đoạn nhạc viral khiến bạn tìm nghe bản full',
    where: `${genreExists(['V-Pop', 'Pop', 'EDM / Dance'])}`,
    order: 'm.play_count DESC, favorite_count DESC',
    limit: 35
  },
  'chi-muon-chill': {
    title: 'Chẳng Muốn Làm Gì, Chỉ Muốn Chill',
    subtitle: 'Thư giãn tuyệt đối với giai điệu êm dịu',
    where: `m.mood_label IN ('HAPPY_CHILL', 'FOCUS_ACOUSTIC') OR ${genreExists(['Indie', 'Acoustic', 'Classical / Piano'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'tinh-tang': {
    title: 'Tình Tang',
    subtitle: 'Những bản tình ca ngọt ngào và lãng mạn',
    where: `${genreExists(['Ballad', 'V-Pop'])} AND (${titleLike(['yêu', 'tình', 'em', 'anh', 'thương', 'mơ'])})`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'la-ca-ca-phe': {
    title: 'La Cà Cà Phê',
    subtitle: 'Nhạc quán cà phê sáng nhẹ nhàng, tập trung',
    where: `${genreExists(['Acoustic', 'Indie', 'Classical / Piano', 'Jazz'])} OR m.mood_label = 'FOCUS_ACOUSTIC'`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'mua-dong-khong-lanh': {
    title: 'Mùa Đông Không Lạnh',
    subtitle: 'Sưởi ấm tâm hồn bằng những giai điệu dịu êm',
    where: `${genreExists(['Ballad', 'Indie', 'R&B'])} AND m.mood_label IN ('SAD_BALLAD', 'HAPPY_CHILL')`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },

  // Top 100 (Ảnh 5)
  'top-100-nhac-hoa': {
    title: 'Top 100 Nhạc Hoa Hay Nhất',
    subtitle: 'Tuyển tập nhạc Hoa & C-Pop bất hủ',
    where: genreExists(['C-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },
  'top-100-rap-viet': {
    title: 'Top 100 Rap Việt Hay Nhất',
    subtitle: 'Những track Hip-Hop / Rap cháy nhất',
    where: genreExists(['Hip-Hop / Rap']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },
  'top-100-pop-usuk': {
    title: 'Top 100 Pop US-UK Hay Nhất',
    subtitle: 'Top nhạc Âu Mỹ được yêu thích nhất',
    where: genreExists(['Pop', 'R&B', 'Rock']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },
  'top-100-tru-tinh': {
    title: 'Top 100 Nhạc Trữ Tình & Bolero',
    subtitle: 'Giai điệu Bolero, trữ tình ngọt ngào sâu lắng',
    where: `${artistLike(['như quỳnh', 'quang lê', 'lệ quyên', 'đan nguyên'])} OR ${genreExists(['Ballad'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },
  'top-100-nhac-han': {
    title: 'Top 100 Nhạc Hàn Hay Nhất',
    subtitle: 'Các bản hit K-Pop hàng đầu từ Gen 2 đến Gen 5',
    where: genreExists(['K-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },
  'top-100-nhac-tre': {
    title: 'Top 100 Nhạc Trẻ Hay Nhất',
    subtitle: '100 ca khúc V-Pop trẻ trung, thịnh hành nhất',
    where: genreExists(['V-Pop']),
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 100
  },

  // Quick Mixes (Ảnh 5 dưới — bấm phát ngẫu nhiên ngay!)
  'mix-gen-z-hits': { title: 'Gen Z Hits', where: artistLike(['tlinh', 'wren evans', 'grey d', 'mono', 'amee', 'low g', 'mck', 'hieuthuhai', 'vstra', 'dương domic']), order: 'RAND()', limit: 30 },
  'mix-tiktok': { title: 'TikTok Thịnh Hành', where: genreExists(['V-Pop', 'EDM / Dance', 'Pop']), order: 'RAND()', limit: 30 },
  'mix-kpop': { title: 'K-Pop', where: genreExists(['K-Pop']), order: 'RAND()', limit: 30 },
  'mix-nhac-trung': { title: 'Nhạc Trung', where: genreExists(['C-Pop']), order: 'RAND()', limit: 30 },
  'mix-ngu-ngon': { title: 'Ngủ Ngon', where: `${genreExists(['Classical / Piano', 'Acoustic', 'Indie'])} OR m.mood_label = 'FOCUS_ACOUSTIC'`, order: 'RAND()', limit: 30 },
  'mix-chill': { title: 'Chill', where: `m.mood_label = 'HAPPY_CHILL' OR ${genreExists(['Indie', 'Acoustic'])}`, order: 'RAND()', limit: 30 },
  'mix-edm-phonk': { title: 'Nhạc EDM/Phonk', where: `${genreExists(['EDM / Dance'])} OR m.mood_label = 'ENERGETIC'`, order: 'RAND()', limit: 30 },
  'mix-vpop': { title: 'V-Pop Thịnh Hành', where: genreExists(['V-Pop']), order: 'RAND()', limit: 30 },
  'mix-remix-viet': { title: 'Remix Việt', where: `${titleLike(['remix', 'mix'])} OR ${genreExists(['EDM / Dance'])}`, order: 'RAND()', limit: 30 },
  'mix-au-my': { title: 'Nhạc Âu Mỹ', where: genreExists(['Pop', 'R&B', 'Rock']), order: 'RAND()', limit: 30 },
  'mix-hiphop-viet': { title: 'Hip-Hop Việt', where: genreExists(['Hip-Hop / Rap']), order: 'RAND()', limit: 30 },
  'mix-tru-tinh': { title: 'Trữ Tình', where: `${artistLike(['như quỳnh', 'quang lê', 'lệ quyên', 'đan nguyên'])} OR ${genreExists(['Ballad'])}`, order: 'RAND()', limit: 30 },
  'mix-yeu': { title: 'Yêu', where: `${titleLike(['yêu', 'tình', 'love', 'heart', 'thương', 'em'])}`, order: 'RAND()', limit: 30 },
  'mix-nhac-buon': { title: 'Nhạc Buồn', where: `m.mood_label = 'SAD_BALLAD' OR ${genreExists(['Ballad'])}`, order: 'RAND()', limit: 30 },

  // Đang Được Yêu Thích & VIP Lossless (Ảnh 6)
  'anh-trai-say-hi': {
    title: 'Anh Trai "Say Hi"',
    subtitle: 'Những tiết mục bùng nổ từ Anh Trai Say Hi',
    where: `${titleLike(['say hi', 'regret', 'ngáo ngơ', 'catch me', 'trói em lại', 'hào quang', 'chân thành', 'tình đầu quá chén'])} OR ${artistLike(['hieuthuhai', 'quang hùng', 'rhyder', 'dương domic', 'quân a.p', 'erik', 'đức phúc', 'jsol', 'hurrykng', 'negav'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'ca-si-mat-na': {
    title: 'Ca Sĩ Mặt Nạ (The Masked Singer)',
    subtitle: 'Những giọng ca nội lực tại The Masked Singer Vietnam',
    where: `${titleLike(['tmsg', 'mặt nạ', 'phượng hoàng', 'o sen', 'lady mây', 'hippohappy', 'voi bản đôn', 'ong bây bi', 'cú tây bắc'])} OR ${artistLike(['lâm bảo ngọc', 'orange', 'myrna', 'anh tú', 'hà trần', 'ngọc mai'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'em-xinh-say-hi': {
    title: 'Em Xinh "Say Hi"',
    subtitle: 'Sân khấu cá tính từ các nữ nghệ sĩ Em Xinh Say Hi',
    where: `${titleLike(['ái kỷ', 'gã săn cá', 'không đau nữa rồi', 'em xinh'])} OR ${artistLike(['lâm bảo ngọc', 'orange', '52hz', 'bảo anh', 'bích phương', 'phương mỹ chi', 'mỹ mỹ', 'tiên tiên', 'pháo'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },
  'nhac-moi-tuan-nay': {
    title: 'Nhạc Mới Tuần Này',
    subtitle: 'Các ca khúc mới nhất vừa cập nhật trên K-Square',
    where: '',
    order: 'm.id DESC',
    limit: 35
  },
  'new-vibes': {
    title: 'New Vibes',
    subtitle: 'Năng lượng tươi mới cho ngày dài hứng khởi',
    where: `m.mood_label IN ('HAPPY_CHILL', 'ENERGETIC')`,
    order: 'm.release_date DESC, favorite_count DESC',
    limit: 35
  },
  'nhac-phim-viet': {
    title: 'Nhạc Phim Việt & OST',
    subtitle: 'Những bản nhạc phim chạm đến trái tim',
    where: `${titleLike(['ost', 'nhạc phim', 'hương tình thân', 'gọi tên một nỗi buồn', 'có chàng trai viết lên cây', 'mắt biếc', 'ngày chưa giông bão'])} OR ${genreExists(['Ballad'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 30
  },
  'tiktok-remix-viet': {
    title: 'TikTok Remix Việt',
    subtitle: 'Loạt bản Remix Việt hot nhất mạng xã hội',
    where: `${titleLike(['remix', 'mix'])} OR ${genreExists(['EDM / Dance'])}`,
    order: 'favorite_count DESC, m.play_count DESC',
    limit: 35
  },

  // VIP Lossless (Ảnh 6 dưới)
  'nghe-di-nghe-lai': { title: 'Nghe Đi Nghe Lại', subtitle: 'Chất lượng cao dành cho người nghe kỹ tính', where: `m.access_tier = 'PREMIUM'`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'nhac-au-my-8x-9x': { title: 'Nhạc Âu Mỹ 8x 9x', subtitle: 'Những bản nhạc quốc tế kinh điển vượt thời gian', where: `${genreExists(['Pop', 'Rock'])} AND YEAR(m.release_date) <= 2018`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'gen-z-mix': { title: 'Gen Z Mix', subtitle: 'Playlist năng lượng của thế hệ mới', where: `${genreExists(['V-Pop', 'Hip-Hop / Rap', 'R&B'])} AND YEAR(m.release_date) >= 2022`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'kpop-hits-mot-thoi': { title: 'K-Pop Hits Một Thời', subtitle: 'Thanh xuân cùng những huyền thoại K-Pop', where: genreExists(['K-Pop']), order: 'm.release_date ASC, favorite_count DESC', limit: 35 },
  'xap-xinh-sap-san': { title: 'Xập Xình Sập Sàn', subtitle: 'Nhạc sôi động khuấy đảo mọi cuộc vui', where: `m.mood_label = 'ENERGETIC' OR ${genreExists(['EDM / Dance'])}`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'va-vao-giai-dieu': { title: 'Va Vào Giai Điệu', subtitle: 'Rap & R&B cuốn hút từng nhịp beat', where: genreExists(['Hip-Hop / Rap', 'R&B']), order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'thanh-xuan-8x-9x': { title: 'Thanh Xuân 8x 9x', subtitle: 'Ký ức ngọt ngào cùng nhạc Việt & Quốc tế xưa', where: `YEAR(m.release_date) <= 2019`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'remix-cang-nhat': { title: 'Remix Căng Nhất', subtitle: 'Những bản remix bass căng cực cháy', where: `${titleLike(['remix', 'mix'])} OR ${genreExists(['EDM / Dance'])}`, order: 'm.play_count DESC', limit: 35 },

  // Quốc Tế Nổi Bật & Hit Cũ Mãi Đỉnh (Ảnh 8)
  'nhac-trung-hot-douyin': { title: 'Nhạc Trung HOT Douyin, TikTok', subtitle: 'Tuyển tập nhạc Hoa triệu view trên Douyin', where: genreExists(['C-Pop']), order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'nhac-trung-hay-nhat-2026': { title: 'Nhạc Trung Hay Nhất 2026', subtitle: 'C-Pop mới và nổi bật nhất', where: genreExists(['C-Pop']), order: 'm.release_date DESC, favorite_count DESC', limit: 35 },
  'quoc-te-thinh-hanh': { title: 'Quốc Tế Thịnh Hành', subtitle: 'Hit US-UK, K-Pop, J-Pop đang dẫn đầu toàn cầu', where: genreExists(['Pop', 'K-Pop', 'J-Pop', 'C-Pop']), order: 'favorite_count DESC, m.play_count DESC', limit: 40 },
  'global-new-music': { title: 'Global New Music', subtitle: 'Âm nhạc quốc tế mới phát hành', where: genreExists(['Pop', 'K-Pop', 'J-Pop']), order: 'm.release_date DESC, m.id DESC', limit: 40 },
  'kpop-hot-hits': { title: 'K-Pop Hot Hits', subtitle: 'Tuyển chọn hit K-Pop gây nghiện nhất', where: genreExists(['K-Pop']), order: 'favorite_count DESC, m.play_count DESC', limit: 40 },
  'jpop-top-200': { title: 'J-Pop Top 200 Spotify', subtitle: 'Những ca khúc đứng đầu bảng xếp hạng Spotify Nhật Bản', where: genreExists(['J-Pop']), order: 'favorite_count DESC, m.play_count DESC', limit: 60 },
  'au-my-hot-tiktok': { title: 'Nhạc Âu Mỹ HOT TikTok', subtitle: 'Những bản Pop US-UK viral nhất', where: genreExists(['Pop']), order: 'm.play_count DESC, favorite_count DESC', limit: 40 },

  'nhac-viet-2010s': { title: 'Nhạc Việt Những Năm 2010', subtitle: 'Ký ức V-Pop giai đoạn 2010 – 2019', where: `${genreExists(['V-Pop', 'Ballad'])} AND YEAR(m.release_date) BETWEEN 2010 AND 2019`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  '2010s-hits': { title: '2010s Hits', subtitle: 'Những bản hit quốc tế làm mưa làm gió thập niên 2010', where: `${genreExists(['Pop', 'K-Pop', 'J-Pop'])} AND YEAR(m.release_date) BETWEEN 2010 AND 2019`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'nhac-tieng-anh-hay-nhat': { title: 'Nhạc Tiếng Anh Hay Nhất Mọi Thời Đại', subtitle: 'Tuyển tập US-UK bất hủ ai cũng yêu thích', where: genreExists(['Pop', 'Rock', 'R&B']), order: 'favorite_count DESC, m.play_count DESC', limit: 40 },
  'usuk-quoc-dan': { title: 'US-UK Những Bản Hit Quốc Dân', subtitle: 'Giai điệu Âu Mỹ quen thuộc nhất', where: artistLike(['taylor swift', 'ariana grande', 'ed sheeran', 'the weeknd', 'billie eilish', 'charlie puth', 'bruno mars', 'adele', 'justin bieber', 'dua lipa']), order: 'favorite_count DESC, m.play_count DESC', limit: 40 },
  'nhac-viet-replay-2023': { title: 'Nhạc Việt: Replay 2023', subtitle: 'Nhìn lại những bản hit V-Pop đình đám 2023', where: `${genreExists(['V-Pop', 'Ballad', 'Indie', 'Hip-Hop / Rap'])} AND YEAR(m.release_date) = 2023`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'kpop-gen-2': { title: 'K-Pop Gen 2 & 3', subtitle: 'Huyền thoại BIGBANG, BTS, BLACKPINK, TWICE', where: `${genreExists(['K-Pop'])}`, order: 'm.play_count DESC', limit: 35 },
  'kpop-hits-2010-2015': { title: 'K-Pop Hits 2010 - 2015', subtitle: 'Giai điệu vàng son của làn sóng Hallyu', where: `${genreExists(['K-Pop'])}`, order: 'm.release_date ASC', limit: 35 },
  'hit-viet-2010s': { title: 'Hit Việt 2010s', subtitle: 'Sơn Tùng M-TP, Bích Phương, Mỹ Tâm, Hoàng Thùy Linh...', where: `${artistLike(['sơn tùng', 'bích phương', 'mỹ tâm', 'hoàng thùy linh', 'hà anh tuấn', 'phan mạnh quỳnh', 'noo phước thịnh', 'bảo anh'])}`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },

  // Yêu & Chill (Ảnh 9)
  'nhu-thuoc-phim-buon': { title: 'Như Thước Phim Buồn Và Đẹp', subtitle: 'Những bản nhạc trầm lắng giàu chất điện ảnh', where: `m.mood_label = 'SAD_BALLAD'`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'khi-rapper-hat-tinh-ca': { title: 'Khi Rapper Hát Tình Ca', subtitle: 'Rap love dịu dàng và ngọt ngào', where: `${genreExists(['Hip-Hop / Rap'])}`, order: 'favorite_count DESC, m.play_count DESC', limit: 30 },
  'tinh-ca-gen-z': { title: 'Tình Ca Gen Z', subtitle: 'Lời yêu chân thành của thế hệ trẻ', where: `${genreExists(['V-Pop', 'Indie'])} AND (${titleLike(['yêu', 'em', 'anh', 'thích', 'tình', 'lúc đó'])})`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'yeu-em-nhu': { title: 'Yêu Em Như...', subtitle: 'Giai điệu ngọt ngào cho trái tim đang yêu', where: `${genreExists(['V-Pop', 'Ballad', 'Pop'])} AND m.mood_label = 'HAPPY_CHILL'`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'dung-nguoi-sai-thoi-diem': { title: 'Đúng Người Sai Thời Điểm', subtitle: 'Những khúc ca day dứt về một mối tình đã qua', where: `${genreExists(['Ballad'])} AND m.mood_label = 'SAD_BALLAD'`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'khong-yeu-em-thi-yeu-ai': { title: 'Không Yêu Em Thì Yêu Ai?', subtitle: 'Playlist thả thính siêu ngọt ngào', where: `${genreExists(['V-Pop', 'Pop'])}`, order: 'favorite_count DESC, m.id DESC', limit: 35 },
  'nghe-nhu-tinh-yeu': { title: 'Nghe Như Tình Yêu', subtitle: 'Cảm giác rung động qua từng giai điệu', where: `${genreExists(['Indie', 'R&B', 'Acoustic'])}`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
  'mot-dem-say': { title: 'Một Đêm Say', subtitle: 'Nhạc nghe một mình lúc đêm muộn', where: `${genreExists(['Indie', 'Ballad', 'R&B'])} AND m.mood_label IN ('SAD_BALLAD', 'FOCUS_ACOUSTIC')`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },

  // Extra topic-specific collections
  'nhac-tet-sum-vay': { title: 'Nhạc Tết Sum Vầy', subtitle: 'Giai điệu rộn ràng đón xuân sang', where: titleLike(['tết', 'xuân', 'năm mới', 'pháo hoa', 'chuyện cũ bỏ qua', 'đi để trở về', 'bao giờ lấy chồng']), order: 'favorite_count DESC, m.play_count DESC', limit: 30 },
  'bolero-tru-tinh': { title: 'Bolero Trữ Tình Tuyển Chọn', subtitle: 'Những bản Bolero đi cùng năm tháng', where: artistLike(['như quỳnh', 'quang lê', 'lệ quyên', 'đan nguyên']), order: 'favorite_count DESC, m.play_count DESC', limit: 30 },
  'nhac-lam-viec-tap-trung': { title: 'Nhạc Làm Việc & Tập Trung', subtitle: 'Piano, Acoustic và giai điệu nhẹ tăng năng suất', where: `${genreExists(['Classical / Piano', 'Acoustic'])} OR m.mood_label = 'FOCUS_ACOUSTIC'`, order: 'favorite_count DESC, m.play_count DESC', limit: 35 },
};

const TOPIC_DEFS = [
  {
    slug: 'remix',
    name: 'Remix',
    gradient: 'linear-gradient(135deg, #4b12e8 0%, #8b2cf5 100%)',
    collections: ['tiktok-remix-viet', 'top-50-nhac-remix', 'remix-cang-nhat', 'xap-xinh-sap-san', 'nhac-drill-cuc-cang', 'tiktok-trending', 'tu-tiktok-qua-day', 'gen-z-mix']
  },
  {
    slug: 'nhac-hoa',
    name: 'Nhạc Hoa',
    gradient: 'linear-gradient(135deg, #b98b63 0%, #e7d0b8 100%)',
    collections: ['nhac-trung-hot-douyin', 'top-50-nhac-hoa', 'top-100-nhac-hoa', 'top-cpop-2026', 'nhac-trung-hay-nhat-2026', 'quoc-te-thinh-hanh']
  },
  {
    slug: 'tet',
    name: 'Tết',
    gradient: 'linear-gradient(135deg, #f37352 0%, #f9a585 100%)',
    collections: ['nhac-tet-sum-vay', 'nhung-ngay-cuoi-nam', 'ban-sac-viet', 'hit-viet-quoc-dan', 'vpop-thinh-hanh', 'hoi-uc-8x-9x']
  },
  {
    slug: 'tiktok',
    name: 'TikTok',
    gradient: 'linear-gradient(135deg, #09090d 0%, #1d1f2a 100%)',
    collections: ['tiktok-trending', 'tu-tiktok-qua-day', 'tiktok-remix-viet', 'au-my-hot-tiktok', 'nhac-trung-hot-douyin', 'gen-gi-gen-z', 'top-thinh-hanh-2026', 'anh-trai-say-hi']
  },
  {
    slug: 'bolero',
    name: 'Bolero',
    gradient: 'linear-gradient(135deg, #1b178a 0%, #3f38cc 100%)',
    collections: ['bolero-tru-tinh', 'top-100-tru-tinh', 'hoi-uc-8x-9x', 'thanh-xuan-8x-9x', 'ballad-viet', 'nhac-phim-viet']
  },
  {
    slug: 'lam-viec',
    name: 'Làm Việc',
    gradient: 'linear-gradient(135deg, #6d6f6a 0%, #c6c7c0 100%)',
    collections: ['nhac-lam-viec-tap-trung', 'la-ca-ca-phe', 'chi-muon-chill', 'that-tinh-that-chill', 'mua-dong-khong-lanh', 'mot-dem-say']
  },
  {
    slug: 'chill-out',
    name: 'Chill Out',
    gradient: 'linear-gradient(135deg, #986d52 0%, #d3b292 100%)',
    collections: ['chi-muon-chill', 'that-tinh-that-chill', 'la-ca-ca-phe', 'nghe-nhu-tinh-yeu', 'mot-dem-say', 'mua-dong-khong-lanh', 'nhac-lam-viec-tap-trung', 'yeu-em-nhu']
  },
  {
    slug: 'nhac-tre',
    name: 'Nhạc Trẻ',
    gradient: 'linear-gradient(135deg, #4b8d91 0%, #99b8bb 100%)',
    collections: ['top-50-nhac-viet', 'top-100-nhac-tre', 'vpop-thinh-hanh', 'hit-viet-quoc-dan', 'gen-gi-gen-z', 'anh-trai-say-hi', 'em-xinh-say-hi', 'ca-si-mat-na', 'vpop-ket-hop', 'vpop-live-stage', 'nhac-moi-trien-vong', 'tinh-ca-gen-z']
  },
  {
    slug: 'nhac-han',
    name: 'Nhạc Hàn',
    gradient: 'linear-gradient(135deg, #4a4a50 0%, #7f8089 100%)',
    collections: ['top-100-nhac-han', 'top-kpop-2026', 'kpop-hot-hits', 'kpop-hits-mot-thoi', 'kpop-gen-2', 'kpop-hits-2010-2015', 'quoc-te-thinh-hanh', 'global-new-music']
  },
  {
    slug: 'pop-ballad',
    name: 'Pop Ballad',
    gradient: 'linear-gradient(135deg, #c97b63 0%, #e9b79f 100%)',
    collections: ['ballad-viet', 'nhu-thuoc-phim-buon', 'dung-nguoi-sai-thoi-diem', 'tinh-tang', 'nhac-phim-viet', 'ca-si-mat-na', 'mua-dong-khong-lanh', 'mot-dem-say']
  },
  {
    slug: 'pop',
    name: 'Pop',
    gradient: 'linear-gradient(135deg, #8f84e3 0%, #e5b8d4 100%)',
    collections: ['top-100-pop-usuk', 'top-usuk-2026', 'usuk-quoc-dan', 'nhac-tieng-anh-hay-nhat', 'au-my-hot-tiktok', '2010s-hits', 'nhac-au-my-8x-9x', 'global-new-music']
  },
  {
    slug: 'buon',
    name: 'Buồn',
    gradient: 'linear-gradient(135deg, #5e2204 0%, #a54e1d 100%)',
    collections: ['nhu-thuoc-phim-buon', 'dung-nguoi-sai-thoi-diem', 'ballad-viet', 'mot-dem-say', 'nhung-ngay-cuoi-nam', 'mua-dong-khong-lanh']
  },
  {
    slug: 'j-pop',
    name: 'J-Pop',
    gradient: 'linear-gradient(135deg, #d91b7a 0%, #ff7eb3 100%)',
    collections: ['jpop-top-200', 'top-jpop-2026', 'top-50-jpop-quoc-te', 'quoc-te-thinh-hanh', 'global-new-music', '2010s-hits']
  }
];

async function buildCollectionSummary(slug, sampleOffset = 0) {
  const def = COLLECTION_DEFS[slug];
  if (!def) return null;
  const rows = await queryTracks(def.where, def.order, 6);
  const picked = rows[sampleOffset % Math.max(rows.length, 1)] || rows[0] || null;
  const artistNames = [];
  for (const r of rows) {
    for (const n of String(r.artist_names || '').split('||').filter(Boolean)) {
      if (!artistNames.includes(n)) artistNames.push(n);
      if (artistNames.length >= 3) break;
    }
    if (artistNames.length >= 3) break;
  }
  return {
    slug,
    title: def.title,
    subtitle: artistNames.join(', ') || def.subtitle || 'K-Square Curated',
    description: def.subtitle || '',
    coverUrl: picked?.cover_url || '/album.svg',
    previewTrackIds: rows.map((r) => Number(r.id)),
    trackCount: def.limit || rows.length
  };
}

let sectionsCache = null;
let sectionsCacheAt = 0;
const CACHE_TTL_MS = 5 * 60 * 1000;

router.get('/discover/sections', async (req, res, next) => {
  try {
    const forceRefresh = req.query.refresh === '1';
    if (!forceRefresh && sectionsCache && Date.now() - sectionsCacheAt < CACHE_TTL_MS) {
      return res.json({ data: sectionsCache });
    }

    // 1. Banners
    const bannerSlugs = ['tiktok-trending', 'nhung-ngay-cuoi-nam', 'jpop-top-200', 'anh-trai-say-hi'];
    const banners = (await Promise.all(bannerSlugs.map((s, idx) => buildCollectionSummary(s, idx)))).filter(Boolean);

    // 2. Topics (with representative cover images)
    const topics = await Promise.all(
      TOPIC_DEFS.map(async (topic, idx) => {
        const primarySlug = topic.collections[0];
        const summary = await buildCollectionSummary(primarySlug, idx);
        return {
          slug: topic.slug,
          name: topic.name,
          gradient: topic.gradient,
          coverUrl: summary?.coverUrl || '/album.svg',
          collectionCount: topic.collections.length
        };
      })
    );

    // 3. Charts (5 columns, top 5 tracks each)
    const chartSlugs = [
      'top-50-thinh-hanh',
      'top-50-nhac-viet',
      'top-50-nhac-hoa',
      'top-50-nhac-remix',
      'top-50-jpop-quoc-te'
    ];
    const charts = await Promise.all(
      chartSlugs.map(async (slug) => {
        const def = COLLECTION_DEFS[slug];
        const tracks = await queryTracks(def.where, def.order, 5);
        return {
          slug,
          title: def.title,
          gradient: def.gradient,
          tracks
        };
      })
    );

    // 4. Trending Artists (7 portrait cards + their top track!)
    const [artistRows] = await pool.execute(`
      SELECT a.id, a.name, a.slug, a.image_url AS avatarUrl, a.cover_url AS coverUrl,
             COUNT(DISTINCT ma.media_item_id) AS songCount,
             COALESCE(SUM(uf_cnt.favs), 0) AS totalLikes
      FROM artists a
      JOIN media_artists ma ON ma.artist_id = a.id
      JOIN media_items m ON m.id = ma.media_item_id AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'
      LEFT JOIN (
        SELECT media_item_id, COUNT(*) AS favs FROM user_favorites GROUP BY media_item_id
      ) uf_cnt ON uf_cnt.media_item_id = m.id
      WHERE a.status = 'ACTIVE' AND a.image_url IS NOT NULL
      GROUP BY a.id
      HAVING songCount >= 3
      ORDER BY totalLikes DESC, songCount DESC
      LIMIT 7
    `);

    const trendingArtists = await Promise.all(
      artistRows.map(async (ar) => {
        const [topTrackRows] = await pool.execute(
          `SELECT ${MEDIA_SELECT}
           FROM media_items m
           JOIN media_artists ma_f ON ma_f.media_item_id = m.id AND ma_f.artist_id = ?
           WHERE ${BASE_WHERE}
           ORDER BY favorite_count DESC, m.play_count DESC
           LIMIT 1`,
          [ar.id]
        );
        return {
          id: Number(ar.id),
          name: ar.name,
          avatarUrl: ar.avatarUrl || `/api/media/artists/${ar.id}/avatar`,
          coverUrl: ar.coverUrl || ar.avatarUrl || `/api/media/artists/${ar.id}/avatar`,
          followerCount: Number(ar.totalLikes || 0) * 18 + Number(ar.songCount || 1) * 320,
          topTrack: topTrackRows[0] || null
        };
      })
    );

    // Helper for card rows
    const buildRow = (slugs) => Promise.all(slugs.map((s, idx) => buildCollectionSummary(s, idx))).then((arr) => arr.filter(Boolean));

    const [
      replay2026,
      vietUniverse,
      moodToday,
      top100,
      mostLoved,
      vipLossless,
      international,
      classicHits,
      loveAndChill
    ] = await Promise.all([
      buildRow(['nghe-si-xuat-sac-2026', 'top-thinh-hanh-2026', 'top-vpop-2026', 'top-cpop-2026', 'ket-hop-an-tuong-2026', 'top-kpop-2026', 'top-usuk-2026', 'top-jpop-2026']),
      buildRow(['hit-viet-quoc-dan', 'vpop-thinh-hanh', 'gen-gi-gen-z', 'ballad-viet', 'nhac-moi-trien-vong', 'ban-sac-viet', 'vpop-ket-hop', 'vpop-live-stage']),
      buildRow(['nhac-drill-cuc-cang', 'hoi-uc-8x-9x', 'that-tinh-that-chill', 'tu-tiktok-qua-day', 'chi-muon-chill', 'tinh-tang', 'la-ca-ca-phe', 'mua-dong-khong-lanh']),
      buildRow(['top-100-nhac-hoa', 'top-100-rap-viet', 'top-100-pop-usuk', 'top-100-tru-tinh', 'top-100-nhac-han', 'top-100-nhac-tre']),
      buildRow(['tiktok-trending', 'anh-trai-say-hi', 'ca-si-mat-na', 'em-xinh-say-hi', 'nhac-moi-tuan-nay', 'new-vibes', 'nhac-phim-viet', 'tiktok-remix-viet']),
      buildRow(['nghe-di-nghe-lai', 'nhac-au-my-8x-9x', 'gen-z-mix', 'kpop-hits-mot-thoi', 'xap-xinh-sap-san', 'va-vao-giai-dieu', 'thanh-xuan-8x-9x', 'remix-cang-nhat']),
      buildRow(['nhac-trung-hot-douyin', 'nhac-trung-hay-nhat-2026', 'quoc-te-thinh-hanh', 'global-new-music', 'nhac-au-my-8x-9x', 'kpop-hot-hits', 'jpop-top-200', 'au-my-hot-tiktok']),
      buildRow(['nhac-viet-2010s', '2010s-hits', 'nhac-tieng-anh-hay-nhat', 'usuk-quoc-dan', 'nhac-viet-replay-2023', 'kpop-gen-2', 'kpop-hits-2010-2015', 'hit-viet-2010s']),
      buildRow(['nhu-thuoc-phim-buon', 'khi-rapper-hat-tinh-ca', 'tinh-ca-gen-z', 'yeu-em-nhu', 'dung-nguoi-sai-thoi-diem', 'khong-yeu-em-thi-yeu-ai', 'nghe-nhu-tinh-yeu', 'mot-dem-say'])
    ]);

    // 5. Quick Mixes (Ảnh 5 dưới — 14 instant-shuffle cards)
    const quickMixSpec = [
      ['mix-gen-z-hits', 'Gen Z Hits', 'linear-gradient(135deg, #273238 0%, #3d4e56 100%)'],
      ['mix-tiktok', 'TikTok Thịnh Hành', 'linear-gradient(135deg, #0b7a75 0%, #17b3a8 100%)'],
      ['mix-kpop', 'K-Pop', 'linear-gradient(135deg, #9d7310 0%, #d4a31e 100%)'],
      ['mix-nhac-trung', 'Nhạc Trung', 'linear-gradient(135deg, #0c335c 0%, #1a5b9c 100%)'],
      ['mix-ngu-ngon', 'Ngủ Ngon', 'linear-gradient(135deg, #8b7157 0%, #bba084 100%)'],
      ['mix-chill', 'Chill', 'linear-gradient(135deg, #2a4f7c 0%, #487bb8 100%)'],
      ['mix-edm-phonk', 'Nhạc EDM/Phonk', 'linear-gradient(135deg, #62226e 0%, #9a3ba8 100%)'],
      ['mix-vpop', 'V-Pop Thịnh Hành', 'linear-gradient(135deg, #545e52 0%, #869682 100%)'],
      ['mix-remix-viet', 'Remix Việt', 'linear-gradient(135deg, #9e1b7c 0%, #e037b0 100%)'],
      ['mix-au-my', 'Nhạc Âu Mỹ', 'linear-gradient(135deg, #96261d 0%, #d64538 100%)'],
      ['mix-hiphop-viet', 'Hip-Hop Việt', 'linear-gradient(135deg, #4f4134 0%, #7d6754 100%)'],
      ['mix-tru-tinh', 'Trữ Tình', 'linear-gradient(135deg, #4f2c40 0%, #804868 100%)'],
      ['mix-yeu', 'Yêu', 'linear-gradient(135deg, #5e7a9e 0%, #8da9cc 100%)'],
      ['mix-nhac-buon', 'Nhạc Buồn', 'linear-gradient(135deg, #1b3a63 0%, #315e96 100%)']
    ];
    const quickMixes = await Promise.all(
      quickMixSpec.map(async ([slug, title, gradient], idx) => {
        const s = await buildCollectionSummary(slug, idx);
        return {
          slug,
          title,
          gradient,
          coverUrl: s?.coverUrl || '/album.svg'
        };
      })
    );

    // 6. Single Mới Phát Hành (15 newest tracks, 3x5 grid)
    const newSingles = await queryTracks('', 'm.release_date DESC, m.id DESC', 15);

    // 7. Album Hot (8 real top albums from albums table)
    const [hotAlbumRows] = await pool.execute(`
      SELECT al.id, al.title, al.slug, al.cover_url AS coverUrl, al.release_date AS releaseDate,
             (SELECT COUNT(*) FROM album_favorites af WHERE af.album_id = al.id) AS favoriteCount,
             COUNT(DISTINCT m.id) AS trackCount,
             GROUP_CONCAT(DISTINCT a.id ORDER BY aa.position) AS artistIds,
             GROUP_CONCAT(DISTINCT a.name ORDER BY aa.position SEPARATOR '||') AS artistNames
      FROM albums al
      LEFT JOIN album_artists aa ON aa.album_id = al.id
      LEFT JOIN artists a ON a.id = aa.artist_id
      LEFT JOIN media_items m ON m.album_id = al.id AND m.status = 'ACTIVE' AND m.visibility = 'PUBLIC'
      WHERE al.status = 'ACTIVE'
      GROUP BY al.id
      HAVING trackCount >= 4
      ORDER BY favoriteCount DESC, trackCount DESC
      LIMIT 8
    `);
    const hotAlbums = hotAlbumRows.map((row) => {
      const ids = String(row.artistIds || '').split(',').filter(Boolean);
      const names = String(row.artistNames || '').split('||').filter(Boolean);
      return {
        id: Number(row.id),
        title: row.title,
        coverUrl: row.coverUrl || `/api/media/albums/${row.id}/cover`,
        releaseDate: row.releaseDate,
        trackCount: Number(row.trackCount || 0),
        favoriteCount: Number(row.favoriteCount || 0),
        artists: ids.map((aid, i) => ({ id: Number(aid), name: names[i] || '' }))
      };
    });

    const payload = {
      banners,
      topics,
      charts,
      replay2026,
      trendingArtists,
      vietUniverse,
      moodToday,
      top100,
      quickMixes,
      mostLoved,
      vipLossless,
      newSingles,
      hotAlbums,
      international,
      classicHits,
      loveAndChill
    };

    sectionsCache = payload;
    sectionsCacheAt = Date.now();
    res.json({ data: payload });
  } catch (error) {
    next(error);
  }
});

router.get('/discover/topics/:slug', async (req, res, next) => {
  try {
    const topic = TOPIC_DEFS.find((t) => t.slug === req.params.slug);
    if (!topic) {
      return res.status(404).json({ error: { code: 'TOPIC_NOT_FOUND', message: 'Không tìm thấy chủ đề' } });
    }
    const collections = (await Promise.all(
      topic.collections.map((s, idx) => buildCollectionSummary(s, idx))
    )).filter(Boolean);
    res.json({
      data: {
        slug: topic.slug,
        name: topic.name,
        gradient: topic.gradient,
        collections
      }
    });
  } catch (error) {
    next(error);
  }
});

router.get('/discover/collections/:slug', async (req, res, next) => {
  try {
    const def = COLLECTION_DEFS[req.params.slug];
    if (!def) {
      return res.status(404).json({ error: { code: 'COLLECTION_NOT_FOUND', message: 'Không tìm thấy danh sách phát' } });
    }
    const tracks = await queryTracks(def.where, def.order, def.limit || 40);
    res.json({
      data: {
        slug: req.params.slug,
        title: def.title,
        subtitle: def.subtitle || '',
        coverUrl: tracks[0]?.cover_url || '/album.svg',
        trackCount: tracks.length,
        tracks
      }
    });
  } catch (error) {
    next(error);
  }
});

module.exports = router;
