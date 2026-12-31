const repo = require('../repositories/artistAlbum.repository');
const { slugify } = require('../utils/slug');
const searchSync=require('./searchSync.service');
const adminRepo=require('../repositories/admin.repository');
const fs = require('fs');
const { maxImageUploadBytes } = require('../config/storage');
const { getStorageProvider } = require('../storage/storageProvider.factory');
const { buildCatalogImageObjectKey } = require('../storage/objectKey');
const { putAndPersist } = require('../storage/persistedUpload');
const { inspectMediaFile } = require('../utils/mediaFileInspection');
const { StorageObjectNotFoundError } = require('../storage/storage.errors');

function error(message, statusCode=400, code='VALIDATION_ERROR'){const e=new Error(message);e.statusCode=statusCode;e.code=code;throw e;}
function id(value,name='id'){const n=Number(value);if(!Number.isSafeInteger(n)||n<1)error(`${name} must be a positive integer`);return n;}
function text(value,name,max,required=false){if(value===undefined)return undefined;if(value===null||String(value).trim()===''){if(required)error(`${name} is required`);return null;}const s=String(value).trim();if(s.length>max)error(`${name} must be at most ${max} characters`);return s;}
function enumValue(value,name,allowed,defaultValue){if(value===undefined&&defaultValue)return defaultValue;const v=String(value||'').toUpperCase();if(!allowed.includes(v))error(`${name} must be one of: ${allowed.join(', ')}`);return v;}
function paging(q){const page=q.page===undefined?1:Number(q.page);const limit=q.limit===undefined?20:Number(q.limit);if(!Number.isInteger(page)||page<1)error('page must be a positive integer');if(!Number.isInteger(limit)||limit<1||limit>100)error('limit must be between 1 and 100');return{page,limit};}
function pagination(rows,total,page,limit){return{items:rows,pagination:{page,limit,total,totalPages:Math.ceil(total/limit)}};}
async function required(entity){if(!entity)error('Catalog resource not found',404,'NOT_FOUND');return entity;}

async function listArtists(q){const p=paging(q);const sort=q.sort==='name'?'name':'popular';const r=await repo.listArtists({...p,query:text(q.query,'query',150),sort});return pagination(r.rows,r.total,p.page,p.limit);}
const getArtist=(artistId)=>required(repo.findArtist(id(artistId,'artistId')));
async function getArtistMedia(artistId){await getArtist(artistId);return repo.artistMedia(id(artistId));}
async function getArtistAlbums(artistId,q){await getArtist(artistId);const p=paging(q);const r=await repo.listAlbums({...p,artistId:id(artistId),sort:'newest',publicOnly:true});return pagination(r.rows,r.total,p.page,p.limit);}
async function listAlbums(q){const p=paging(q);const type=q.albumType?enumValue(q.albumType,'albumType',['SINGLE','EP','ALBUM','COMPILATION']):null;const sort=q.sort||'newest';if(!['newest','title'].includes(sort))error('sort must be newest or title');const r=await repo.listAlbums({...p,artistId:q.artistId?id(q.artistId,'artistId'):null,albumType:type,sort,publicOnly:true});return pagination(r.rows,r.total,p.page,p.limit);}
const getAlbum=(albumId)=>required(repo.findAlbum(id(albumId,'albumId')));
async function getAlbumTracks(albumId){await getAlbum(albumId);return repo.albumTracks(id(albumId));}
async function getAdminAlbumTracks(albumId){await required(repo.findAlbum(id(albumId,'albumId'),false));return repo.albumTracks(id(albumId),false);}

