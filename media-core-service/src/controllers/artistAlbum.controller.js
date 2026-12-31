const service=require('../services/artistAlbum.service');
const handler=(fn,status=200)=>(req,res,next)=>Promise.resolve(fn(req)).then((data)=>res.status(status).json({data})).catch(next);
function imageHandler(fn){return async(req,res,next)=>{try{const image=await fn(req);res.setHeader('Content-Type',image.mimeType);res.setHeader('Content-Length',String(image.size));res.setHeader('Cache-Control','public, max-age=86400');image.stream.on('error',(error)=>{if(!res.headersSent)next(error);else res.destroy(error);});image.stream.pipe(res);}catch(e){next(e);}};}
module.exports={
  listArtists:handler((r)=>service.listArtists(r.query)),getArtist:handler((r)=>service.getArtist(r.params.artistId)),
  artistMedia:handler((r)=>service.getArtistMedia(r.params.artistId)),artistAlbums:handler((r)=>service.getArtistAlbums(r.params.artistId,r.query)),
  listAlbums:handler((r)=>service.listAlbums(r.query)),getAlbum:handler((r)=>service.getAlbum(r.params.albumId)),
  albumTracks:handler((r)=>service.getAlbumTracks(r.params.albumId)),
  adminAlbumTracks:handler((r)=>service.getAdminAlbumTracks(r.params.albumId)),
  popularArtists:handler((r)=>service.popularArtists(r.query)),
  popularAlbums:handler((r)=>service.popularAlbums(r.query)),
  createArtist:handler((r)=>service.createArtist(r.body),201),updateArtist:handler((r)=>service.updateArtist(r.params.artistId,r.body)),
  deleteArtist:handler((r)=>service.deleteArtist(r.params.artistId)),createAlbum:handler((r)=>service.createAlbum(r.body),201),
  uploadArtistAvatar:handler((r)=>service.uploadArtistImage(r.params.artistId,'avatar',r.file),201),
  deleteArtistAvatar:handler((r)=>service.deleteArtistImage(r.params.artistId,'avatar')),
  getArtistAvatar:imageHandler((r)=>service.getArtistImage(r.params.artistId,'avatar')),
  uploadArtistCover:handler((r)=>service.uploadArtistImage(r.params.artistId,'cover',r.file),201),
  deleteArtistCover:handler((r)=>service.deleteArtistImage(r.params.artistId,'cover')),
  getArtistCover:imageHandler((r)=>service.getArtistImage(r.params.artistId,'cover')),
  updateAlbum:handler((r)=>service.updateAlbum(r.params.albumId,r.body)),deleteAlbum:handler((r)=>service.deleteAlbum(r.params.albumId)),
  uploadAlbumCover:handler((r)=>service.uploadAlbumCover(r.params.albumId,r.file),201),
  deleteAlbumCover:handler((r)=>service.deleteAlbumCover(r.params.albumId)),
  getAlbumCover:imageHandler((r)=>service.getAlbumCover(r.params.albumId)),
  replaceMediaArtists:handler((r)=>service.replaceMediaArtists(r.params.mediaId,r.body)),
  addTrack:handler((r)=>service.addTrack(r.params.albumId,r.body),201),removeTrack:handler((r)=>service.removeTrack(r.params.albumId,r.params.mediaId)),
  reorderTracks:handler((r)=>service.reorderTracks(r.params.albumId,r.body))
  ,reindexCatalog:handler(()=>service.reindexCatalog())
};
