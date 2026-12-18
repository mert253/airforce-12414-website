// Session state shared by every screen. The profile is read from the member's own rows under
// RLS: an inactive (or other-season) member cannot read their row, which is what `inactive` means.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from './supabase.js';

const GRANT_ORDER = ['author', 'publisher', 'pm', 'mentor', 'media', 'admin'];

let state = { status: 'loading', profile: null };
const listeners = new Set();
let started = false;
let generation = 0;

function set(next) {
  state = next;
  for (const listener of listeners) listener(state);
}

export function profileFromRow(row) {
  return {
    id: row.id,
    displayName: row.display_name,
    grants: (row.member_grants || []).map((item) => item.grant)
      .sort((a, b) => GRANT_ORDER.indexOf(a) - GRANT_ORDER.indexOf(b)),
    subteams: (row.subteam_members || []).map((item) => ({ slug: item.subteam, isLead: item.is_lead })),
  };
}

async function load(session) {
  const mine = ++generation;
  if (!session?.user) return set({ status: 'signed_out', profile: null });
  const { data, error } = await supabase.from('members')
    .select('id, display_name, member_grants(grant), subteam_members(subteam, is_lead)')
    .eq('id', session.user.id)
    .maybeSingle();
  if (mine !== generation) return; // a newer sign-in or sign-out won
  if (error) return set({ status: 'error', profile: null });
  set(data ? { status: 'ready', profile: profileFromRow(data) } : { status: 'inactive', profile: null });
}

function start() {
  if (started || !supabase) return;
  started = true;
  supabase.auth.onAuthStateChange((event, session) => {
    if (event === 'TOKEN_REFRESHED' && state.status === 'ready') return;
    // Supabase advises against awaiting its own calls inside this callback.
    setTimeout(() => load(session), 0);
  });
}

export function reloadSession() {
  if (!supabase) return Promise.resolve();
  set({ status: 'loading', profile: state.profile });
  return supabase.auth.getSession().then(({ data }) => load(data.session));
}

export async function signOut() {
  if (!supabase) return;
  await supabase.auth.signOut({ scope: 'local' });
  generation += 1;
  set({ status: 'signed_out', profile: null });
}

// { status: 'loading'|'signed_out'|'ready'|'inactive'|'error', profile }
export function useSession() {
  const [value, setValue] = useState(state);
  useEffect(() => {
    start();
    listeners.add(setValue);
    setValue(state);
    return () => listeners.delete(setValue);
  }, []);
  return value;
}
