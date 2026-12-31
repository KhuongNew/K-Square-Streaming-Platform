import apiClient, { cacheBustedApiUrl, resolveApiUrl } from './apiClient';

const dataOf = (response) => response.data.data;

export function mediaCover(item, fallbackSeed = 'media') {
  const version = item.coverUpdatedAt
    || item.cover_updated_at
    || item.updatedAt
    || item.updated_at
    || fallbackSeed;

  return cacheBustedApiUrl(
    item.cover_url
      || item.coverUrl
      || item.thumbnail_url
      || item.thumbnailUrl
      || item.image_url
      || item.imageUrl
      || item.image,
    version
  ) || '/album.svg';
}

export function artistLinks(item) {
  if (!item) return [];
  if (Array.isArray(item.artistLinks) && item.artistLinks.length) {
    return item.artistLinks.filter((a) => a && a.name);
  }
  if (Array.isArray(item.artists) && item.artists.length) {
    const mapped = item.artists
      .map((artist) => {
        if (typeof artist === 'string') return { id: null, name: artist.trim() };
        if (artist && artist.name) return { id: artist.id ? Number(artist.id) : null, name: String(artist.name).trim() };
        return null;
      })
      .filter((a) => a && a.name);
    if (mapped.length) return mapped;
  }
  const rawNames = item.artist_names || item.artistNames || '';
  const rawIds = item.artist_ids || item.artistIds || '';
  if (rawNames) {
    const sep = String(rawNames).includes('||') ? '||' : ',';
    const names = String(rawNames).split(sep).map((n) => n.trim()).filter(Boolean);
    const ids = String(rawIds).split(',').map((v) => Number(v.trim())).filter((n) => Number.isFinite(n) && n > 0);
    return names.map((name, idx) => ({ id: ids[idx] || null, name }));
  }
  if (item.artist && item.artist !== 'Unknown Artist') {
    return [{ id: item.artist_id ? Number(item.artist_id) : null, name: String(item.artist) }];
  }
  return [];
}

export function artistName(item) {
  const links = artistLinks(item);
  if (links.length) return links.map((a) => a.name).join(', ');
  return item.artist || 'Unknown Artist';
}

export function normalizeMediaItem(item) {
  const id = item.id || item.media_id || item.mediaId;
  const cover = mediaCover(item, id);
  const links = artistLinks(item);
  const streamPath = item.src
    || item.stream_url
    || item.streamUrl
    || item.playback_url
    || item.playbackUrl
    || (id ? `/api/media/${id}/stream` : null);

  return {
    ...item,
    id,
    title: item.title,
    artist: links.length ? links.map((a) => a.name).join(', ') : (item.artist || 'Unknown Artist'),
    artistLinks: links,
    cover,
    image: cover,
    thumbnail: cover,
    src: resolveApiUrl(streamPath),
    type: item.media_type || item.type || 'AUDIO',
    genre: item.genre || item.genre_names || 'General',
    isPremium: item.isPremium || item.access_tier === 'PREMIUM',
    duration: item.duration_seconds || item.duration || 0,
    views: item.play_count || 0,
    favoriteCount: Number(item.favorite_count ?? item.favoriteCount ?? 0)
  };
}

export function normalizeAlbum(item) {
  const links = artistLinks(item);
  const artists = links.map((a) => a.name);

  return {
    ...item,
    id: item.id,
    title: item.title,
    cover: mediaCover(item, `album-${item.id}`),
    type: item.albumType || item.album_type || 'ALBUM',
    releaseDate: item.releaseDate || item.release_date,
    trackCount: item.trackCount || item.track_count || 0,
    totalDuration: item.totalDuration || item.total_duration || 0,
    favoriteCount: Number(item.favoriteCount ?? item.favorite_count ?? 0),
    artists,
    artistLinks: links
  };
}

export function normalizeArtist(item) {
  const avatar = item.avatarUrl || item.avatar_url || item.image_url || item.imageUrl || item.image;
  const cover = item.coverUrl || item.cover_url || item.coverImageUrl || item.cover_image_url;
  const version = item.updatedAt || item.updated_at || item.id;
  return {
    ...item,
    id: item.id,
    name: item.name,
    avatarUrl: cacheBustedApiUrl(avatar, version) || '/default_user_image.svg',
    coverUrl: cacheBustedApiUrl(cover, version) || '/home.jpg',
    bio: item.bio || item.biography || '',
    mediaCount: Number(item.mediaCount ?? item.media_count ?? 0),
    albumCount: Number(item.albumCount ?? item.album_count ?? 0),
    followerCount: Number(item.followerCount ?? item.follower_count ?? 0)
  };
}

export async function listPublicMedia(params = {}) {
  const response = await apiClient.get('/api/media', { params });
  return dataOf(response);
}

export async function listPublicArtists(params = {}) {
  const response = await apiClient.get('/api/media/artists', { params });
  return dataOf(response);
}

export async function getPublicArtist(id) {
  const response = await apiClient.get(`/api/media/artists/${id}`);
  return dataOf(response).artist || dataOf(response);
}

export async function getPublicArtistMedia(id, params = {}) {
  const response = await apiClient.get(`/api/media/artists/${id}/media`, { params });
  const data = dataOf(response);
  return data.items || data.media || data;
}

export async function getPublicArtistAlbums(id, params = {}) {
  const response = await apiClient.get(`/api/media/artists/${id}/albums`, { params });
  const data = dataOf(response);
  return data.items || data.albums || data;
}

export async function listPublicAlbums(params = {}) {
  const response = await apiClient.get('/api/media/albums', { params });
  return dataOf(response);
}

export async function getPublicAlbum(id) {
  const response = await apiClient.get(`/api/media/albums/${id}`);
  return dataOf(response).album || dataOf(response);
}

export async function getPublicAlbumTracks(id) {
  const response = await apiClient.get(`/api/media/albums/${id}/tracks`);
  const data = dataOf(response);
  return data.tracks || data.items || data;
}

export async function getDiscoverSections() {
  const response = await apiClient.get('/api/media/discover/sections');
  return dataOf(response);
}

export async function getDiscoverTopic(slug) {
  const response = await apiClient.get(`/api/media/discover/topics/${encodeURIComponent(slug)}`);
  return dataOf(response);
}

export async function getDiscoverCollection(slug) {
  const response = await apiClient.get(`/api/media/discover/collections/${encodeURIComponent(slug)}`);
  return dataOf(response);
}
