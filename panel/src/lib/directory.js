// The team directory (names and subteams, never e-mail) for owner pickers and attendance lists.
import { useEffect, useState } from 'preact/hooks';
import { supabase } from './supabase.js';

export function useDirectory() {
  const [state, setState] = useState({ status: 'loading', list: [] });
  useEffect(() => {
    let stopped = false;
    supabase.rpc('member_directory').then(({ data, error }) => {
      if (stopped) return;
      setState(error ? { status: 'error', list: [] } : { status: 'ready', list: data || [] });
    });
    return () => { stopped = true; };
  }, []);
  return state;
}

export const nameMap = (list) => Object.fromEntries(list.map((member) => [member.id, member.display_name]));

export const FAILED = 'İşlem tamamlanamadı. Biraz sonra tekrar deneyin.';

// Turns a Supabase error into a Turkish sentence; the database's own codes are never shown.
export function errorText(error) {
  const text = `${error?.message || ''} ${error?.code || ''}`;
  if (/dependency_cycle/.test(text)) return 'Bu bağımlılık bir döngü oluşturur: iki iş birbirini bekleyemez.';
  if (/waiting_needs_reason/.test(text)) return 'Bekleyen işin nedeni gerekli: bekleyeceği ekibi seçin ya da bir bağımlılık ekleyin.';
  if (/meeting_cancelled/.test(text)) return 'Bu toplantı iptal edildi.';
  if (/task_done/.test(text)) return 'Bu iş zaten tamamlanmış.';
  if (/task_not_found/.test(text)) return 'Bu iş bulunamadı.';
  if (/field_not_allowed/.test(text)) return 'Bu alanı yalnız ekip lideri değiştirebilir.';
  if (/42501|permission denied|row-level security/.test(text)) return 'Bu işlem için yetkiniz yok.';
  return FAILED;
}
