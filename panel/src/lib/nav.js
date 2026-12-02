// Which tabs and "Diğer" items a member sees. The server enforces every permission again;
// this only decides what is worth showing.
const has = (profile, ...grants) => grants.some((grant) => profile.grants.includes(grant));

export function menuFor(profile) {
  const tabs = [
    { id: 'today', label: 'Bugün', path: '/panel/' },
    { id: 'tasks', label: 'İşlerim', path: '/panel/islerim/' },
    { id: 'calendar', label: 'Takvim', path: '/panel/takvim/' },
    { id: 'more', label: 'Diğer', path: '/panel/diger/' },
  ];
  const more = [
    { id: 'announcements', label: 'Duyurular', path: '/panel/duyurular/' },
    { id: 'resources', label: 'Kaynaklar', path: '/panel/kaynaklar/' },
    { id: 'weekly', label: 'Haftalık not', path: '/panel/haftalik/' },
  ];
  if (has(profile, 'pm')) {
    more.push({ id: 'blockers', label: 'Bekleyen işler', path: '/panel/bekleyen/' });
    more.push({ id: 'friday', label: 'Cuma kapanışı', path: '/panel/cuma/' });
  }
  if (has(profile, 'author', 'publisher')) more.push({ id: 'news', label: 'Haberler', path: '/panel/haberler/' });
  if (has(profile, 'publisher')) more.push({ id: 'desk', label: 'Yayın masası', path: '/panel/yayin/' });
  if (has(profile, 'publisher', 'media', 'mentor', 'pm')) more.push({ id: 'media', label: 'Medya', path: '/panel/medya/' });
  if (has(profile, 'admin')) more.push({ id: 'members', label: 'Üyeler', path: '/panel/uyeler/' });
  more.push({ id: 'logout', label: 'Çıkış', path: null });
  return { tabs, more };
}