async function artistPayload(body,partial=false,current=null){if(!body||typeof body!=='object')error('Request body is required');const out={};if(!partial||body.name!==undefined)out.name=text(body.name,'name',150,true);for(const [k,max] of [['bio',2000],['avatarUrl',2048],['coverUrl',2048]])if(body[k]!==undefined)out[k]=text(body[k],k,max);if(body.status!==undefined||!partial)out.status=enumValue(body.status,'status',['DRAFT','ACTIVE','INACTIVE'],'DRAFT');if(out.name){const base=slugify(out.name);out.slug=await repo.uniqueSlug('artists',base,current&&current.id);}if(partial&&!Object.keys(out).length)error('At least one field is required');return out;}
async function createArtist(body){const entity=await repo.createArtist(await artistPayload(body));await searchSync.syncArtist(entity);return entity;}
async function syncRelatedMedia(resource,resourceId){for(const mediaId of await adminRepo.listRelatedMediaIds(resource,resourceId)){const media=await adminRepo.findMedia(mediaId);if(media)await searchSync.syncMedia(media);}}
async function updateArtist(artistId,body){const current=await required(repo.findArtist(id(artistId),false));const entity=await repo.updateArtist(current.id,await artistPayload(body,true,current));await searchSync.syncArtist(entity);await syncRelatedMedia('artists',entity.id);return entity;}
async function deleteArtist(artistId){const n=id(artistId);const current=await required(repo.findArtistAsset(n));if(await repo.artistReferenceCount(n))error('Artist is still referenced by media or albums',409,'RESOURCE_IN_USE');await repo.deleteArtist(n);const provider=getStorageProvider();await deleteStoredObject(provider,current.avatar_object_key);await deleteStoredObject(provider,current.cover_object_key);await searchSync.removeArtist(n);return{artistId:n,deleted:true};}

async function albumPayload(body,partial=false,current=null){if(!body||typeof body!=='object')error('Request body is required');const out={};if(!partial||body.title!==undefined)out.title=text(body.title,'title',200,true);for(const [k,max] of [['description',2000],['coverUrl',2048]])if(body[k]!==undefined)out[k]=text(body[k],k,max);if(body.releaseDate!==undefined){if(body.releaseDate!==null&&!/^\d{4}-\d{2}-\d{2}$/.test(body.releaseDate))error('releaseDate must use YYYY-MM-DD');out.releaseDate=body.releaseDate;}if(body.albumType!==undefined||!partial)out.albumType=enumValue(body.albumType,'albumType',['SINGLE','EP','ALBUM','COMPILATION'],'ALBUM');if(body.status!==undefined||!partial)out.status=enumValue(body.status,'status',['DRAFT','ACTIVE','INACTIVE'],'DRAFT');if(body.artistIds!==undefined||!partial){if(!Array.isArray(body.artistIds)||!body.artistIds.length)error('artistIds must be a non-empty array');out.artistIds=body.artistIds.map((v)=>id(v,'artistId'));if(new Set(out.artistIds).size!==out.artistIds.length)error('artistIds must not contain duplicates');}if(out.title)out.slug=await repo.uniqueSlug('albums',slugify(out.title),current&&current.id);if(partial&&!Object.keys(out).length)error('At least one field is required');return out;}
async function createAlbum(body){const entity=await repo.createAlbum(await albumPayload(body));await searchSync.syncAlbum(entity);await syncArtists((entity.artists||[]).map((a)=>a.id));return entity;}
async function updateAlbum(albumId,body){const current=await required(repo.findAlbum(id(albumId),false));const oldArtistIds=(current.artists||[]).map((a)=>Number(a.id));const entity=await repo.updateAlbum(current.id,await albumPayload(body,true,current));await searchSync.syncAlbum(entity);await syncArtists([...oldArtistIds,...(entity.artists||[]).map((a)=>Number(a.id))]);await syncRelatedMedia('albums',entity.id);return entity;}
async function deleteAlbum(albumId){const n=id(albumId);const current=await required(repo.findAlbum(n,false));const asset=await repo.findAlbumAsset(n);await repo.deleteAlbum(n);if(asset)await deleteStoredObject(getStorageProvider(),asset.cover_object_key);await searchSync.removeAlbum(n);await syncArtists((current.artists||[]).map((a)=>Number(a.id)));return{albumId:n,deleted:true};}

