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

function encodeWithElement(bitmap, size) {
  const canvas = globalThis.document.createElement('canvas');
  canvas.width = size.width;
  canvas.height = size.height;
  canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
  return new Promise((resolve) => canvas.toBlob(resolve, 'image/webp', QUALITY));
}

async function encodeOffscreen(bitmap, size) {
  const canvas = new globalThis.OffscreenCanvas(size.width, size.height);
  canvas.getContext('2d').drawImage(bitmap, 0, 0, size.width, size.height);
  return canvas.convertToBlob({ type: 'image/webp', quality: QUALITY });
}

export async function prepareImage(file) {
  if (!file || !ACCEPTED.has(file.type)) throw new Error('image_type');
  // EXIF orientation is applied to the pixels, so a rotated phone photo stays upright.
  const bitmap = await globalThis.createImageBitmap(file, { imageOrientation: 'from-image' });
  try {
    const size = fitWithin(bitmap.width, bitmap.height);
    const blob = typeof globalThis.OffscreenCanvas === 'function'
      ? await encodeOffscreen(bitmap, size)
      : await encodeWithElement(bitmap, size);
    // Browsers without a WebP encoder silently return PNG; refuse instead of uploading it.
    if (!blob || blob.type !== 'image/webp') throw new Error('webp_unsupported');
    return { blob, width: size.width, height: size.height };
  } finally {
    bitmap.close?.();
  }
}
