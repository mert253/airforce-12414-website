import test from 'node:test';
import assert from 'node:assert/strict';
import { publicCoverPath, ensurePublicCovers, cleanupPublicMedia } from './public-media.js';

const ASSET = '3f0c2a5e-8b1d-4c7e-9a10-0123456789ab';
const bytes = new TextEncoder().encode('kapak');
// sha256("kapak") = 04fee70b…
const SHA8 = '04fee70b';

test('publicCoverPath: webp and jpeg covers keep their format, named by asset and content hash', async () => {
  assert.equal(await publicCoverPath(ASSET, 'image/webp', bytes), `news/${ASSET}-${SHA8}.webp`);
  assert.equal(await publicCoverPath(ASSET, 'image/jpeg', bytes), `news/${ASSET}-${SHA8}.jpg`);
});

test('publicCoverPath: other formats are not published', async () => {
  assert.equal(await publicCoverPath(ASSET, 'image/png', bytes), null);
  assert.equal(await publicCoverPath(ASSET, 'image/gif', bytes), null);
});

// Fake admin: tables answer from fixed rows (filtered by the recorded .in()/.eq()/.is()/.not()
// calls), storage records uploads and removals, rpc records calls.
function fakeAdmin({ versions = [], assets = [], desired = [], requests = [], files = {} } = {}) {
  const log = { uploads: [], removed: [], rpc: [], downloads: [] };
  const rows = { article_versions: versions, media_assets: assets, desired_live: desired, publish_requests: requests };
  const matches = (row, chain) => chain.every(([method, column, value]) => {
    if (method === 'in') return value.includes(row[column]);
    if (method === 'eq') return row[column] === value;
    if (method === 'is') return row[column] === value;
    if (method === 'not') return row[column] !== null;
    if (method === 'neq') return row[column] !== value;
    return true;
  });
  return {
    log,
    from(table) {
      const chain = [];
      const builder = {
        select: () => builder,
        in: (column, value) => { chain.push(['in', column, value]); return builder; },
        eq: (column, value) => { chain.push(['eq', column, value]); return builder; },
        is: (column, value) => { chain.push(['is', column, value]); return builder; },
        neq: (column, value) => { chain.push(['neq', column, value]); return builder; },
        not: (column) => { chain.push(['not', column]); return builder; },
        then: (resolve) => resolve({ data: rows[table].filter((row) => matches(row, chain)), error: null }),
      };
      return builder;
    },
    storage: {
      from(bucket) {
        return {
          async download(path) {
            log.downloads.push(`${bucket}/${path}`);
            return files[path] ? { data: new Blob([files[path]]), error: null } : { data: null, error: { message: 'not found' } };
          },
          async upload(path, body, options) {
            log.uploads.push({ bucket, path, size: body.byteLength ?? body.size, options });
            return { data: { path }, error: null };
          },
          async remove(paths) {
            log.removed.push(...paths.map((path) => `${bucket}/${path}`));
            return { data: [], error: null };
          },
        };
      },
    },
    async rpc(name, args) {
      log.rpc.push([name, args]);
      const asset = assets.find((row) => row.id === args.p_asset);
      if (asset) asset.public_path = args.p_public_path;
      return { data: null, error: null };
    },
  };
}

test('ensurePublicCovers copies approved covers without a public copy into media-public', async () => {
  const admin = fakeAdmin({
    versions: [{ id: 'v1', cover_asset_id: ASSET }, { id: 'v2', cover_asset_id: null }],
    assets: [{ id: ASSET, private_path: 'drafts/u/a.jpg', mime: 'image/jpeg', visibility: 'approved_external', public_path: null }],
    files: { 'drafts/u/a.jpg': bytes },
  });
  await ensurePublicCovers(admin, ['v1', 'v2']);
  assert.deepEqual(admin.log.downloads, ['media-private/drafts/u/a.jpg']);
  assert.equal(admin.log.uploads.length, 1);
  assert.equal(admin.log.uploads[0].bucket, 'media-public');
  assert.equal(admin.log.uploads[0].path, `news/${ASSET}-${SHA8}.jpg`);
  assert.equal(admin.log.uploads[0].options.contentType, 'image/jpeg');
  assert.deepEqual(admin.log.rpc, [['set_media_public_path', { p_asset: ASSET, p_public_path: `news/${ASSET}-${SHA8}.jpg` }]]);
});

