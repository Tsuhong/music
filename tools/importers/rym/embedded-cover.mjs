import { ancestor, attribute, elements } from '../html.mjs';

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

function decodeCover(src) {
  if (!/^data:image\//i.test(src)) return null;
  const comma = src.indexOf(',');
  if (comma < 0 || src.length - comma - 1 > encodedLimit) return null;
  let bytes = dataBytes(src.slice(comma + 1));
  if (src.slice(0, comma).toLowerCase().includes(';base64')) {
    const encoded = bytes.toString('latin1');
    if (!/^[A-Za-z0-9+/]*={0,2}$/.test(encoded) || encoded.length % 4 !== 0) return null;
    bytes = Buffer.from(encoded, 'base64');
  }
  return recognizedImage(bytes) ? bytes.toString('base64') : null;
}

export function embeddedCover(page, diagnostic) {
  const images = elements(page, node => node.tagName === 'img' && (
    attribute(node, 'itemprop') === 'image' || attribute(node, 'alt')?.startsWith('Cover art for') ||
    ancestor(node, parent => attribute(parent, 'class')?.startsWith('coverart_'))
  ));
  let invalid = false;
  for (const image of images) {
    const src = attribute(image, 'src');
    if (!src || !/^data:/i.test(src)) continue;
    const cover = decodeCover(src);
    if (cover) return cover;
    invalid = true;
  }
  if (invalid && diagnostic) diagnostic.cover = 'invalid';
  return null;
}
