const crypto = require('crypto');
const userRepository = require('../repositories/user.repository');
const profileRepository = require('../repositories/profile.repository');
const avatarStorage = require('../clients/avatarStorage.client');
const { validateProfileUpdate, validateAvatar } = require('../validators/profile.validator');

function httpError(statusCode, message, code) {
  const error = new Error(message); error.statusCode = statusCode; error.code = code; return error;
}
async function roles(userId) { return userRepository.findRolesByUserId(userId); }
function dto(row, userRoles) {
  const hasAvatar = Boolean(row.avatar_object_key);
  return {
    id: Number(row.id), email: row.email,
    role: userRoles.includes('ADMIN') ? 'ADMIN' : userRoles.includes('PREMIUM') ? 'PREMIUM' : 'USER',
    roles: userRoles,
    status: row.status,
    emailVerifiedAt: row.email_verified_at,
    displayName: row.display_name ?? null,
    bio: row.bio || '',
    hasAvatar,
    avatarUrl: hasAvatar ? '/api/auth/profile/avatar' : null,
    createdAt: row.created_at || row.user_created_at,
    updatedAt: row.updated_at || row.user_created_at
  };
}
async function rowFor(userId) {
  const row = await profileRepository.findByUserId(userId);
  if (!row || row.status !== 'ACTIVE') throw httpError(404, 'User not found', 'USER_NOT_FOUND');
  return row;
}
async function getProfile(userId) {
  const row = await rowFor(userId);
  return dto(row, await roles(userId));
}
async function updateProfile(userId, payload) {
  await rowFor(userId);
  const row = await profileRepository.upsertProfile(userId, validateProfileUpdate(payload));
  return dto(row, await roles(userId));
}
async function uploadAvatar(userId, file) {
  const old = await rowFor(userId);
  const avatar = validateAvatar(file);
  const objectKey = `avatars/${userId}/${crypto.randomUUID()}.${avatar.extension}`;
  await avatarStorage.putObject(objectKey, file.buffer, avatar.mimeType);
  let updated;
  try {
    updated = await profileRepository.setAvatar(userId, {
      objectKey, mimeType: avatar.mimeType, size: avatar.size
    });
  } catch (error) {
    try { await avatarStorage.deleteObject(objectKey); } catch (_) {}
    throw error;
  }
  if (old.avatar_object_key && old.avatar_object_key !== objectKey) {
    try { await avatarStorage.deleteObject(old.avatar_object_key); }
    catch (_) { console.warn('[profile-avatar] Old avatar cleanup failed'); }
  }
  return dto(updated, await roles(userId));
}
async function avatar(userId) {
  const row = await rowFor(userId);
  if (!row.avatar_object_key) throw httpError(404, 'Avatar not found', 'AVATAR_NOT_FOUND');
  const [stream, stat] = await Promise.all([
    avatarStorage.getObject(row.avatar_object_key),
    avatarStorage.statObject(row.avatar_object_key)
  ]);
  if (!stream || !stat) throw httpError(404, 'Avatar not found', 'AVATAR_NOT_FOUND');
  return { stream, size: Number(stat.size), mimeType: row.avatar_mime_type };
}
async function deleteAvatar(userId) {
  const old = await rowFor(userId);
  const updated = await profileRepository.clearAvatar(userId);
  if (old.avatar_object_key) {
    try { await avatarStorage.deleteObject(old.avatar_object_key); }
    catch (_) { console.warn('[profile-avatar] Avatar cleanup failed'); }
  }
  return dto(updated, await roles(userId));
}
module.exports = { getProfile, updateProfile, uploadAvatar, avatar, deleteAvatar, internals: { dto } };
