export const SUPPORTED_IMAGE_MIMES = [
  'image/jpeg',
  'image/png',
  'image/webp',
] as const;

export type SupportedImageMime = (typeof SUPPORTED_IMAGE_MIMES)[number];

const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);

const PNG_METADATA_CHUNKS = new Set([
  'tEXt',
  'iTXt',
  'zTXt',
  'eXIf',
  'tIME',
]);

export function detectImageMime(buffer: Buffer): SupportedImageMime | undefined {
  if (
    buffer.length >= 3 &&
    buffer[0] === 0xff &&
    buffer[1] === 0xd8 &&
    buffer[2] === 0xff
  ) {
    return 'image/jpeg';
  }

  if (
    buffer.length >= 4 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47
  ) {
    return 'image/png';
  }

  if (
    buffer.length >= 12 &&
    buffer.toString('latin1', 0, 4) === 'RIFF' &&
    buffer.toString('latin1', 8, 12) === 'WEBP'
  ) {
    return 'image/webp';
  }

  return undefined;
}

/**
 * Byte-level metadata removal without re-encoding, so pixel data stays
 * byte-identical. JPEG drops APP1..APP15 and COM segments; PNG drops text,
 * time and eXIf ancillary chunks. WEBP is stored unchanged.
 */
export function sanitizeImageMetadata(
  buffer: Buffer,
  mimeType: SupportedImageMime,
): Buffer {
  if (mimeType === 'image/jpeg') {
    if (detectImageMime(buffer) !== 'image/jpeg') {
      throw new Error('Malformed JPEG image');
    }

    return stripJpegMetadata(buffer);
  }

  if (mimeType === 'image/png') {
    if (!buffer.subarray(0, PNG_SIGNATURE.length).equals(PNG_SIGNATURE)) {
      throw new Error('Malformed PNG image');
    }

    return stripPngMetadata(buffer);
  }

  if (detectImageMime(buffer) !== 'image/webp') {
    throw new Error('Malformed WEBP image');
  }

  return stripWebpMetadata(buffer);
}

function stripJpegMetadata(buffer: Buffer): Buffer {
  const parts: Buffer[] = [buffer.subarray(0, 2)];
  let offset = 2;

  while (offset < buffer.length) {
    if (buffer[offset] !== 0xff) {
      throw new Error('Malformed JPEG segment');
    }

    const markerStart = offset;

    while (offset < buffer.length && buffer[offset] === 0xff) {
      offset += 1;
    }

    if (offset >= buffer.length) {
      throw new Error('Malformed JPEG marker');
    }

    const marker = buffer[offset];
    offset += 1;

    if (marker === 0xda) {
      parts.push(buffer.subarray(markerStart));
      return Buffer.concat(parts);
    }

    if (marker === 0xd9) {
      parts.push(buffer.subarray(markerStart, offset));
      return Buffer.concat(parts);
    }

    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) {
      parts.push(buffer.subarray(markerStart, offset));
      continue;
    }

    if (offset + 2 > buffer.length) {
      throw new Error('Truncated JPEG segment length');
    }

    const segmentLength = buffer.readUInt16BE(offset);

    if (segmentLength < 2 || offset + segmentLength > buffer.length) {
      throw new Error('Invalid JPEG segment length');
    }

    const segmentEnd = offset + segmentLength;
    const isMetadata =
      (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;

    if (!isMetadata) {
      parts.push(buffer.subarray(markerStart, segmentEnd));
    }

    offset = segmentEnd;
  }

  throw new Error('Malformed JPEG: missing scan data');
}

const WEBP_METADATA_CHUNKS = new Set(['EXIF', 'XMP ']);

function stripWebpMetadata(buffer: Buffer): Buffer {
  const parts: Buffer[] = [];
  let offset = 12;

  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) {
      throw new Error('Truncated WEBP chunk header');
    }

    const fourcc = buffer.toString('latin1', offset, offset + 4);
    const dataLength = buffer.readUInt32LE(offset + 4);
    let chunkEnd = offset + 8 + dataLength;

    if (dataLength % 2 === 1 && chunkEnd < buffer.length) {
      chunkEnd += 1;
    }

    if (chunkEnd > buffer.length) {
      throw new Error('Truncated WEBP chunk');
    }

    if (!WEBP_METADATA_CHUNKS.has(fourcc)) {
      parts.push(buffer.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;
  }

  const body = Buffer.concat(parts);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');

  return Buffer.concat([header, body]);
}

function stripPngMetadata(buffer: Buffer): Buffer {
  const parts: Buffer[] = [buffer.subarray(0, PNG_SIGNATURE.length)];
  let offset = PNG_SIGNATURE.length;
  let sawIend = false;

  while (offset < buffer.length) {
    if (offset + 8 > buffer.length) {
      throw new Error('Truncated PNG chunk header');
    }

    const dataLength = buffer.readUInt32BE(offset);
    const chunkEnd = offset + 12 + dataLength;

    if (chunkEnd > buffer.length) {
      throw new Error('Truncated PNG chunk');
    }

    const type = buffer.toString('latin1', offset + 4, offset + 8);

    if (!PNG_METADATA_CHUNKS.has(type)) {
      parts.push(buffer.subarray(offset, chunkEnd));
    }

    offset = chunkEnd;

    if (type === 'IEND') {
      sawIend = true;
      break;
    }
  }

  if (!sawIend) {
    throw new Error('Malformed PNG: missing IEND');
  }

  return Buffer.concat(parts);
}
