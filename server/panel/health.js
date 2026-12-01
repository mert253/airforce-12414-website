import { json } from '../lib/http.js';

export async function GET() {
  return json({ ok: true });
}
