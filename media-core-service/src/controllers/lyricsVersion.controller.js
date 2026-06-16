const service = require('../services/lyricsVersion.service');

function handler(fn, status = 200) {
  return (req, res, next) => Promise.resolve(fn(req))
    .then((data) => res.status(status).json({ data }))
    .catch(next);
}

module.exports = {
  listVersions: handler((req) => service.listVersions(req.params.mediaId, req.query)),
  getVersion: handler((req) => service.getVersion(req.params.mediaId, req.params.versionId)),
  createManualDraft: handler(
    (req) => service.createManualDraft(req.params.mediaId, req.body, req.headers),
    201
  ),
  saveDraft: handler((req) => service.saveDraft(
    req.params.mediaId,
    req.params.versionId,
    req.body
  )),
  approve: handler((req) => service.transition(
    req.params.mediaId,
    req.params.versionId,
    'approve',
    req.headers
  )),
  reject: handler((req) => service.transition(
    req.params.mediaId,
    req.params.versionId,
    'reject',
    req.headers
  )),
  publish: handler((req) => service.transition(
    req.params.mediaId,
    req.params.versionId,
    'publish',
    req.headers
  )),
  unpublish: handler((req) => service.transition(
    req.params.mediaId,
    req.params.versionId,
    'unpublish',
    req.headers
  )),
  cloneDraft: handler(
    (req) => service.cloneDraft(req.params.mediaId, req.params.versionId, req.headers),
    201
  ),
  publicTimedLyrics: handler((req) => service.publicTimedLyrics(
    req.params.mediaId,
    req.query,
    req.headers
  ))
};
