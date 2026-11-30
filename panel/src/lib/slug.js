// Article addresses (/gunluk/<slug>/). Same rule as the articles.slug check in the database.
const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const MAX = 80;
const TURKISH = { ı: 'i', İ: 'i', I: 'i', ş: 's', Ş: 's', ğ: 'g', Ğ: 'g', ç: 'c', Ç: 'c', ö: 'o', Ö: 'o', ü: 'u', Ü: 'u' };

export const isValidSlug = (value) => typeof value === 'string' && value.length <= MAX && SLUG.test(value);

export function slugify(title) {
  const ascii = String(title ?? '')
    .replace(/[ıİIşŞğĞçÇöÖüÜ]/g, (char) => TURKISH[char])
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .toLowerCase();
  return ascii.replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, MAX).replace(/-+$/, '');
}
