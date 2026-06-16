const fs = require('fs');

function startsWith(buffer, bytes, offset = 0) {
  return bytes.every((byte, index) => buffer[offset + index] === byte);
}

function ascii(buffer, start, length) {
  return buffer.subarray(start, start + length).toString('ascii');
}

async function inspectMediaFile(filePath, expectedCategory = null) {
  const handle = await fs.promises.open(filePath, 'r');
  try {
    const buffer = Buffer.alloc(32);
    const { bytesRead } = await handle.read(buffer, 0, buffer.length, 0);
    const head = buffer.subarray(0, bytesRead);

    if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WAVE') {
      return { mimeType: 'audio/wav', extension: '.wav', category: 'AUDIO' };
    }
    if (ascii(head, 0, 4) === 'fLaC') {
      return { mimeType: 'audio/flac', extension: '.flac', category: 'AUDIO' };
    }
    if (ascii(head, 0, 4) === 'OggS') {
      return { mimeType: 'audio/ogg', extension: '.ogg', category: 'AUDIO' };
    }
    if (head.length >= 2 && head[0] === 0xff && (head[1] & 0xf6) === 0xf0) {
      return { mimeType: 'audio/aac', extension: '.aac', category: 'AUDIO' };
    }
    if (ascii(head, 0, 3) === 'ID3'
        || (
          head.length >= 2
          && head[0] === 0xff
          && (head[1] & 0xe0) === 0xe0
          && (head[1] & 0x06) !== 0
        )) {
      return { mimeType: 'audio/mpeg', extension: '.mp3', category: 'AUDIO' };
    }
    if (ascii(head, 4, 4) === 'ftyp') {
      return { mimeType: 'audio/mp4', extension: '.m4a', category: 'AUDIO' };
    }
    if (startsWith(head, [0x1a, 0x45, 0xdf, 0xa3])) {
      return { mimeType: 'video/webm', extension: '.webm', category: 'VIDEO' };
    }
    if (startsWith(head, [0xff, 0xd8, 0xff])) {
      return { mimeType: 'image/jpeg', extension: '.jpg', category: 'COVER_IMAGE' };
    }
    if (startsWith(head, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
      return { mimeType: 'image/png', extension: '.png', category: 'COVER_IMAGE' };
    }
    if (ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 4) === 'WEBP') {
      return { mimeType: 'image/webp', extension: '.webp', category: 'COVER_IMAGE' };
    }
    return null;
  } finally {
    await handle.close();
  }
}

module.exports = {
  inspectMediaFile
};