async function validateCatalogImage(file) {
  if (!file) error('Multipart field "file" is required',400,'UPLOAD_FILE_REQUIRED');
  const inspection = await inspectMediaFile(file.path);
  if (!inspection || inspection.category !== 'COVER_IMAGE') {
    error('Uploaded file content must be JPEG, PNG, or WebP',415,'UPLOAD_MIME_MISMATCH');
  }
  if (file.mimetype && file.mimetype !== inspection.mimeType) {
    error('Declared MIME type does not match uploaded file content',415,'UPLOAD_MIME_MISMATCH');
  }
  if (file.size > maxImageUploadBytes) {
    error('Image upload exceeds the configured size limit',413,'UPLOAD_TOO_LARGE');
  }
  return inspection;
}

async function removeTemp(path) {
  if (!path) return;
  await fs.promises.unlink(path).catch(() => {});
}

async function deleteStoredObject(provider, objectKey) {
  if (!objectKey) return;
  try { await provider.deleteObject(objectKey); }
  catch (_) { console.warn('[catalog-asset] Stored object cleanup failed'); }
}

function artistAssetColumns(row, assetType) {
  return assetType === 'avatar'
    ? {
      objectKey: row.avatar_object_key,
      mimeType: row.avatar_mime_type,
      size: row.avatar_size_bytes,
      url: row.image_url
    }
    : {
      objectKey: row.cover_object_key,
      mimeType: row.cover_mime_type,
      size: row.cover_size_bytes,
      url: row.cover_url
    };
}

function albumAssetColumns(row) {
  return {
    objectKey: row.cover_object_key,
    mimeType: row.cover_mime_type,
    size: row.cover_size_bytes,
    url: row.cover_url
  };
}

async function uploadArtistImage(artistId, assetType, file) {
  const artist = await required(repo.findArtistAsset(id(artistId,'artistId')));
  if (!['avatar','cover'].includes(assetType)) error('Unsupported artist image type');
  let inspection;
  try { inspection = await validateCatalogImage(file); }
  catch (e) { await removeTemp(file&&file.path); throw e; }
  const provider = getStorageProvider();
  const objectKey = buildCatalogImageObjectKey({
    entityType: 'artists',
    entityId: artist.id,
    assetType,
    extension: inspection.extension
  });
  const old = artistAssetColumns(artist, assetType);
  const url = `/api/media/artists/${artist.id}/${assetType}`;
  const entity = await putAndPersist({
    provider,
    sourcePath: file.path,
    objectKey,
    size: file.size,
    contentType: inspection.mimeType,
    persist: () => repo.updateArtistAsset(artist.id, assetType, {
      url,
      objectKey,
      mimeType: inspection.mimeType,
      size: file.size
    })
  });
  await deleteStoredObject(provider, old.objectKey);
  await searchSync.syncArtist(entity);
  await syncRelatedMedia('artists', entity.id);
  return entity;
}

async function deleteArtistImage(artistId, assetType) {
  const artist = await required(repo.findArtistAsset(id(artistId,'artistId')));
  if (!['avatar','cover'].includes(assetType)) error('Unsupported artist image type');
  const old = artistAssetColumns(artist, assetType);
  const entity = await repo.clearArtistAsset(artist.id, assetType);
  await deleteStoredObject(getStorageProvider(), old.objectKey);
  await searchSync.syncArtist(entity);
  await syncRelatedMedia('artists', entity.id);
  return entity;
}

