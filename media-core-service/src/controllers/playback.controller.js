const fs = require('fs');

const playbackService = require('../services/playback.service');

async function playback(req, res, next) {
  try {
    const data = await playbackService.getPlayback(req.params.id, req.headers);
    res.json({ data });
  } catch (error) {
    next(error);
  }
}

function streamHandler(fileSpecific) {
  return async (req, res, next) => {
    try {
      const result = await playbackService.getStream(
        fileSpecific ? undefined : req.params.id,
        fileSpecific ? req.params.fileId : undefined,
        req.headers,
        req.headers.range
      );
      const { mediaItem, file, absolutePath, size, range } = result;
      const headers = {
        'Accept-Ranges': 'bytes',
        'Content-Type': file.mime_type || 'application/octet-stream',
        'Cache-Control': 'private, max-age=0, must-revalidate'
      };

      if (range) {
        headers['Content-Range'] = `bytes ${range.start}-${range.end}/${size}`;
        headers['Content-Length'] = range.end - range.start + 1;
        res.writeHead(206, headers);
      } else {
        headers['Content-Length'] = size;
        res.writeHead(200, headers);
      }

      if (!range || range.start === 0) {
        playbackService.recordPlayStart(mediaItem.id);
      }

      const stream = fs.createReadStream(
        absolutePath,
        range ? { start: range.start, end: range.end } : undefined
      );
      stream.on('error', (error) => {
        if (!res.headersSent) next(error);
        else res.destroy(error);
      });
      stream.pipe(res);
    } catch (error) {
      if (error.statusCode === 416 && error.details?.size !== undefined) {
        res.setHeader('Content-Range', `bytes */${error.details.size}`);
        res.setHeader('Accept-Ranges', 'bytes');
      }
      next(error);
    }
  };
}

module.exports = {
  playback,
  streamMedia: streamHandler(false),
  streamFile: streamHandler(true)
};