test('ensurePublicCovers does nothing for no versions, already public or unapproved covers', async () => {
  const admin = fakeAdmin({
    versions: [{ id: 'v1', cover_asset_id: 'a1' }, { id: 'v2', cover_asset_id: 'a2' }],
    assets: [
      { id: 'a1', private_path: 'p1', mime: 'image/webp', visibility: 'approved_external', public_path: 'news/a1-x.webp' },
      { id: 'a2', private_path: 'p2', mime: 'image/webp', visibility: 'review', public_path: null },
    ],
  });
  await ensurePublicCovers(admin, []);
  await ensurePublicCovers(admin, ['v1', 'v2']);
  assert.deepEqual(admin.log.uploads, []);
  assert.deepEqual(admin.log.rpc, []);
});

test('ensurePublicCovers skips a cover it cannot copy and still copies the others', async () => {
  const admin = fakeAdmin({
    versions: [{ id: 'v1', cover_asset_id: 'broken' }, { id: 'v2', cover_asset_id: ASSET }],
    assets: [
      { id: 'broken', private_path: 'missing', mime: 'image/webp', visibility: 'approved_external', public_path: null },
      { id: ASSET, private_path: 'drafts/u/a.jpg', mime: 'image/jpeg', visibility: 'approved_external', public_path: null },
    ],
    files: { 'drafts/u/a.jpg': bytes },
  });
  const logged = [];
  const original = console.error;
  console.error = (...args) => logged.push(args.map(String).join(' '));
  try {
    await ensurePublicCovers(admin, ['v1', 'v2']);
  } finally {
    console.error = original;
  }
  assert.deepEqual(admin.log.uploads.map((upload) => upload.path), [`news/${ASSET}-${SHA8}.jpg`]);
  assert.deepEqual(admin.log.rpc, [['set_media_public_path', { p_asset: ASSET, p_public_path: `news/${ASSET}-${SHA8}.jpg` }]]);
  assert.ok(logged.some((line) => line.includes('broken')), 'the skipped asset is logged by id');
});

test('cleanupPublicMedia removes unused or no longer approved public copies and clears public_path', async () => {
  const admin = fakeAdmin({
    desired: [{ version_id: 'live' }, { version_id: 'withdrawn-consent' }],
    requests: [{ version_id: 'queued', status: 'queued' }, { version_id: 'old-version', status: 'live' }],
    versions: [
      { id: 'live', cover_asset_id: 'keep' },
      { id: 'withdrawn-consent', cover_asset_id: 'revoked' },
      { id: 'queued', cover_asset_id: 'queued-cover' },
      { id: 'old-version', cover_asset_id: 'old' },
    ],
    assets: [
      { id: 'keep', visibility: 'approved_external', public_path: 'news/keep-1.webp' },
      { id: 'revoked', visibility: 'team', public_path: 'news/revoked-2.webp' },
      { id: 'queued-cover', visibility: 'approved_external', public_path: 'news/queued-3.jpg' },
      { id: 'old', visibility: 'approved_external', public_path: 'news/old-4.webp' },
      { id: 'never', visibility: 'approved_external', public_path: null },
    ],
  });
  assert.equal(await cleanupPublicMedia(admin), 2);
  assert.deepEqual(admin.log.removed.sort(), ['media-public/news/old-4.webp', 'media-public/news/revoked-2.webp']);
  assert.deepEqual(admin.log.rpc.map(([, args]) => args).sort((a, b) => a.p_asset.localeCompare(b.p_asset)),
    [{ p_asset: 'old', p_public_path: null }, { p_asset: 'revoked', p_public_path: null }]);
});
