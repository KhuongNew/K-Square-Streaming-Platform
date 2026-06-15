const test = require('node:test');
const assert = require('node:assert/strict');

const profileRepo = require('../src/repositories/profile.repository');
const userRepo = require('../src/repositories/user.repository');
const storage = require('../src/clients/avatarStorage.client');
const service = require('../src/services/profile.service');
const routes = require('../src/routes/auth.routes');

const originals = {
  findByUserId: profileRepo.findByUserId,
  upsertProfile: profileRepo.upsertProfile,
  setAvatar: profileRepo.setAvatar,
  clearAvatar: profileRepo.clearAvatar,
  findRolesByUserId: userRepo.findRolesByUserId,
  putObject: storage.putObject,
  getObject: storage.getObject,
  statObject: storage.statObject,
  deleteObject: storage.deleteObject
};
test.afterEach(() => {
  Object.assign(profileRepo, {
    findByUserId: originals.findByUserId,
    upsertProfile: originals.upsertProfile,
    setAvatar: originals.setAvatar,
    clearAvatar: originals.clearAvatar
  });
  userRepo.findRolesByUserId = originals.findRolesByUserId;
  Object.assign(storage, {
    putObject: originals.putObject,
    getObject: originals.getObject,
    statObject: originals.statObject,
    deleteObject: originals.deleteObject
  });
});

function row(overrides = {}) {
  return {
    id: 7, email: 'user@example.test', status: 'ACTIVE',
    user_created_at: '2026-06-15T00:00:00.000Z',
    display_name: null, bio: null, avatar_object_key: null,
    avatar_mime_type: null, avatar_size_bytes: null,
    created_at: null, updated_at: null, ...overrides
  };
}
function jpeg() {
  return { buffer: Buffer.from([0xff,0xd8,0xff,0x00]), size: 4, mimetype: 'image/jpeg' };
}

test('all profile routes require authentication', () => {
  for (const [method,path] of [
    ['get','/profile'],['patch','/profile'],['post','/profile/avatar'],
    ['get','/profile/avatar'],['delete','/profile/avatar']
  ]) {
    const layer=routes.stack.find((candidate)=>candidate.route?.path===path&&candidate.route.methods[method]);
    assert.ok(layer);
    assert.ok(layer.route.stack.length >= 2);
  }
});

test('existing user without profile receives lazy defaults', async () => {
  profileRepo.findByUserId=async()=>row();
  userRepo.findRolesByUserId=async()=>['USER'];
  const result=await service.getProfile(7);
  assert.equal(result.displayName,null);
  assert.equal(result.bio,'');
  assert.equal(result.hasAvatar,false);
  assert.equal(result.avatarUrl,null);
});

test('partial profile update preserves omitted fields and rejects protected fields', async () => {
  profileRepo.findByUserId=async()=>row({bio:'old'});
  profileRepo.upsertProfile=async(userId,values)=>{
    assert.equal(userId,7);
    assert.deepEqual(values,{display_name:'Khuong'});
    return row({display_name:'Khuong',bio:'old'});
  };
  userRepo.findRolesByUserId=async()=>['USER'];
  const updated=await service.updateProfile(7,{displayName:'  Khuong  '});
  assert.equal(updated.bio,'old');
  await assert.rejects(()=>service.updateProfile(7,{email:'other@example.test'}),/Unsupported/);
});

test('JPEG PNG and WebP signatures are accepted while mismatches are rejected', () => {
  const {validateAvatar}=require('../src/validators/profile.validator');
  assert.equal(validateAvatar(jpeg()).mimeType,'image/jpeg');
  assert.equal(validateAvatar({buffer:Buffer.from([137,80,78,71,13,10,26,10]),size:8,mimetype:'image/png'}).mimeType,'image/png');
  assert.equal(validateAvatar({buffer:Buffer.from('RIFF0000WEBP'),size:12,mimetype:'image/webp'}).mimeType,'image/webp');
  assert.throws(()=>validateAvatar({buffer:Buffer.from('GIF89a'),size:6,mimetype:'image/gif'}),/JPEG, PNG, or WebP/);
  assert.throws(()=>validateAvatar({...jpeg(),mimetype:'image/png'}),/does not match/);
  assert.throws(()=>validateAvatar({...jpeg(),size:2097153}),(error)=>error.code==='AVATAR_TOO_LARGE');
});

test('successful replacement stores new metadata before deleting old object', async () => {
  const events=[];
  profileRepo.findByUserId=async()=>row({avatar_object_key:'avatars/7/old.jpg'});
  storage.putObject=async(key)=>events.push(['put',key]);
  profileRepo.setAvatar=async(_id,avatar)=>{events.push(['db',avatar.objectKey]);return row({avatar_object_key:avatar.objectKey,avatar_mime_type:'image/jpeg',avatar_size_bytes:4});};
  storage.deleteObject=async(key)=>events.push(['delete',key]);
  userRepo.findRolesByUserId=async()=>['USER'];
  const result=await service.uploadAvatar(7,jpeg());
  assert.equal(result.hasAvatar,true);
  assert.deepEqual(events.map((event)=>event[0]),['put','db','delete']);
  assert.equal(events[2][1],'avatars/7/old.jpg');
});

test('database failure removes new object and preserves old metadata', async () => {
  const deleted=[];
  profileRepo.findByUserId=async()=>row({avatar_object_key:'avatars/7/old.jpg'});
  storage.putObject=async()=>{};
  profileRepo.setAvatar=async()=>{throw new Error('database failed');};
  storage.deleteObject=async(key)=>deleted.push(key);
  await assert.rejects(()=>service.uploadAvatar(7,jpeg()),/database failed/);
  assert.equal(deleted.length,1);
  assert.notEqual(deleted[0],'avatars/7/old.jpg');
});

test('avatar deletion clears metadata and is idempotent', async () => {
  let current=row({avatar_object_key:'avatars/7/old.jpg'});
  profileRepo.findByUserId=async()=>current;
  profileRepo.clearAvatar=async()=>{current=row();return current;};
  const deleted=[];
  storage.deleteObject=async(key)=>deleted.push(key);
  userRepo.findRolesByUserId=async()=>['USER'];
  assert.equal((await service.deleteAvatar(7)).hasAvatar,false);
  assert.equal((await service.deleteAvatar(7)).hasAvatar,false);
  assert.deepEqual(deleted,['avatars/7/old.jpg']);
});
