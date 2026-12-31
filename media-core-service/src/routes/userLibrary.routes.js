const express = require('express');
const controller = require('../controllers/userLibrary.controller');

const router = express.Router();

router.get('/favorites/ids', controller.favoriteIds);
router.get('/favorites', controller.listFavorites);
router.get('/history/recent', controller.listRecentlyPlayed);
router.post('/history/recent', controller.recordPlayHistory);
router.get('/albums/favorites/ids', controller.favoriteAlbumIds);
router.post('/albums/:albumId/favorite', controller.favoriteAlbum);
router.delete('/albums/:albumId/favorite', controller.unfavoriteAlbum);
router.get('/artists/follows/ids', controller.followedArtistIds);
router.get('/artists/following', controller.listFollowedArtists);
router.post('/artists/:artistId/follow', controller.followArtist);
router.delete('/artists/:artistId/follow', controller.unfollowArtist);
router.post('/:mediaId/favorite', controller.favorite);
router.delete('/:mediaId/favorite', controller.unfavorite);

router.post('/playlists', controller.createPlaylist);
router.get('/playlists/me', controller.listMyPlaylists);
router.get('/playlists/saved/ids', controller.savedPlaylistIds);
router.get('/playlists/saved', controller.listSavedPlaylists);
router.post('/playlists/:playlistId/save', controller.savePlaylist);
router.delete('/playlists/:playlistId/save', controller.unsavePlaylist);
router.get('/playlists/:playlistId', controller.getPlaylist);
router.patch('/playlists/:playlistId', controller.updatePlaylist);
router.delete('/playlists/:playlistId', controller.deletePlaylist);
router.post('/playlists/:playlistId/items', controller.addPlaylistItem);
router.delete('/playlists/:playlistId/items/:mediaId', controller.removePlaylistItem);
router.patch('/playlists/:playlistId/items/reorder', controller.reorderPlaylist);

module.exports = router;
