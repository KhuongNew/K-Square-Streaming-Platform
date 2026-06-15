const service = require('../services/profile.service');

async function get(req,res,next){try{res.json({data:{profile:await service.getProfile(req.user.sub)}});}catch(e){next(e);}}
async function update(req,res,next){try{res.json({data:{profile:await service.updateProfile(req.user.sub,req.body)}});}catch(e){next(e);}}
async function uploadAvatar(req,res,next){try{res.json({data:{profile:await service.uploadAvatar(req.user.sub,req.file)}});}catch(e){next(e);}}
async function getAvatar(req,res,next){try{
  const avatar=await service.avatar(req.user.sub);
  res.setHeader('Content-Type',avatar.mimeType);
  res.setHeader('Content-Length',String(avatar.size));
  res.setHeader('Cache-Control','private, max-age=300');
  res.setHeader('X-Content-Type-Options','nosniff');
  avatar.stream.on('error',next);
  avatar.stream.pipe(res);
}catch(e){next(e);}}
async function deleteAvatar(req,res,next){try{res.json({data:{profile:await service.deleteAvatar(req.user.sub)}});}catch(e){next(e);}}
module.exports={get,update,uploadAvatar,getAvatar,deleteAvatar};
