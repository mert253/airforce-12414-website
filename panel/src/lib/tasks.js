// Task vocabulary shared by screens. Plan 02 Task 4 adds the cycle check, allowed status changes
// and validation here; only the status words are needed so far.
const STATUS_LABELS = {
  open: 'Açık',
  in_progress: 'Çalışılıyor',
  waiting: 'Bekliyor',
  review: 'Kontrolde',
  done: 'Tamam',
};

export function statusLabel(status) {
  return STATUS_LABELS[status] || status;
}
