// Images are shrunk and re-encoded in the browser before upload. Redrawing the decoded pixels
// into a fresh canvas drops every EXIF block (camera, time, GPS location); only pixels survive.
const ACCEPTED = new Set(['image/webp', 'image/jpeg', 'image/png']);
const QUALITY = 0.82;

// Largest size that fits inside max x max with the same ratio; never enlarges.
export function fitWithin(width, height, max = 1600) {
  if (!(width > 0) || !(height > 0) || !(max > 0)) throw new RangeError('size must be positive');
  const scale = Math.min(1, max / Math.max(width, height));
  return {
    width: Math.max(1, Math.round(width * scale)),
    height: Math.max(1, Math.round(height * scale)),
  };
}

// WebP first; WebKit (every iOS browser) cannot encode WebP from a canvas and silently
// returns PNG, so fall back to JPEG at the same quality. PNG is never uploaded.
const OUTPUTS = ['image/webp', 'image/jpeg'];

export async function encodeOutput(encode) {
  for (const mime of OUTPUTS) {
    const blob = await encode(mime, QUALITY);
    if (blob && blob.type === mime) return { blob, mime };
  }
  throw new Error('encode_unsupported');
}

function elementEncoder(bitmap, size) {
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
  return (type, quality) => new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

function offscreenEncoder(bitmap, size) {
  const canvas = new globalThis.OffscreenCanvas(size.width, size.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
  return (type, quality) => canvas.convertToBlob({ type, quality });
}

export async function prepareImage(file) {
  if (!file || !ACCEPTED.has(file.type)) throw new Error('image_type');
  // EXIF orientation is applied to the pixels, so a rotated phone photo stays upright.
  const bitmap = await globalThis.createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const size = fitWithin(bitmap.width, bitmap.height);
    const encode = typeof globalThis.OffscreenCanvas === 'function'
      ? offscreenEncoder(bitmap, size)
      : elementEncoder(bitmap, size);
    const { blob, mime } = await encodeOutput(encode);
    return { blob, width: size.width, height: size.height, mime };
  } finally {
    bitmap.close?.();
  }
}
