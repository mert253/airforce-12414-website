// Uploading a photo: shrink and strip it in the browser (prepareImage), store it in the private
// bucket under drafts/<uid>/, then add its media_assets row ("Yalnız ekip"). Used by the media
// screen and the news editor's cover field.
import { supabase } from './supabase.js';
import { prepareImage } from './image-prep.js';
import { draftPath, mediaErrorMessage } from './media-rules.js';

export const MEDIA_COLUMNS = 'id, private_path, mime, width, height, credit, visibility, consent_ref, public_path, uploaded_by, '
  + 'created_at, consent_approved_by, consent_approved_at';

const UPLOAD_ERRORS = {
  image_type: 'Yalnız WebP, JPEG ya da PNG görsel yükleyebilirsiniz.',
  encode_unsupported: 'Bu tarayıcı görseli hazırlayamadı. Güncel bir tarayıcıyla tekrar deneyin.',
};

export const uploadErrorMessage = (failure) => UPLOAD_ERRORS[failure?.message] || mediaErrorMessage(failure);

export async function uploadImage(file, uploaderId, { credit = null } = {}) {
  const { blob, width, height, mime } = await prepareImage(file);
  const path = draftPath(uploaderId, crypto.randomUUID(), mime);
  const stored = await supabase.storage.from('media-private').upload(path, blob, { contentType: mime, upsert: false });
  if (stored.error) throw stored.error;
  const { data, error } = await supabase.from('media_assets')
    .insert({ private_path: path, mime, width, height, credit, uploaded_by: uploaderId })
    .select(MEDIA_COLUMNS).single();
  if (error) {
    await supabase.storage.from('media-private').remove([path]);
    throw error;
  }
  return data;
}