async function getArtistImage(artistId, assetType) {
  const artist = await required(repo.findArtistAsset(id(artistId,'artistId')));
  if (artist.status !== 'ACTIVE') error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
  const asset = artistAssetColumns(artist, assetType);
  if (!asset.objectKey) error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
  try {
    const provider = getStorageProvider();
    const stat = await provider.statObject(asset.objectKey);
    const stream = await provider.getObjectStream(asset.objectKey);
    return { stream, size: Number(stat.size), mimeType: asset.mimeType || 'application/octet-stream' };
  } catch (e) {
    if (e instanceof StorageObjectNotFoundError) error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
    throw e;
  }
}

async function uploadAlbumCover(albumId, file) {
  const album = await required(repo.findAlbumAsset(id(albumId,'albumId')));
  let inspection;
  try { inspection = await validateCatalogImage(file); }
  catch (e) { await removeTemp(file&&file.path); throw e; }
  const provider = getStorageProvider();
  const objectKey = buildCatalogImageObjectKey({
    entityType: 'albums',
    entityId: album.id,
    assetType: 'cover',
    extension: inspection.extension
  });
  const old = albumAssetColumns(album);
  const url = `/api/media/albums/${album.id}/cover`;
  const entity = await putAndPersist({
    provider,
    sourcePath: file.path,
    objectKey,
    size: file.size,
    contentType: inspection.mimeType,
    persist: () => repo.updateAlbumAsset(album.id, {
      url,
      objectKey,
      mimeType: inspection.mimeType,
      size: file.size
    })
  });
  await deleteStoredObject(provider, old.objectKey);
  await searchSync.syncAlbum(entity);
  await syncArtists((entity.artists||[]).map((a)=>Number(a.id)));
  await syncRelatedMedia('albums', entity.id);
  return entity;
}

async function deleteAlbumCover(albumId) {
  const album = await required(repo.findAlbumAsset(id(albumId,'albumId')));
  const old = albumAssetColumns(album);
  const entity = await repo.clearAlbumAsset(album.id);
  await deleteStoredObject(getStorageProvider(), old.objectKey);
  await searchSync.syncAlbum(entity);
  await syncArtists((entity.artists||[]).map((a)=>Number(a.id)));
  await syncRelatedMedia('albums', entity.id);
  return entity;
}

async function getAlbumCover(albumId) {
  const album = await required(repo.findAlbumAsset(id(albumId,'albumId')));
  if (album.status !== 'ACTIVE') error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
  const asset = albumAssetColumns(album);
  if (!asset.objectKey) error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
  try {
    const provider = getStorageProvider();
    const stat = await provider.statObject(asset.objectKey);
    const stream = await provider.getObjectStream(asset.objectKey);
    return { stream, size: Number(stat.size), mimeType: asset.mimeType || 'application/octet-stream' };
  } catch (e) {
    if (e instanceof StorageObjectNotFoundError) error('Catalog image not found',404,'CATALOG_IMAGE_NOT_FOUND');
    throw e;
  }
}

