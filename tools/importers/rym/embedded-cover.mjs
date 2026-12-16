import { ancestor, attribute, firstElement } from '../html.mjs';

const encodedLimit = 28 * 1024 * 1024;
const jpegSignature = Buffer.from([0xff, 0xd8, 0xff]);
const pngSignature = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);

function dataBytes(encoded) {
  const bytes = Buffer.from(encoded);
  let written = 0;
  for (let i = 0; i < bytes.length; i++) {
    if (bytes[i] === 37 && i + 2 < bytes.length) {
      const pair = bytes.toString('latin1', i + 1, i + 3);
      if (/^[\da-f]{2}$/i.test(pair)) {
        bytes[written++] = Number.parseInt(pair, 16);
        i += 2;
        continue;
      }
    }
    bytes[written++] = bytes[i];
  }
  return bytes.subarray(0, written);
}

function recognizedImage(bytes) {
  return bytes.subarray(0, 3).equals(jpegSignature) || bytes.subarray(0, 8).equals(pngSignature) ||
    ['GIF87a', 'GIF89a'].includes(bytes.toString('latin1', 0, 6)) ||
    bytes.toString('latin1', 0, 4) === 'RIFF' && bytes.toString('latin1', 8, 12) === 'WEBP';
}

export function embeddedCover(page, diagnostic) {
  const image = firstElement(page, node => node.tagName === 'img' && (
    attribute(node, 'itemprop') === 'image' || attribute(node, 'alt')?.startsWith('Cover art for') ||
    ancestor(node, parent => attribute(parent, 'class')?.startsWith('coverart_'))
  ));
  const src = attribute(image, 'src');
  const invalid = () => {
    if (diagnostic) diagnostic.cover = 'invalid';
    return null;
  };
  if (!src?.startsWith('data:image/')) return /^data:/i.test(src ?? '') ? invalid() : null;
  const comma = src.indexOf(',');
  if (comma < 0 || src.length - comma - 1 > encodedLimit) return invalid();
  let bytes = dataBytes(src.slice(comma + 1));
  if (src.slice(0, comma).toLowerCase().includes(';base64')) {
    const encoded = bytes.toString('latin1');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) return invalid();
    bytes = Buffer.from(encoded, 'base64');
  }
  return recognizedImage(bytes) ? bytes.toString('base64') : invalid();
}
