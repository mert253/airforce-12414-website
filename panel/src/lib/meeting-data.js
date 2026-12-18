// Meeting writes shared by the calendar, the meeting page and Bugün.
// RSVP and attendance grants allow updating only the answer column, so a PostgREST upsert (which
// also sets the key columns on conflict) would be refused; update first, insert when no row exists.
import { supabase } from './supabase.js';

export const RSVP_LABELS = { yes: 'Katılacağım', no: 'Katılamayacağım', maybe: 'Belirsiz' };

async function writeRow(table, keys, column, value) {
  const updated = await supabase.from(table).update({ [column]: value }).match(keys).select(Object.keys(keys)[0]);
  if (updated.error || updated.data.length > 0) return { error: updated.error };
  const inserted = await supabase.from(table).insert({ ...keys, [column]: value });
  if (inserted.error?.code === '23505') {
    // Another tab inserted the row in between.
    return supabase.from(table).update({ [column]: value }).match(keys);
  }
  return { error: inserted.error };
}

export function saveRsvp(meetingId, memberId, response) {
  return writeRow('meeting_rsvps', { meeting_id: meetingId, member_id: memberId }, 'response', response);
}

export function saveAttendance(meetingId, memberId, attended) {
  return writeRow('meeting_attendance', { meeting_id: meetingId, member_id: memberId }, 'attended', attended);
}
