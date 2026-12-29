import {
  detectImageMime,
  sanitizeImageMetadata,
} from './image-sanitizer';

function jpegSegment(marker: number, payload: Buffer): Buffer {
  const length = Buffer.alloc(2);
  length.writeUInt16BE(payload.length + 2, 0);

  return Buffer.concat([Buffer.from([0xff, marker]), length, payload]);
}

function pngChunk(type: string, data: Buffer): Buffer {
  const length = Buffer.alloc(4);
  length.writeUInt32BE(data.length, 0);
  const typeBytes = Buffer.from(type, 'ascii');
  const crc = Buffer.alloc(4);

  return Buffer.concat([length, typeBytes, data, crc]);
}

function craftJpeg(): Buffer {
  const app0 = jpegSegment(0xe0, Buffer.from('JFIF\0\x01\x01\0', 'binary'));
  const exif = jpegSegment(
    0xe1,
    Buffer.concat([
      Buffer.from('Exif\0\0', 'binary'),
      Buffer.from('GPSLatitudeSecret', 'ascii'),
    ]),
  );
  const comment = jpegSegment(0xfe, Buffer.from('Private comment', 'ascii'));
  const app13 = jpegSegment(0xed, Buffer.from('PhotoshopPrivate', 'ascii'));
  const sos = jpegSegment(0xda, Buffer.from([0x12, 0x34, 0x56, 0x78]));

  return Buffer.concat([
    Buffer.from([0xff, 0xd8]),
    app0,
    exif,
    comment,
    app13,
    sos,
    Buffer.from([0x9a, 0xbc]),
    Buffer.from([0xff, 0xd9]),
  ]);
}

function craftPng(): Buffer {
  const signature = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const ihdr = pngChunk('IHDR', Buffer.from([0, 0, 0, 1, 0, 0, 0, 1, 8, 6]));
  const text = pngChunk('tEXt', Buffer.from('Comment\0Secret text', 'ascii'));
  const exif = pngChunk('eXIf', Buffer.from('ExifGpsSecret', 'ascii'));
  const itxt = pngChunk('iTXt', Buffer.from('iTXtSecret', 'ascii'));
  const idat = pngChunk('IDAT', Buffer.from([0xde, 0xad, 0xbe, 0xef]));
  const iend = pngChunk('IEND', Buffer.alloc(0));

  return Buffer.concat([signature, ihdr, text, exif, itxt, idat, iend]);
}

function webpChunk(fourcc: string, data: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.write(fourcc, 0, 'latin1');
  header.writeUInt32LE(data.length, 4);
  const pad = data.length % 2 === 1 ? Buffer.from([0]) : Buffer.alloc(0);

  return Buffer.concat([header, data, pad]);
}

function craftWebp(): Buffer {
  const body = Buffer.concat([
    webpChunk('VP8X', Buffer.alloc(10)),
    webpChunk('EXIF', Buffer.from('ExifGpsSecret', 'ascii')),
    webpChunk('XMP ', Buffer.from('XmpSecret!', 'ascii')),
    webpChunk('VP8 ', Buffer.from([0x10, 0x20, 0x30, 0x40, 0x50, 0x60])),
  ]);
  const header = Buffer.alloc(12);
  header.write('RIFF', 0, 'latin1');
  header.writeUInt32LE(body.length + 4, 4);
  header.write('WEBP', 8, 'latin1');

  return Buffer.concat([header, body]);
}

describe('detectImageMime', () => {
  it('detects JPEG, PNG and WEBP magic bytes', () => {
    expect(detectImageMime(Buffer.from([0xff, 0xd8, 0xff, 0xe0]))).toBe(
      'image/jpeg',
    );
    expect(
      detectImageMime(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
      ),
    ).toBe('image/png');
    expect(
      detectImageMime(Buffer.from('RIFF\x10\x00\x00\x00WEBP', 'binary')),
    ).toBe('image/webp');
    expect(detectImageMime(Buffer.from('not-an-image'))).toBeUndefined();
  });
});

describe('sanitizeImageMetadata', () => {
  it('removes JPEG APP1..APP15 and COM while keeping SOI, pixel data and EOI', () => {
    const input = craftJpeg();
    const output = sanitizeImageMetadata(input, 'image/jpeg');

    expect(output[0]).toBe(0xff);
    expect(output[1]).toBe(0xd8);
    expect(output.subarray(-2)).toEqual(Buffer.from([0xff, 0xd9]));
    expect(output.includes(Buffer.from('GPSLatitudeSecret'))).toBe(false);
    expect(output.includes(Buffer.from('Private comment'))).toBe(false);
    expect(output.includes(Buffer.from('PhotoshopPrivate'))).toBe(false);
    expect(output.includes(Buffer.from('Exif'))).toBe(false);
    expect(output.includes(Buffer.from([0x12, 0x34, 0x56, 0x78]))).toBe(true);
    expect(output.includes(Buffer.from([0x9a, 0xbc]))).toBe(true);
    expect(output.includes(Buffer.from('JFIF'))).toBe(true);
  });

  it('removes PNG metadata chunks while keeping signature, IDAT and IEND', () => {
    const input = craftPng();
    const output = sanitizeImageMetadata(input, 'image/png');

    expect(
      output.subarray(0, 8),
    ).toEqual(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]));
    expect(output.subarray(-12)).toEqual(
      Buffer.concat([
        Buffer.from([0, 0, 0, 0]),
        Buffer.from('IEND', 'ascii'),
        Buffer.from([0, 0, 0, 0]),
      ]),
    );
    expect(output.includes(Buffer.from('Secret text'))).toBe(false);
    expect(output.includes(Buffer.from('ExifGpsSecret'))).toBe(false);
    expect(output.includes(Buffer.from('iTXtSecret'))).toBe(false);
    expect(output.includes(Buffer.from('tEXt'))).toBe(false);
    expect(output.includes(Buffer.from('eXIf'))).toBe(false);
    expect(output.includes(Buffer.from('iTXt'))).toBe(false);
    expect(output.includes(Buffer.from([0xde, 0xad, 0xbe, 0xef]))).toBe(true);
  });

  it('strips WEBP EXIF and XMP chunks and keeps pixel chunks intact', () => {
    const input = craftWebp();

    const output = sanitizeImageMetadata(input, 'image/webp');

    expect(output.includes(Buffer.from('ExifGpsSecret'))).toBe(false);
    expect(output.includes(Buffer.from('XmpSecret'))).toBe(false);
    expect(output.includes(Buffer.from('EXIF'))).toBe(false);
    expect(output.includes(Buffer.from('XMP '))).toBe(false);
    expect(
      output.includes(Buffer.from([0x10, 0x20, 0x30, 0x40, 0x50, 0x60])),
    ).toBe(true);
    expect(output.subarray(0, 4).toString('latin1')).toBe('RIFF');
    expect(output.subarray(8, 12).toString('latin1')).toBe('WEBP');
    expect(output.readUInt32LE(4)).toBe(output.length - 8);
  });

  it('rejects truncated WEBP payloads', () => {
    const input = craftWebp().subarray(0, 24);

    expect(() => sanitizeImageMetadata(input, 'image/webp')).toThrow();
  });

  it('rejects malformed JPEG and PNG payloads', () => {
    expect(() =>
      sanitizeImageMetadata(Buffer.from([0xff, 0xd8, 0xff, 0xe1]), 'image/jpeg'),
    ).toThrow();
    expect(() =>
      sanitizeImageMetadata(
        Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00]),
        'image/png',
      ),
    ).toThrow();
  });
});
