// Calls the panel API with the member's access token. Error bodies are { error: { code, message } }.
import { supabase } from './supabase.js';
import { reloadSession } from './session.js';

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
  }
}

const OFFLINE = 'Sunucuya ulaşılamadı. Bağlantınızı kontrol edip tekrar deneyin.';
const FAILED = 'İşlem tamamlanamadı. Biraz sonra tekrar deneyin.';

export async function apiFetch(path, { method = 'GET', body } = {}) {
  const headers = { accept: 'application/json' };
  const { data } = supabase ? await supabase.auth.getSession() : { data: null };
  const token = data?.session?.access_token;
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers['content-type'] = 'application/json';

  let response;
  try {
    response = await fetch(path, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  } catch {
    throw new ApiError(0, 'network', OFFLINE);
  }
  let payload = null;
  try {
    payload = await response.json();
  } catch {
    payload = null;
  }
  if (!response.ok) {
    const error = payload?.error;
    // The member became an admin while signed in: move to the second step.
    if (error?.code === 'mfa_required') reloadSession();
    throw new ApiError(response.status, error?.code || 'http_error', error?.message || FAILED);
  }
  return payload;
}
