// Public copies of approved cover photos in the media-public bucket. Only the server API
// (service_role client) writes there; media_assets.public_path changes only through
// public.set_media_public_path(), which also refuses photos that are not approved.

const EXTENSIONS = { 'image/webp': 'webp', 'image/jpeg': 'jpg' };
const unique = (values) => [...new Set(values.filter(Boolean))];

function check(result, what) {
  if (result.error) throw new Error(`${what} failed: ${result.error.message}`);
  return result.data;
}

async function sha256Hex(bytes) {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// news/<assetId>-<first 8 hex of sha256>.<webp|jpg>; null for formats that are not published.
export async function publicCoverPath(assetId, mime, bytes) {
  const extension = EXTENSIONS[mime];
  if (!extension) return null;
  return `news/${assetId}-${(await sha256Hex(bytes)).slice(0, 8)}.${extension}`;
}

// Covers of the given versions that are approved but have no public copy yet are copied
// from media-private. Covers that are not approved are left alone: start_next_release
// then fails the request with cover_not_approved / cover_not_public.
export async function ensurePublicCovers(admin, versionIds) {
  const ids = unique(versionIds);
  if (!ids.length) return;
  const versions = check(await admin.from('article_versions').select('id, cover_asset_id').in('id', ids), 'cover lookup');
  const assetIds = unique(versions.map((row) => row.cover_asset_id));
  if (!assetIds.length) return;
  const assets = check(await admin.from('media_assets')
    .select('id, private_path, mime, visibility, public_path')
    .in('id', assetIds).eq('visibility', 'approved_external').is('public_path', null), 'cover lookup');

  // One cover that cannot be copied must not block the others or the queue: it keeps
  // public_path null and start_next_release fails only its request (cover_not_public).
  for (const asset of assets) {
    if (!EXTENSIONS[asset.mime]) continue;
    try {
      await copyCover(admin, asset);
    } catch (error) {
      console.error('[public media] cover not copied', asset.id, error?.message ?? error);
    }
  }
}

async function copyCover(admin, asset) {
  const download = await admin.storage.from('media-private').download(asset.private_path);
  if (download.error || !download.data) throw new Error(`cover download failed: ${asset.id}`);
  const bytes = new Uint8Array(await download.data.arrayBuffer());
  const path = await publicCoverPath(asset.id, asset.mime, bytes);
  // The name carries the content hash, so a repeated upload writes the same bytes.
  check(await admin.storage.from('media-public').upload(path, bytes, {
    contentType: asset.mime, upsert: true, cacheControl: '31536000',
  }), 'cover upload');
  check(await admin.rpc('set_media_public_path', { p_asset: asset.id, p_public_path: path }), 'set_media_public_path');
}

// Removes public copies that nothing on the way to the site uses any more: covers of
// versions in desired_live or in queued/building publish requests stay, everything else
// goes. A photo whose approval was withdrawn loses its public copy even while still used.
export async function cleanupPublicMedia(admin) {
  const [desired, pending] = await Promise.all([
    admin.from('desired_live').select('version_id').not('version_id', 'is', null),
    admin.from('publish_requests').select('version_id').in('status', ['queued', 'building']).not('version_id', 'is', null),
  ]);
  const versionIds = unique([...check(desired, 'desired_live lookup'), ...check(pending, 'request lookup')].map((row) => row.version_id));
  const used = new Set();
  if (versionIds.length) {
    const versions = check(await admin.from('article_versions').select('id, cover_asset_id').in('id', versionIds), 'cover lookup');
    for (const row of versions) if (row.cover_asset_id) used.add(row.cover_asset_id);
  }

  const published = check(await admin.from('media_assets').select('id, visibility, public_path')
    .not('public_path', 'is', null), 'public media lookup');
  const stale = published.filter((asset) => asset.public_path
    && (asset.visibility !== 'approved_external' || !used.has(asset.id)));
  if (!stale.length) return 0;

  check(await admin.storage.from('media-public').remove(stale.map((asset) => asset.public_path)), 'public media removal');
  for (const asset of stale) {
    check(await admin.rpc('set_media_public_path', { p_asset: asset.id, p_public_path: null }), 'set_media_public_path');
  }
  return stale.length;
}
