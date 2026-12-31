const service = require('../services/userLibrary.service');

function handler(action, statusCode = 200) {
  return async (req, res, next) => {
    try {
      const result = await action(req);
      res.status(statusCode).json({ data: result });
    } catch (error) {
      next(error);
    }
  };
}

module.exports = {
  favorite: handler((req) => service.favorite(req.params.mediaId, req.headers)),
  unfavorite: handler((req) => service.unfavorite(req.params.mediaId, req.headers)),
  favoriteAlbum: handler((req) => service.favoriteAlbum(req.params.albumId, req.headers)),
  unfavoriteAlbum: handler((req) => service.unfavoriteAlbum(req.params.albumId, req.headers)),
  favoriteAlbumIds: handler((req) => service.favoriteAlbumIds(req.headers)),
  followArtist: handler((req) => service.followArtist(req.params.artistId, req.headers)),
  unfollowArtist: handler((req) => service.unfollowArtist(req.params.artistId, req.headers)),
  followedArtistIds: handler((req) => service.followedArtistIds(req.headers)),
  listFollowedArtists: handler((req) => service.listFollowedArtists(req.query, req.headers)),
  savePlaylist: handler((req) => service.savePlaylist(req.params.playlistId, req.headers)),
  unsavePlaylist: handler((req) => service.unsavePlaylist(req.params.playlistId, req.headers)),
  savedPlaylistIds: handler((req) => service.savedPlaylistIds(req.headers)),
  listSavedPlaylists: handler((req) => service.listSavedPlaylists(req.query, req.headers)),
  listFavorites: handler((req) => service.listFavorites(req.query, req.headers)),
  listRecentlyPlayed: handler((req) => service.listRecentlyPlayed(req.query, req.headers)),
  recordPlayHistory: handler((req) => service.recordPlayHistory(req.body, req.headers), 201),
  favoriteIds: handler((req) => service.favoriteIds(req.headers)),
  createPlaylist: handler(
    (req) => service.createPlaylist(req.body, req.headers),
    201
  ),
  listMyPlaylists: handler((req) => service.listMyPlaylists(req.query, req.headers)),
  getPlaylist: handler((req) => service.getPlaylist(req.params.playlistId, req.headers)),
  updatePlaylist: handler(
    (req) => service.updatePlaylist(req.params.playlistId, req.body, req.headers)
  ),
  deletePlaylist: handler(
    (req) => service.deletePlaylist(req.params.playlistId, req.headers)
  ),
  addPlaylistItem: handler(
    (req) => service.addPlaylistItem(req.params.playlistId, req.body, req.headers),
    201
  ),
  removePlaylistItem: handler(
    (req) => service.removePlaylistItem(
      req.params.playlistId,
      req.params.mediaId,
      req.headers
    )
  ),
  reorderPlaylist: handler(
    (req) => service.reorderPlaylist(req.params.playlistId, req.body, req.headers)
  )
};