async function syncArtists(ids){for(const artistId of [...new Set(ids)]){const artist=await repo.findArtist(artistId,false);if(artist)await searchSync.syncArtist(artist);}}
async function replaceMediaArtists(mediaId,body){if(!Array.isArray(body&&body.artists)||!body.artists.length)error('artists must be a non-empty array');const artists=body.artists.map((a,i)=>({artistId:id(a.artistId,'artistId'),role:enumValue(a.role,'role',['PRIMARY','FEATURED','COMPOSER']),position:a.position===undefined?i:Number(a.position)}));if(!artists.some((a)=>a.role==='PRIMARY'))error('At least one PRIMARY artist is required');if(new Set(artists.map((a)=>`${a.artistId}:${a.role}`)).size!==artists.length)error('Duplicate artist/role mapping');if(artists.some((a)=>!Number.isInteger(a.position)||a.position<0))error('position must be a non-negative integer');const mid=id(mediaId,'mediaId');const oldIds=await repo.mediaArtistIds(mid);await repo.replaceMediaArtists(mid,artists);await syncArtists([...oldIds,...artists.map((a)=>a.artistId)]);const media=await adminRepo.findMedia(mid);if(media)await searchSync.syncMedia(media);return{mediaId:mid,artists};}
function trackPayload(body){return{mediaId:id(body&&body.mediaId,'mediaId'),discNumber:body&&body.discNumber===undefined?1:id(body.discNumber,'discNumber'),trackNumber:id(body&&body.trackNumber,'trackNumber')};}
async function syncAlbum(id){const album=await repo.findAlbum(id,false);if(album)await searchSync.syncAlbum(album);}
async function addTrack(albumId,body){const album=await required(repo.findAlbum(id(albumId),false));const track=trackPayload(body);try{await repo.addTrack(album.id,track);}catch(e){if(e.code==='ER_DUP_ENTRY')error('Media or track position already exists in album',409,'DUPLICATE_RESOURCE');throw e;}await syncAlbum(album.id);return{albumId:album.id,...track};}
async function removeTrack(albumId,mediaId){const aid=id(albumId,'albumId');await required(repo.findAlbum(aid,false));if(!await repo.removeTrack(aid,id(mediaId,'mediaId')))error('Album track not found',404,'NOT_FOUND');await syncAlbum(aid);return{albumId:aid,mediaId:Number(mediaId),deleted:true};}
async function reorderTracks(albumId,body){const aid=id(albumId,'albumId');await required(repo.findAlbum(aid,false));if(!Array.isArray(body&&body.tracks))error('tracks must be an array');const tracks=body.tracks.map(trackPayload);await repo.reorderTracks(aid,tracks);await syncAlbum(aid);return{albumId:aid,tracks};}
function popularityQuery(query){const limit=query.limit===undefined?20:Number(query.limit);if(!Number.isInteger(limit)||limit<1||limit>50)error('limit must be between 1 and 50');const window=query.window===undefined?'popular':String(query.window).toLowerCase();if(!['popular','24h','7d','30d'].includes(window))error('window must be popular, 24h, 7d, or 30d');return{limit,window};}
async function popularArtists(query){const q=popularityQuery(query);return{strategy:q.window==='popular'?'POPULARITY_SNAPSHOT':'TRENDING_SNAPSHOT',window:q.window,items:(await repo.popularArtists(q.window,q.limit)).map((item,index)=>({...item,score:Number(item.score),rank:index+1}))};}
async function popularAlbums(query){const q=popularityQuery(query);return{strategy:q.window==='popular'?'POPULARITY_SNAPSHOT':'TRENDING_SNAPSHOT',window:q.window,items:(await repo.popularAlbums(q.window,q.limit)).map((item,index)=>({...item,score:Number(item.score),rank:index+1}))};}
async function reindexCatalog(){let artists=0,albums=0;const activeArtists=[];const activeAlbums=[];for(const row of await repo.allArtists()){const entity=await repo.findArtist(row.id,false);await searchSync.syncArtist(entity);if(entity.status==='ACTIVE')activeArtists.push(Number(entity.id));artists+=1;}for(const row of await repo.allAlbums()){const entity=await repo.findAlbum(row.id,false);await searchSync.syncAlbum(entity);if(entity.status==='ACTIVE')activeAlbums.push(Number(entity.id));albums+=1;}await searchSync.pruneCatalog('ARTIST',activeArtists);await searchSync.pruneCatalog('ALBUM',activeAlbums);return{artists,albums};}
module.exports={listArtists,getArtist,getArtistMedia,getArtistAlbums,listAlbums,getAlbum,getAlbumTracks,getAdminAlbumTracks,createArtist,updateArtist,deleteArtist,uploadArtistImage,deleteArtistImage,getArtistImage,createAlbum,updateAlbum,deleteAlbum,uploadAlbumCover,deleteAlbumCover,getAlbumCover,replaceMediaArtists,addTrack,removeTrack,reorderTracks,popularArtists,popularAlbums,reindexCatalog};
