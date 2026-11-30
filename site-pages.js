import { siteConfig as content } from './site-config.js';
import { readFileSync } from 'node:fs';
import { localizedPath, localizeRecord, siteContent, translator } from './locale.js';
import { renderHomeHero } from './home-hero.js';
import { icon } from './icons.js';
import { selectUpcomingEvent, formatContentDate, eventPhase } from './season-utils.js';
import { availableIn, buildContentRoutes, contentRoutes, renderContent, phaseEyebrow, publishedRecords, journalCategory, eventPath, safeImageSrc, safeObjectPosition, responsiveSources, newestDate, newestYear } from './content-pages.js';

const teamName = 'AIR FORCE #12414';
const organization = 'Ankara İstech Robotics';
const logoPath = '/assets/logo-440.webp';
// The logo shows at 112-152px, so screens at 1x or 1.5x pixel density do not need the 440px file.
const logoSrcset = '/assets/logo-220.webp 220w, /assets/logo-320.webp 320w, /assets/logo-440.webp 440w';
// Read the original script bytes so the bundler cannot change the hosting CSP hash.
const loaderBootstrap = readFileSync(new URL('./page-loader-bootstrap.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n').trim();
const e = (value) => String(value ?? '').replace(/[&<>"']/g, char => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[char]);
const published = items => publishedRecords(items).filter(item => /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(item.slug || '') && String(item.title || item.name || '').trim());
const availableContent = new Set(contentRoutes.filter(route => !route.noindex).map(route => route.path));

function url(value) {
  if (typeof value !== 'string' || /[\x00-\x20\\]/.test(value)) return '';
  if (value.startsWith('/') && !value.startsWith('//')) return value;
  try { const parsed = new URL(value); return ['https:', 'http:', 'mailto:'].includes(parsed.protocol) ? value : ''; } catch { return ''; }
}
function a(label, href, attributes = '') {
  const safe = url(href);
  return safe ? `<a href="${e(safe)}" ${attributes}>${label}</a>` : `<span>${label}</span>`;
}
function dims(w, h) { return Number.isInteger(w) && w > 0 && Number.isInteger(h) && h > 0 ? ` width="${w}" height="${h}"` : ''; }
function img(src, alt, cls = '', w, h, lazy = true, extra = '') {
  return safeImageSrc(src) ? `<img src="${e(safeImageSrc(src))}" alt="${e(alt)}" class="${cls}"${cls==='team-photo-image' ? ` style="object-position:${e(safeObjectPosition(content.teamPhotoPosition))}"` : ''}${dims(w,h)}${extra} ${lazy ? 'loading="lazy"' : 'fetchpriority="high"'} decoding="async">` : '';
}
// On the home page the photo sits inside the first screen at every width (about 480-650px from the top),
// so it loads right away at high priority, and phones pick a smaller file from the optional sources.
function teamPhoto(content) {
  const srcset = responsiveSources(content.teamPhotoSources);
  const photo = img(content.teamPhoto, content.teamPhotoAlt, 'team-photo-image', content.teamPhotoWidth, content.teamPhotoHeight, false,
    srcset ? ` srcset="${e(srcset)}" sizes="(min-width: 1256px) 1160px, 92vw"` : '');
  return photo ? `<figure class="home-team-photo" data-team-photo>
    <div class="photo-stage">${photo}</div>
    <figcaption>${teamName} · ${e(content.school.name)}</figcaption>
  </figure>` : '';
}
// Until the real photo exists the 16:9 frame is plain markup and CSS: no image request, nothing to decode.
function teamPhotoPlaceholder(t) {
  return `<figure class="home-team-photo">
    <div class="photo-stage photo-stage--empty"><span>${icon('camera')}${t('Takım fotoğrafı', 'Team photo')}</span></div>
  </figure>`;
}
function sponsorMark(sponsor) {
  return `<div class="home-partner">
    ${a(img(sponsor.logo, sponsor.name, '', sponsor.width, sponsor.height) || `<strong>${e(sponsor.name)}</strong>`, sponsor.url, 'target="_blank" rel="noopener"')}
    <span>${e(sponsor.role)}</span>
  </div>`;
}

function agendaLinks(t, event) {
  const links = [];
  if (availableContent.has('/etkinlikler/')) links.push([t('Etkinlikler', 'Events'), '/etkinlikler/']);
  const path = eventPath(event);
  if (path) links.push([event.title, path]);
  if (availableContent.has('/gunluk/')) links.push([t('Haberler', 'News'), '/gunluk/']);
  return links;
}
function teamArchiveLinks(t) {
  return [
    [t('Tarihçe', 'History'), '/takim/tarihce/'],
    [t('Başarılar', 'Awards'), '/takim/basarilar/'],
    [t('Toplumsal etki', 'Community impact'), '/toplumsal-etki/'],
    [t('Kaynaklar', 'Resources'), '/kaynaklar/'],
  ].filter(([, path]) => availableContent.has(path));
}
const galleryLinks = t => [[t('Takım galerisi', 'Team gallery'), '/galeri/'], [t('Proje galerisi', 'Project gallery'), '/proje-galerisi/']];

function homeContent(lang = 'tr', data) {
  const t = translator(lang);
  const content = data ? localizeRecord(data, lang) : siteContent(lang);
  const event = selectUpcomingEvent(content.events);
  const photo = teamPhoto(content);
  const robot = published(content.robots).sort(newestYear)[0];
  const news = published(content.news).filter(item => availableIn(item, lang)).sort(newestDate).slice(0, 3);
  const robotPhoto = robot && img(robot.image, robot.imageAlt || robot.name, 'robot-stage-image', robot.imageWidth, robot.imageHeight);
  const explore = teamArchiveLinks(t).filter(([, href]) => ['/toplumsal-etki/', '/kaynaklar/'].includes(href));
  const updated = formatContentDate(content.season?.updatedAt, lang);
  const hasSponsors = content.sponsors.length > 0;

  return `<section class="home-photo" aria-labelledby="team-photo-title"><div class="container">
    <div class="section-heading home-photo-heading"><h2 id="team-photo-title">${t('Takımımız', 'Our team')}</h2>
      <a class="text-link" href="/takim/">${t('Takımı tanıyın', 'Meet the team')}${icon()}</a>
    </div>${photo || teamPhotoPlaceholder(t)}</div></section>
  <section class="section home-season-feature" id="sezon"><div class="container">
    ${robot ? `<div class="editorial-label"><span>${t('Robotlar ve sezon', 'Robots and season')}</span></div>` : ''}
    <div class="season-feature-grid">
      <div class="season-feature-title">
        <h2>${e(content.season?.year || '2027')}</h2>
        <p class="season-subtitle">${e(content.season?.status || t('Sezon durumu', 'Season status'))}</p>
        <p class="season-description">${e(content.season?.description || content.seasonStatus)}</p>
        <p class="season-frc-note">${t('FIRST Robotics Competition: lise takımlarının her sezon yeni bir oyun için robot geliştirdiği uluslararası program.', 'FIRST Robotics Competition: an international program where high school teams build robots for a new game each season.')} <a class="text-link" href="/frc/">${t('FIRST ve FRC hakkında', 'About FIRST and FRC')}${icon()}</a></p>
        ${updated ? `<dl class="home-season-summary"><div><dt>${t('Son güncelleme', 'Last updated')}</dt><dd><time datetime="${e(content.season.updatedAt)}">${e(updated)}</time></dd></div></dl>` : ''}
        <a class="text-link" href="/robotlar/">${t('Sezon sayfası', 'Season page')}${icon()}</a>
      </div>
      ${event ? `<article class="season-event">
        ${phaseEyebrow(t, event, 'home')}
        <h3>${e(event.title)}</h3>
        <p class="season-date">${e(event.date)}</p>
        <p class="season-location">${e(event.location)}</p>
        <div class="event-countdown" data-countdown-start="${e(event.startDate)}" data-countdown-end="${e(event.endDate)}" aria-live="off" hidden></div>
        <div class="entry-actions">${eventPath(event) ? `<a class="text-link" href="${eventPath(event)}">${t('Etkinlik ayrıntıları', 'Event details')}${icon()}</a>` : ''}${a(t('Resmî etkinlik bilgisi', 'Official event information') + icon('external'), event.url, 'class="text-link" target="_blank" rel="noopener"')}</div>
      </article>` : ''}
    </div>
  </div></section>
  ${robot ? `<section class="section home-robot"><div class="container home-robot-grid">
    <div class="home-robot-copy"><h2>${e(robot.name || robot.title)}</h2>${robot.description ? `<p>${e(robot.description)}</p>` : ''}<a class="text-link" href="/robotlar/${e(robot.slug)}/">${t('Robotun teknik ayrıntıları', 'Robot specifications')}${icon()}</a></div>
    ${robotPhoto ? `<div class="robot-stage">${robotPhoto}</div>` : ''}
  </div></section>` : ''}
  <section class="section home-partners" id="sponsorlar"><div class="container">
    <div class="partners-layout"><div><h2>${hasSponsors ? t('Sponsorlarımız<br>ve kurumlar', 'Sponsors and<br>organizations') : t('Okulumuz ve<br>FRC organizatörü', 'Our school and<br>FRC organizer')}</h2><a class="text-link" href="/sponsorluk/">${hasSponsors ? t('Sponsorlarımız', 'Our sponsors') : t('Kurumları tanıyın', 'Meet the organizations')}${icon()}</a></div><div class="partner-marks">${[...content.sponsors, content.schoolMark, content.frcOrganizer].map(sponsorMark).join('')}</div></div>
    <div class="home-support"><div><h3>${t('AIR FORCE’a destek olun', 'Support AIR FORCE')}</h3><p>${t('Malzeme, üretim hizmeti veya yarışma desteği için bizimle iletişime geçin.', 'Get in touch to support the team with materials, manufacturing services or competition costs.')}</p></div><a class="button button-gold" href="/destek-ol/">${t('Sponsor olun', 'Sponsor the team')}</a></div>
  </div></section>
  ${explore.length ? `<section class="section home-explore"><div class="container">
    <h2 class="section-heading">${t('Takım arşivi', 'Team archive')}</h2><div class="explore-grid">
      ${explore.map(([label, href]) => `<a class="explore-card" href="${href}"><h3>${label}</h3>${icon()}</a>`).join('')}
    </div>
  </div></section>` : ''}
  ${news.length ? `<section class="section home-news"><div class="container">
    <div class="section-heading"><h2>${t('Haberler', 'News')}</h2><a class="text-link" href="/gunluk/">${t('Tüm yazılar', 'All posts')}${icon()}</a></div>
    <div class="content-grid cols-3">${news.map(item => { const date = formatContentDate(item.date, lang); return `<article class="content-card">
      ${item.image ? `<div class="card-media">${img(item.image, item.imageAlt || item.title)}</div>` : ''}
      <div class="card-body"><div class="article-meta">${date ? `<time class="news-date" datetime="${e(item.date)}">${e(date)}</time>` : ''}<span class="tag">${e(journalCategory(item.category, lang))}</span></div><h3><a href="/gunluk/${e(item.slug)}/">${e(item.title)}</a></h3>${item.summary ? `<p>${e(item.summary)}</p>` : ''}</div>
    </article>`; }).join('')}</div>
  </div></section>` : ''}`;
}

// The home title and description carry the team's identity: name and number, city and what kind of team it is.
function homeTitle(lang) {
  return translator(lang)(`${teamName} | Ankara FRC Robotik Takımı`, `${teamName} | FRC Robotics Team in Ankara`);
}
function homeDescription(lang) {
  const t = translator(lang);
  const year = siteContent(lang).season?.year || 2027;
  return t(`${teamName}, İSTEK Ankara Okulları’nın FIRST Robotics Competition (FRC) robotik takımı. Ankara’dan ${year} sezonuna hazırlanıyoruz.`,
    `${teamName} is the FIRST Robotics Competition (FRC) robotics team of İSTEK Ankara Schools in Ankara, Türkiye, preparing for the ${year} season.`);
}

// A news article exists in the languages it was released in; every other page exists in both.
const pageLanguages = route => route.kind === 'article' && Array.isArray(route.item?.languages) ? [...route.item.languages] : ['tr', 'en'];
function buildPages(lang, data = content) {
  const t = translator(lang);
  const routes = lang === 'tr' && data === content ? contentRoutes : buildContentRoutes(data, lang);
  const own = data !== content;
  return [
    {path:'/', title:t('Ana Sayfa', 'Home'), description:homeDescription(lang), body:()=>homeContent(lang, own ? data : undefined)},
    ...routes.map(route => ({...route,alternateLangs:pageLanguages(route),body:()=>renderContent(route.kind,route.item,lang,data)})),
    {path:'/404.html',title:t('Sayfa bulunamadı', 'Page not found'),hidden:true,description:t('Bu adreste bir sayfa bulunamadı.', 'There is no page at this address.'),body:()=>`<div class="not-found"><p class="lead">${t('Aradığınız sayfa taşınmış ya da hiç var olmamış olabilir. Ana sayfadan devam edebilirsiniz.', 'The page you’re looking for may have moved or may never have existed. You can continue from the home page.')}</p><div class="entry-actions"><a class="button button-gold" href="/">${t('Ana sayfaya dön', 'Back to home')}</a><a class="text-link" href="/robotlar/">${t('Sezon sayfası', 'Season page')}${icon()}</a><a class="text-link" href="/iletisim/">${t('İletişim', 'Contact')}${icon()}</a></div>${lang === 'tr' ? '<p lang="en" class="not-found-en">Page not found. <a class="text-link" href="/en/">Go to the English site</a></p>' : ''}</div>`},
  ].map(page => {
    const path = localizedPath(page.path, lang);
    return {alternateLangs:['tr', 'en'], ...page, lang, originalPath:page.path, path, file:path.slice(1) + (path.endsWith('/') ? 'index.html' : '')};
  });
}

// Pages for a given content set; the build uses siteConfig after vite.config.js put the released news in it.
// Each page keeps the Turkish paths of its own set (sitePaths), so English links are rewritten for that set.
export function buildSitePages(data = content) {
  const list = ['tr', 'en'].flatMap(lang => buildPages(lang, data));
  const sitePaths = new Set(list.filter(page => page.lang === 'tr').map(page => page.path));
  return list.map(page => ({ ...page, sitePaths }));
}
export const pages = buildSitePages();
const originalPaths = pages[0].sitePaths;

export function pageLinks(html, lang, paths = originalPaths) {
  if (lang !== 'en') return html;
  // Scope URL conversion to HTML href attributes and known page routes; files and hashes stay intact.
  return html.replace(/(\shref=")(\/(?!\/)[^"#?]*)([^\"]*)"/g, (all, prefix, path, suffix) =>
    paths.has(path) ? `${prefix}${localizedPath(path, lang)}${suffix}"` : all);
}
function navHTML(page) {
  const t = translator(page.lang);
  const teamLinks = [
    [t('Biz kimiz?', 'About the team'), '/takim/'],
    [t('İSTEK Ankara Okulları', 'İSTEK Ankara Schools'), '/takim/#okulumuz'],
  ];
  if (publishedRecords(content.subteams).length) teamLinks.splice(1, 0, [t('Takım nasıl çalışıyor?', 'How the team works'), '/takim/#calisma-alanlari']);
  if (publishedRecords(content.students).length) teamLinks.push([t('Öğrenciler', 'Students'), '/takim/#ekip']);
  if (publishedRecords(content.mentors).length) teamLinks.push([t('Mentorlar', 'Mentors'), '/takim/#mentorlar']);
  teamLinks.push(...teamArchiveLinks(t).filter(([, href]) => href !== '/kaynaklar/'));
  const robotLinks = [[t('Sezona genel bakış', 'Season overview'), '/robotlar/']];
  if (published(content.robots).length) robotLinks.push([t('Robot arşivi', 'Robot archive'), '/robotlar/#robot-arsivi']);
  const link = ([label, href], cls = 'nav-link') =>
    `<a href="${href}" class="${cls}${page.originalPath === href ? ' is-active' : ''}"${page.originalPath === href ? ' aria-current="page"' : ''}>${e(label)}</a>`;
  const isCurrent = ([, href]) => { const base = href.split('#')[0]; const here = page.originalPath || page.path || ''; return base === here || (base !== '/' && here.startsWith(base)); };
  const group = (label, links) => `<details class="nav-group"${links.some(isCurrent) ? ' data-current' : ''}>
    <summary>${e(label)}<svg viewBox="0 0 20 20" aria-hidden="true"><path d="m5 7 5 5 5-5"/></svg></summary>
    <div class="nav-dropdown">${links.map(item => link(item, 'nav-sub-link')).join('')}</div>
  </details>`;
  const agenda = agendaLinks(t, selectUpcomingEvent(siteContent(page.lang).events));
  const robotsLabel = t('Sezon ve robotlar', 'Season and robots');
  return group(t('Takımımız', 'Our team'), teamLinks) + (robotLinks.length > 1 ? group(robotsLabel, robotLinks) : link([robotsLabel, '/robotlar/'])) +
    link(['FIRST & FRC', '/frc/']) +
    (agenda.length > 1 ? group(t('Gündem', 'News & events'), agenda) : agenda.length ? link(agenda[0]) : '') +
    group(t('Galeriler', 'Galleries'), galleryLinks(t)) +
    (availableContent.has('/kaynaklar/') ? link([t('Kaynaklar', 'Resources'), '/kaynaklar/']) : '') +
    group(t('Sponsorlar', 'Sponsors'), [[t('Sponsorlarımız', 'Our sponsors'), '/sponsorluk/'], [t('Sponsor olun', 'Sponsor the team'), '/destek-ol/']]) +
    link([t('İletişim', 'Contact'), '/iletisim/']);
}
function publicUrl(path) {
  try { const base=new URL(content.siteUrl);return base.protocol==='https:' ? new URL(path,base).href : ''; } catch {return '';}
}
function footerNavigation(t) {
  const teamLinks = [[t('Takımımız', 'Our team'), '/takim/'], [t('Sezon ve robotlar', 'Season and robots'), '/robotlar/'], ['FIRST & FRC', '/frc/'], ...teamArchiveLinks(t)];
  const agenda = agendaLinks(t).filter(([, href]) => ['/etkinlikler/', '/gunluk/'].includes(href));
  const links = items => items.map(([label, href]) => a(e(label), href)).join('');
  return `<nav aria-label="${t('Takım bağlantıları', 'Team links')}"><h2>${t('Takım', 'Team')}</h2>${links(teamLinks)}</nav>
    ${agenda.length ? `<nav aria-label="${t('Gündem bağlantıları', 'News and events links')}"><h2>${e(t('Gündem', 'News & events'))}</h2>${links(agenda)}</nav>` : ''}
    <nav aria-label="${t('Galeri bağlantıları', 'Gallery links')}"><h2>${t('Galeriler', 'Galleries')}</h2>${links(galleryLinks(t))}</nav>
    <nav aria-label="${t('Destek ve iletişim', 'Support and contact')}"><h2>${t('Destek ve iletişim', 'Support and contact')}</h2>
      ${links([[t('Sponsorlarımız', 'Our sponsors'), '/sponsorluk/'], [t('Sponsor olun', 'Sponsor the team'), '/destek-ol/'], [t('İletişim', 'Contact'), '/iletisim/']])}
    </nav>`;
}
function siteHeader(page) {
  const lang = page.lang || 'tr';
  const t = translator(lang);
  const otherLang = t('en', 'tr');
  // Without a version in the other language the switch opens that language's section (the news list).
  const target = page.hidden ? '/' : (page.alternateLangs || ['tr', 'en']).includes(otherLang) ? (page.originalPath || page.path) : (page.parent?.path || '/');
  const alternate = localizedPath(target, otherLang);
  return `<div class="page-loader" aria-hidden="true">
    <div class="page-loader-content">
      <div class="page-loader-emblem"><img class="page-loader-pegasus" src="/assets/pegasus-480.webp" alt="" width="480" height="480" fetchpriority="high" decoding="sync"><span class="page-loader-shine"></span></div>
      <p class="page-loader-brand">AIR <span>FORCE</span></p><span class="page-loader-number">FRC 12414</span>
    </div>
  </div>
  <div id="top" aria-hidden="true"></div>
  <a class="skip-link" href="#main">${t('İçeriğe geç', 'Skip to content')}</a>
  <header class="site-header">
    <div class="container header-inner">
      <a class="brand" href="${localizedPath('/', lang)}" aria-label="${t('AIR FORCE ana sayfa', 'AIR FORCE home')}"><img src="${logoPath}" srcset="${logoSrcset}" sizes="(max-width: 980px) 120px, 136px" alt="" width="440" height="197"></a>
      <button class="menu-toggle" type="button" aria-expanded="false" aria-controls="navigation" aria-label="${t('Menüyü aç', 'Open menu')}" hidden>
        <span>${t('Menü', 'Menu')}</span><i aria-hidden="true"></i>
      </button>
      <nav id="navigation" aria-label="${t('Ana menü', 'Main menu')}">${pageLinks(navHTML(page), lang, page.sitePaths)}</nav>
      <a class="language-switch" href="${e(alternate)}" hreflang="${otherLang}" lang="${otherLang}" aria-label="${t('EN – Switch to English', 'TR – Türkçeye geç')}">${t('EN', 'TR')}</a>
    </div>
  </header>`;
}
function siteFooter(lang) {
  const t = translator(lang);
  const content = siteContent(lang);
  return `<footer class="site-footer">
    <figure class="footer-location">
      <div class="container footer-location-inner">
        <figcaption class="footer-location-caption">
          <span>Ankara</span>
          <small>Türkiye</small>
        </figcaption>
        <div class="footer-skyline">
          <img src="/assets/ankara-skyline-1000.webp" alt="${t('Ankara silüeti: Kocatepe Camii, Hitit Güneşi, Atakule ve Anıtkabir', 'Ankara skyline: Kocatepe Mosque, Hittite Sun, Atakule and Anıtkabir')}" width="1000" height="326" loading="lazy" decoding="async">
        </div>
      </div>
    </figure>
    <div class="container">
      <div class="footer-main">
        <div class="footer-identity">
          <a href="${localizedPath('/', lang)}" class="footer-brand"><img src="${logoPath}" srcset="${logoSrcset}" sizes="152px" alt="AIR FORCE Ankara İstech Robotics" width="440" height="197" loading="lazy"></a>
          <p>${e(content.school.name)}<br>FIRST Robotics Competition · #12414</p>
          <div class="footer-contact">
            <span class="footer-email-row">${a(e(content.email) + icon('mail'), `mailto:${content.email}`)}${content.emailIsPlaceholder ? '' : `<span class="copy-email-wrap"><button type="button" class="copy-email-btn copy-email-btn--dark" data-copy-email="${e(content.email)}" aria-label="${e(t('E-posta adresini kopyala', 'Copy email address'))}"><svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg><span>${t('Kopyala', 'Copy')}</span></button><span class="sr-only" role="status" aria-live="polite" data-copy-status></span></span>`}</span>
            ${a('Instagram' + icon('external'), content.instagram, 'target="_blank" rel="noopener"')}
          </div>
        </div>
        ${pageLinks(footerNavigation(t), lang)}
      </div>
      <div class="footer-bottom"><div class="footer-legal"><span>© <span data-current-year>${new Date().getFullYear()}</span> AIR FORCE #12414</span><a href="${localizedPath('/kvkk/', lang)}">${t('KVKK', 'Personal Data Protection')}</a><a href="/panel/">${t('Üye girişi', 'Member login')}</a></div><a href="#top">${t('Sayfanın başına dön', 'Back to top')}${icon('up')}</a></div>
    </div>
  </footer>
  <button type="button" class="back-to-top" data-back-to-top aria-label="${t('Sayfanın başına dön', 'Back to top')}" hidden>${icon('up')}</button>
  <dialog class="lightbox" aria-label="${t('Galeri fotoğrafı', 'Gallery photo')}">
    <div class="lightbox-toolbar"><span class="lightbox-position"></span><button type="button" class="lightbox-close" aria-label="${t('Fotoğrafı kapat', 'Close photo')}">${t('Kapat', 'Close')} ${icon('close')}</button></div>
    <div class="lightbox-stage"><button type="button" class="lightbox-prev" aria-label="${t('Önceki fotoğraf', 'Previous photo')}">${icon('previous')}</button><img class="lightbox-image" alt=""><button type="button" class="lightbox-next" aria-label="${t('Sonraki fotoğraf', 'Next photo')}">${icon()}</button></div>
    <p class="lightbox-caption"></p>
  </dialog>
  <script type="module" src="/main.js"></script>`;
}
function pageIntroduction(page) {
  if (page.kind === 'resources' && page.noindex) return '';
  const t = translator(page.lang);
  const introductions = {
    team: t('Ankara İstech Robotics Force. İSTEK Ankara Okulları’nın FIRST Robotics Competition takımı.', 'Ankara İstech Robotics Force, the FIRST Robotics Competition team of İSTEK Ankara Schools.'),
    events: t('AIR FORCE’un katıldığı FRC etkinlikleri: tarih, konum ve resmî bağlantılar.', 'The FRC events AIR FORCE takes part in: dates, venues and official links.'),
    news: t('Takımdan haberler, özel günler, FRC gelişmeleri ve teknik yazılar.', 'Team news, special days, FRC updates and technical posts.'),
    robots: t('AIR FORCE’un sezonları, robot geliştirme çalışmaları ve yarışma takvimi.', 'AIR FORCE seasons, robot development and competition schedule.'),
    sponsors: t('Robot geliştirme ve yarışma hazırlıklarımızı destekleyen kurumlarla tanışın.', 'Meet the organizations that support our robot development and competition preparation.'),
    support: t('Malzeme, üretim ve yarışma desteğinizle öğrencilerin mühendislik çalışmalarına katkı sağlayın.', 'Help students build and compete by supporting materials, manufacturing or competition costs.'),
    frc: t('Bir mühendislik problemi, bir robot ve birlikte çalışan takımlar.', 'An engineering challenge, a robot and teams working together.'),
    contact: t('Takım çalışmaları ve sponsorluk için bize ulaşın.', 'Contact us about team projects and sponsorship.'),
    gallery: t('AIR FORCE’un takım, atölye ve yarışma fotoğrafları ile videoları.', 'AIR FORCE photos and videos from the team, workshop and competitions.'),
    projectGallery: t('AIR FORCE’un sosyal sorumluluk çalışmalarından fotoğraflar.', 'Photos from AIR FORCE community outreach projects.'),
    resources: t('FRC takımlarının kendi çalışmalarına uyarlayabileceği dosyalar.', 'Files that FRC teams can adapt for their own work.'),
  };
  return introductions[page.kind] ? `<p>${e(introductions[page.kind])}</p>` : '';
}
function eventSchema(event, pageUrl, organizer) {
  const detail = eventPath(event);
  const eventUrl = (detail && pageUrl) || (url(event.url) ? event.url : '');
  const ogImage = publicUrl('/assets/og-image.jpg');
  return {
    '@type': 'Event',
    name: event.title,
    startDate: event.startDate,
    endDate: event.endDate,
    eventAttendanceMode: 'https://schema.org/OfflineEventAttendanceMode',
    // schema.org has no "completed" status, so a finished event keeps its dates and drops the status.
    ...(eventPhase(event) !== 'ended' ? { eventStatus: 'https://schema.org/EventScheduled' } : {}),
    location: {
      '@type': 'Place',
      name: event.location,
      ...(event.city ? { address: { '@type': 'PostalAddress', addressLocality: event.city, addressCountry: event.country || 'TR' } } : {}),
    },
    ...(event.summary ? { description: event.summary } : {}),
    ...(ogImage ? { image: ogImage } : {}),
    ...(eventUrl ? { url: eventUrl } : {}),
    ...(detail && url(event.url) ? { sameAs: event.url } : {}),
    organizer,
  };
}
function buildStructuredData(page, lang) {
  const t = translator(lang);
  const localized = siteContent(lang);
  const originalPath = page.originalPath || page.path;
  const home = originalPath === '/';
  const graph = [];

  if (home) {
    graph.push({
      '@type': 'Organization',
      name: teamName,
      alternateName: organization,
      email: localized.email,
      parentOrganization: { '@type': 'EducationalOrganization', name: localized.school.name, url: localized.school.url },
      address: { '@type': 'PostalAddress', addressLocality: 'Ankara', addressCountry: 'TR' },
      sameAs: [localized.instagram],
      ...(publicUrl('/') ? { url: publicUrl('/'), logo: publicUrl(logoPath) } : {}),
    });
  } else if (!page.hidden) {
    const homeUrl = publicUrl(localizedPath('/', lang));
    const currentUrl = publicUrl(page.path);
    graph.push({
      '@type': 'BreadcrumbList',
      itemListElement: [
        { '@type': 'ListItem', position: 1, name: t('Ana sayfa', 'Home'), ...(homeUrl ? { item: homeUrl } : {}) },
        ...(page.parent ? [{ '@type': 'ListItem', position: 2, name: page.parent.title, ...(publicUrl(localizedPath(page.parent.path, lang)) ? { item: publicUrl(localizedPath(page.parent.path, lang)) } : {}) }] : []),
        { '@type': 'ListItem', position: page.parent ? 3 : 2, name: page.title, ...(currentUrl ? { item: currentUrl } : {}) },
      ],
    });
  }

  const organizer = { '@type': 'Organization', name: localized.frcOrganizer.name, url: localized.frcOrganizer.url };
  if (home || page.kind === 'robots') {
    const event = selectUpcomingEvent(localized.events);
    if (event) graph.push(eventSchema(event, eventPath(event) ? publicUrl(localizedPath(eventPath(event), lang)) : '', organizer));
  } else if (page.kind === 'event' && page.item) {
    graph.push(eventSchema(page.item, publicUrl(page.path), organizer));
  }

  if (page.kind === 'contact') {
    const faqs = publishedRecords(localized.faq).filter(item => item.question && item.answer);
    if (faqs.length) {
      graph.push({
        '@type': 'FAQPage',
        mainEntity: faqs.map(item => ({
          '@type': 'Question',
          name: item.question,
          acceptedAnswer: { '@type': 'Answer', text: item.answer },
        })),
      });
    }
  }

  if (!graph.length) return '';
  const payload = graph.length === 1
    ? { '@context': 'https://schema.org', ...graph[0] }
    : { '@context': 'https://schema.org', '@graph': graph };
  return `<script type="application/ld+json">${JSON.stringify(payload).replace(/</g, '\\u003c')}</script>`;
}
export function renderPage(html,page) {
  const lang = page.lang || 'tr';
  const t = translator(lang);
  const originalPath = page.originalPath || page.path;
  const home=originalPath==='/';
  const title=home ? homeTitle(lang) : `${page.title} | ${teamName}`;
  const canonical=publicUrl(page.path);
  const ogImage=publicUrl('/assets/og-image.jpg');
  const noindex = page.hidden || page.noindex;
  const languages = page.alternateLangs || ['tr', 'en'];
  const translated = languages.includes(t('en', 'tr'));
  const alternates = noindex ? '' : [...languages, 'x-default'].map(code => {
    const path = localizedPath(originalPath, code === 'x-default' ? 'tr' : code);
    return `<link rel="alternate" hreflang="${code}" href="${e(publicUrl(path) || path)}" vite-ignore>`;
  }).join('');
  const structuredData = buildStructuredData(page, lang);
  return html
    .replace('<html lang="tr">', `<html lang="${lang}">`)
    .replace('<!-- site-hero -->', () => pageLinks(renderHomeHero(lang), lang, page.sitePaths))
    .replace('<!-- site-head -->',()=>`<meta name="viewport" content="width=device-width, initial-scale=1.0"><meta name="theme-color" content="#0b1728"><meta name="description" content="${e(page.description)}"><title>${e(title)}</title><meta property="og:title" content="${e(title)}"><meta property="og:description" content="${e(page.description)}"><meta property="og:type" content="website"><meta property="og:site_name" content="${teamName}"><meta property="og:locale" content="${t('tr_TR', 'en_GB')}">${translated ? `<meta property="og:locale:alternate" content="${t('en_GB', 'tr_TR')}">` : ''}<meta name="twitter:card" content="${ogImage ? 'summary_large_image' : 'summary'}"><meta name="twitter:title" content="${e(title)}"><meta name="twitter:description" content="${e(page.description)}">${noindex ? '<meta name="robots" content="noindex, follow">':''}${canonical&&!noindex ? `<link rel="canonical" href="${e(canonical)}"><meta property="og:url" content="${e(canonical)}">`:''}${ogImage ? `<meta property="og:image" content="${e(ogImage)}"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${e(t('AIR FORCE #12414: lacivert zeminde Pegasus figürü', 'AIR FORCE #12414: the Pegasus on a navy background'))}"><meta name="twitter:image" content="${e(ogImage)}">`:''}${page.kind === 'article' && page.item?.versionId ? `<meta name="af-content-version" content="${e(page.item.versionId)}">` : ''}${structuredData}<link rel="icon" href="/favicon.ico?v=2" sizes="48x48"><link rel="icon" type="image/png" sizes="32x32" href="/assets/favicon-32.png?v=2"><link rel="icon" type="image/png" sizes="16x16" href="/assets/favicon-16.png?v=2"><link rel="apple-touch-icon" sizes="180x180" href="/assets/apple-touch-icon.png?v=2"><link rel="manifest" href="/manifest.webmanifest?v=2"><link rel="preload" href="/assets/fonts/e4af272ccee01ff0-s.p.woff2" as="font" type="font/woff2" crossorigin><link rel="stylesheet" href="/styles.css">`)
    .replace('<meta charset="UTF-8">', () => `<meta charset="UTF-8"><script>${loaderBootstrap}</script>`)
    .replace('<!-- site-header -->',()=>siteHeader(page))
    .replace('<link rel="stylesheet" href="/styles.css">', '<link rel="stylesheet" href="/styles.css"><link rel="stylesheet" href="/content-extras.css"><link rel="stylesheet" href="/redesign.css"><link rel="stylesheet" href="/page-redesign.css"><link rel="stylesheet" href="/page-loader.css">')
    .replace('<!-- site-content -->',()=>pageLinks(home ? page.body() : `<header class="page-heading"><nav class="breadcrumb" aria-label="${t('Sayfa yolu', 'Breadcrumb')}"><a href="/">${t('Ana sayfa', 'Home')}</a><span aria-hidden="true">/</span>${page.parent ? `<a href="${e(page.parent.path)}">${e(page.parent.title)}</a><span aria-hidden="true">/</span>` : ''}<span>${e(page.title)}</span></nav><h1>${e(page.title)}</h1>${pageIntroduction(page)}</header>${page.body()}`, lang, page.sitePaths))
    .replace('<!-- site-footer -->',()=>siteFooter(lang))
    .replace('</head>', () => `${alternates}</head>`);
}
