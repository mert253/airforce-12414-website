// Small pure helpers shared by the task and meeting forms.

// Id of the control that should take focus after a failed validation: the first error, in the
// order the fields appear on screen. `ids` maps an error key to a focusable element id.
export function firstInvalidId(errors, order, ids) {
  const key = order.find((name) => errors[name]);
  return key ? ids[key] || null : null;
}

// Error list for the summary, in on-screen order: [{ key, id, message }].
export function errorSummary(errors, order, ids) {
  return order.filter((name) => errors[name]).map((name) => ({ key: name, id: ids[name], message: errors[name] }));
}

// A person who leads exactly one team has nothing to choose: preselect it. Otherwise leave blank.
export function onlyChoice(teams) {
  return teams.length === 1 ? teams[0].slug : '';
}

// Suggested end time one hour after `start` ('HH:MM'); '' when that would pass midnight.
export function suggestEnd(start) {
  const match = /^(\d{2}):(\d{2})$/.exec(start || '');
  if (!match) return '';
  const hour = Number(match[1]) + 1;
  return hour > 23 ? '' : `${String(hour).padStart(2, '0')}:${match[2]}`;
}

// "Davet edilecek" sentence for the meeting form.
export function inviteSummary(selected, teams, wholeTeamAllowed) {
  if (selected.length === 0) return wholeTeamAllowed ? 'Davet edilecek: tüm takım.' : 'Henüz ekip seçilmedi.';
  const names = selected.map((slug) => teams.find((team) => team.slug === slug)?.name || slug);
  return `Davet edilecek: ${names.join(', ')}.`;
}
