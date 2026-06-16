const test=require('node:test');
const assert=require('node:assert/strict');

const repoPath=require.resolve('../src/repositories/artistAlbum.repository');
const servicePath=require.resolve('../src/services/artistAlbum.service');
const original=require(repoPath);
process.env.SEARCH_SYNC_ENABLED='false';

function load(overrides={}){
  require.cache[repoPath].exports={...original,...overrides};
  delete require.cache[servicePath];
  return require(servicePath);
}
test.after(()=>{require.cache[repoPath].exports=original;delete require.cache[servicePath];});

test('artist creation generates deterministic accent-insensitive collision-safe slug',async()=>{
  let created;
  const service=load({
    uniqueSlug:async(table,base)=>{assert.equal(table,'artists');assert.equal(base,'nghe-si-viet');return `${base}-2`;},
    createArtist:async(value)=>{created=value;return{id:1,...value};}
  });
  const artist=await service.createArtist({name:'Nghệ sĩ Việt',status:'ACTIVE'});
  assert.equal(artist.slug,'nghe-si-viet-2');
  assert.equal(created.status,'ACTIVE');
});

test('referenced artist deletion returns controlled conflict',async()=>{
  const service=load({findArtistAsset:async()=>({id:7}),artistReferenceCount:async()=>2});
  await assert.rejects(()=>service.deleteArtist(7),(error)=>error.statusCode===409&&error.code==='RESOURCE_IN_USE');
});

test('album creation validates artists and delegates transactional repository operation',async()=>{
  let payload;
  const service=load({
    uniqueSlug:async(_table,base)=>base,
    createAlbum:async(value)=>{payload=value;return{id:3,...value};}
  });
  await service.createAlbum({title:'Album Một',artistIds:[2],albumType:'ALBUM',status:'ACTIVE'});
  assert.deepEqual(payload.artistIds,[2]);
  assert.equal(payload.slug,'album-mot');
});

test('media artist replacement requires PRIMARY and rejects duplicate artist-role pairs',async()=>{
  const service=load({replaceMediaArtists:async()=>assert.fail('repository should not be called')});
  await assert.rejects(()=>service.replaceMediaArtists(1,{artists:[{artistId:2,role:'FEATURED'}]}),/PRIMARY/);
  await assert.rejects(()=>service.replaceMediaArtists(1,{artists:[
    {artistId:2,role:'PRIMARY'},{artistId:2,role:'PRIMARY'}
  ]}),/Duplicate/);
});

test('album reorder delegates an exact validated list and repository owns transaction',async()=>{
  let received;
  const service=load({
    findAlbum:async()=>({id:4}),
    reorderTracks:async(albumId,tracks)=>{received={albumId,tracks};}
  });
  await service.reorderTracks(4,{tracks:[
    {mediaId:12,discNumber:1,trackNumber:1},
    {mediaId:8,discNumber:1,trackNumber:2}
  ]});
  assert.deepEqual(received,{albumId:4,tracks:[
    {mediaId:12,discNumber:1,trackNumber:1},
    {mediaId:8,discNumber:1,trackNumber:2}
  ]});
});

test('public list keeps pagination shape and empty catalog behavior',async()=>{
  const service=load({listArtists:async()=>({rows:[],total:0})});
  assert.deepEqual(await service.listArtists({page:'1',limit:'20'}),{
    items:[],pagination:{page:1,limit:20,total:0,totalPages:0}
  });
});

test('popular artists and albums expose real snapshot scores with deterministic ranks',async()=>{
  const service=load({
    popularArtists:async()=>[
      {id:2,name:'Artist B',score:'20'},{id:1,name:'Artist A',score:'10'}
    ],
    popularAlbums:async()=>[
      {id:3,title:'Album C',score:'30'}
    ]
  });
  const artists=await service.popularArtists({window:'7d',limit:'2'});
  const albums=await service.popularAlbums({window:'popular',limit:'1'});
  assert.deepEqual(artists.items.map((item)=>[item.id,item.score,item.rank]),[[2,20,1],[1,10,2]]);
  assert.deepEqual(albums.items.map((item)=>[item.id,item.score,item.rank]),[[3,30,1]]);
});
