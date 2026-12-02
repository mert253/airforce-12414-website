// The unread count the top bar shares with the inbox. Rows are read under RLS, so only the
// member's own appear. Refreshes when the screen changes, when the tab comes back into view and
// once a minute while it is visible; no realtime channel is opened.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from './supabase.js';

const REFRESH_MS = 60000;

let unread = 0;
const listeners = new Set();

export function setUnread(count) {
  unread = count;
  for (const listener of listeners) listener(unread);
}

export async function refreshUnread() {
  if (!supabase) return;
  const { count, error } = await supabase.from('notifications')
    .select('id', { count: 'exact', head: true }).is('read_at', null);
  if (!error && typeof count === 'number') setUnread(count);
}

export function useUnread(refreshKey) {
  const [value, setValue] = useState(unread);
  useEffect(() => {
    listeners.add(setValue);
    setValue(unread);
    return () => listeners.delete(setValue);
  }, []);
  useEffect(() => {
    refreshUnread();
  }, [refreshKey]);
  useEffect(() => {
    const visible = () => { if (document.visibilityState === 'visible') refreshUnread(); };
    document.addEventListener('visibilitychange', visible);
    const timer = setInterval(visible, REFRESH_MS);
    return () => { document.removeEventListener('visibilitychange', visible); clearInterval(timer); };
  }, []);
  return value;
}
