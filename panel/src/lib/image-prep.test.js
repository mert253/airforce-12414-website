import test from 'node:test';
import assert from 'node:assert/strict';
import { encodeOutput, fitWithin, prepareImage } from './image-prep.js';

test('fitWithin keeps ratio and never upscales', () => {
  assert.deepEqual(fitWithin(4000, 2500), { width: 1600, height: 1000 });
  assert.deepEqual(fitWithin(1200, 3000), { width: 640, height: 1600 });
  assert.deepEqual(fitWithin(800, 600), { width: 800, height: 600 });
});

test('fitWithin honours a custom limit and never returns a zero side', () => {
  assert.deepEqual(fitWithin(2000, 1000, 1000), { width: 1000, height: 500 });
  assert.deepEqual(fitWithin(1600, 1600), { width: 1600, height: 1600 });
  assert.deepEqual(fitWithin(10000, 2), { width: 1600, height: 1 });
});

test('fitWithin rejects sizes that are not positive numbers', () => {
  assert.throws(() => fitWithin(0, 100), RangeError);
  assert.throws(() => fitWithin(100, Number.NaN), RangeError);
});

// Fake browser APIs: records what prepareImage drew and how it encoded the result.
function fakeBrowser({ offscreen = true } = {}) {
  const calls = { drawn: null, encoded: null, closed: false, bitmapOptions: null };
  const context = { drawImage: (bitmap, x, y, w, h) => { calls.drawn = { bitmap, x, y, w, h }; } };
  const bitmap = { width: 4000, height: 2500, close: () => { calls.closed = true; } };
  const globals = {
    createImageBitmap: async (file, options) => { calls.bitmapOptions = options; calls.file = file; return bitmap; },
  };
  if (offscreen) {
    globals.OffscreenCanvas = class {
      constructor(width, height) { this.width = width; this.height = height; calls.canvas = this; }
      getContext() { return context; }
      async convertToBlob(options) { calls.encoded = options; return { type: options.type, size: 10 }; }
    };
  } else {
    globals.document = {
      createElement: (tag) => {
        assert.equal(tag, 'canvas');
        const canvas = {
          width: 0, height: 0,
          getContext: () => context,
          toBlob: (callback, type, quality) => { calls.encoded = { type, quality }; callback({ type, size: 10 }); },
        };
        calls.canvas = canvas;
        return canvas;
      },
    };
  }
  return { globals, calls, bitmap };
}

function withGlobals(globals, run) {
  const saved = {};
  for (const key of Object.keys(globals)) {
    saved[key] = Object.getOwnPropertyDescriptor(globalThis, key);
    Object.defineProperty(globalThis, key, { value: globals[key], configurable: true, writable: true });
  }
  const restore = () => {
    for (const key of Object.keys(globals)) {
      if (saved[key]) Object.defineProperty(globalThis, key, saved[key]);
      else delete globalThis[key];
    }
  };
  return Promise.resolve().then(run).finally(restore);
}

test('prepareImage redraws into an OffscreenCanvas and encodes WebP at 0.82', async () => {
  const { globals, calls, bitmap } = fakeBrowser();
  const file = { type: 'image/jpeg', size: 5_000_000 };
  const result = await withGlobals(globals, () => prepareImage(file));
  assert.equal(calls.file, file);
  assert.deepEqual({ width: calls.canvas.width, height: calls.canvas.height }, { width: 1600, height: 1000 });
  assert.deepEqual(calls.drawn, { bitmap, x: 0, y: 0, w: 1600, h: 1000 });
  assert.deepEqual(calls.encoded, { type: 'image/webp', quality: 0.82 });
  assert.equal(calls.closed, true);
  assert.equal(result.width, 1600);
  assert.equal(result.height, 1000);
  assert.equal(result.blob.type, 'image/webp');
  assert.equal(result.mime, 'image/webp');
});

test('prepareImage falls back to a canvas element when OffscreenCanvas is missing', async () => {
  const { globals, calls } = fakeBrowser({ offscreen: false });
  const result = await withGlobals({ ...globals, OffscreenCanvas: undefined }, () => prepareImage({ type: 'image/png', size: 10 }));
  assert.deepEqual(calls.encoded, { type: 'image/webp', quality: 0.82 });
  assert.deepEqual({ width: result.width, height: result.height }, { width: 1600, height: 1000 });
  assert.equal(result.blob.type, 'image/webp');
});

test('prepareImage refuses files that are not images', async () => {
  const { globals } = fakeBrowser();
  await withGlobals(globals, () => assert.rejects(prepareImage({ type: 'application/pdf', size: 10 }), /image_type/));
});

test('prepareImage re-encodes as JPEG 0.82 when the browser returns PNG for WebP (WebKit)', async () => {
  const { globals, calls } = fakeBrowser();
  const requested = [];
  globals.OffscreenCanvas.prototype.convertToBlob = async (options) => {
    requested.push(options);
    return { type: options.type === 'image/webp' ? 'image/png' : options.type, size: 10 };
  };
  const result = await withGlobals(globals, () => prepareImage({ type: 'image/jpeg', size: 10 }));
  assert.deepEqual(requested, [{ type: 'image/webp', quality: 0.82 }, { type: 'image/jpeg', quality: 0.82 }]);
  assert.equal(result.mime, 'image/jpeg');
  assert.equal(result.blob.type, 'image/jpeg');
  assert.equal(calls.closed, true);
});

test('prepareImage canvas-element fallback also re-encodes as JPEG', async () => {
  const { globals } = fakeBrowser({ offscreen: false });
  const element = globals.document.createElement;
  globals.document.createElement = (tag) => {
    const canvas = element(tag);
    canvas.toBlob = (callback, type) => callback({ type: type === 'image/webp' ? 'image/png' : type, size: 10 });
    return canvas;
  };
  const result = await withGlobals({ ...globals, OffscreenCanvas: undefined }, () => prepareImage({ type: 'image/png', size: 10 }));
  assert.equal(result.mime, 'image/jpeg');
});

test('encodeOutput prefers WebP, falls back to JPEG, never returns PNG', async () => {
  const fake = (support) => {
    const asked = [];
    const encode = async (type, quality) => { asked.push([type, quality]); return support.includes(type) ? { type } : { type: 'image/png' }; };
    return { encode, asked };
  };
  const webp = fake(['image/webp', 'image/jpeg']);
  assert.equal((await encodeOutput(webp.encode)).mime, 'image/webp');
  assert.deepEqual(webp.asked, [['image/webp', 0.82]]);

  const jpeg = fake(['image/jpeg']);
  const out = await encodeOutput(jpeg.encode);
  assert.equal(out.mime, 'image/jpeg');
  assert.equal(out.blob.type, 'image/jpeg');
  assert.deepEqual(jpeg.asked, [['image/webp', 0.82], ['image/jpeg', 0.82]]);

  await assert.rejects(encodeOutput(fake([]).encode), /encode_unsupported/);
  await assert.rejects(encodeOutput(async () => null), /encode_unsupported/);
});
