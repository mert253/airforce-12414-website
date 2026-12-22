// Panel shell: session gate, routes, and the navigation (left menu on desktop, tabs on mobile).
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';
import { LocationProvider, Route, Router, useLocation } from 'preact-iso';
import { isConfigured, supabase } from './lib/supabase.js';
import { signOut, reloadSession, useSession } from './lib/session.js';
import { menuFor } from './lib/nav.js';
import { bellLabel } from './lib/notifications.js';
import { useUnread } from './lib/notifications-store.js';
import { AuthLayout } from './components/auth-layout.js';
import { BottomNav, SideNav } from './components/bottom-nav.js';
import { LoginScreen } from './screens/login.js';
import { MfaCodeScreen, MfaSetupScreen } from './screens/mfa.js';
import { HomeScreen } from './screens/home.js';
import { MoreScreen } from './screens/more.js';
import { AnnouncementsScreen, AnnouncementFormScreen } from './screens/announcements.js';
import { ResourcesScreen } from './screens/resources.js';
import { BlockersScreen } from './screens/blockers.js';
import { InboxScreen } from './screens/inbox.js';
import { MyWorkScreen } from './screens/my-work.js';
import { TaskFormScreen } from './screens/task-form.js';
import { TaskDetailScreen } from './screens/task-detail.js';
import { CalendarScreen } from './screens/calendar.js';
import { MeetingFormScreen } from './screens/meeting-form.js';
import { MeetingDetailScreen } from './screens/meeting-detail.js';
import { MembersScreen } from './screens/members.js';
import { MediaScreen } from './screens/media.js';
import { NewsListScreen } from './screens/news-list.js';
import { NewArticleScreen } from './screens/news-new.js';
import { WeeklyNoteScreen } from './screens/weekly-note.js';
import { FridayCloseScreen } from './screens/friday-close.js';
import { NewsEditorScreen } from './screens/news-editor.js';
import { NewsDeskScreen } from './screens/news-desk.js';

const LOGIN = '/panel/giris/';
// preact-iso strips trailing slashes from `path`; panel paths are written with one.
// The page a signed-out visitor asked for (a link in a message, say): opened after the sign-in.
let wanted = null;
const withSlash = (path) => (path.endsWith('/') ? path : `${path}/`);

function Loading() {
  return html`
    <main class="auth-screen" id="main" aria-busy="true">
      <p class="panel-brand">A.I.R FORCE 12414</p>
      <p class="auth-loading" role="status">Panel yükleniyor…</p>
    </main>
  `;
}

function NotFound() {
  return html`
    <header class="screen-heading"><h1 class="screen-title" tabindex="-1">Sayfa bulunamadı</h1></header>
    <section class="card"><p class="card-text"><a href="/panel/">Bugün ekranına dön</a></p></section>
  `;
}

function Forbidden() {
  return html`
    <header class="screen-heading"><h1 class="screen-title" tabindex="-1">Yetkiniz yok</h1></header>
    <section class="card"><p class="card-text">Bu sayfa için yetkiniz yok.</p></section>
  `;
}

function useSubteams(enabled) {
  const [subteams, setSubteams] = useState([]);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    supabase.from('subteams').select('slug, name_tr').order('sort').then(({ data }) => {
      setFailed(!data);
      if (data) setSubteams(data.map((row) => ({ slug: row.slug, name: row.name_tr })));
    });
  }, [enabled, attempt]);
  return { subteams, failed, retry: () => setAttempt((n) => n + 1) };
}

// Top bar: the inbox bell. The count is spoken too ("3 okunmamış bildirim"), not only drawn.
function Bell({ here }) {
  const unread = useUnread(here);
  return html`
    <div class="panel-topbar">
      <a class="panel-topbar-brand" href="/panel/">A.I.R FORCE <span class="panel-topbar-number">12414</span></a>
      <a class="bell" href="/panel/gelen/" aria-label=${`Gelen kutusu, ${bellLabel(unread)}`}
        aria-current=${here === '/panel/gelen/' ? 'page' : undefined}>
        <svg class="bell-icon" viewBox="0 0 24 24" width="22" height="22" aria-hidden="true" focusable="false">
          <path d="M12 3a6 6 0 0 0-6 6v3.6L4.4 16a1 1 0 0 0 .9 1.4h13.4a1 1 0 0 0 .9-1.4L18 12.6V9a6 6 0 0 0-6-6zm-2 16a2 2 0 0 0 4 0z" fill="currentColor" />
        </svg>
        <span class="bell-text" aria-hidden="true">Gelen kutusu</span>
        ${unread > 0 && html`<span class="bell-count" aria-hidden="true">${unread > 99 ? '99+' : unread}</span>`}
      </a>
    </div>
  `;
}

function Shell({ profile, here, onSignOut }) {
  const menu = menuFor(profile);
  const { subteams, failed: subteamsFailed, retry: retrySubteams } = useSubteams(true);
  const subteamNames = Object.fromEntries(subteams.map((item) => [item.slug, item.name]));
  const isAdmin = profile.grants.includes('admin');
  const isPm = profile.grants.includes('pm');
  const canReadNews = ['author', 'publisher', 'media', 'mentor', 'pm'].some((grant) => profile.grants.includes(grant));
  const canWriteNews = ['author', 'publisher'].some((grant) => profile.grants.includes(grant));
  const canPublish = profile.grants.includes('publisher');
  const canManageMedia = ['publisher', 'media', 'mentor', 'pm'].some((grant) => profile.grants.includes(grant));
  const main = useRef(null);
  const first = useRef(true);

  // Move focus to the new screen's heading after in-app navigation (not on first load).
  useEffect(() => {
    if (first.current) { first.current = false; return; }
    main.current?.querySelector('h1')?.focus();
  }, [here]);

  // Keyboard activation of the skip link lands on the screen heading (or <main> itself when a
  // screen has none), not before the top bar. Scroll clearance comes from html scroll-padding-top.
  function skipToContent(event) {
    const target = main.current?.querySelector('h1') || main.current;
    if (!target) return;
    event.preventDefault();
    target.focus();
  }

  return html`
    <div class="panel-shell">
      <a class="skip-link" href="#main" onClick=${skipToContent}>İçeriğe geç</a>
      <aside class="panel-sidebar">
        <a class="panel-sidebar-brand" href="/panel/">A.I.R FORCE <span class="panel-sidebar-number">12414</span></a>
        <p class="panel-sidebar-user">${profile.displayName}</p>
        <${SideNav} menu=${menu} path=${here} onSignOut=${onSignOut} />
      </aside>
      <main class="panel-main" id="main" tabindex="-1" ref=${main}>
        <${Bell} here=${here} />
        ${subteamsFailed && html`
          <div class="form-message is-error" role="alert">
            <p>Alt ekip listesi yüklenemedi; ekip seçimleri eksik görünebilir.</p>
            <button type="button" class="button-text" onClick=${retrySubteams}>Tekrar dene</button>
          </div>`}
        <${Router}>
          <${Route} path="/panel" component=${HomeScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/islerim" component=${MyWorkScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/islerim/yeni" component=${TaskFormScreen} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/islerim/:id/duzenle" component=${TaskFormScreen} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/islerim/:id" component=${TaskDetailScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/takvim" component=${CalendarScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/takvim/yeni" component=${MeetingFormScreen} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/takvim/:id/duzenle" component=${MeetingFormScreen} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/takvim/:id" component=${MeetingDetailScreen} profile=${profile} subteams=${subteams} subteamNames=${subteamNames} />
          <${Route} path="/panel/gelen" component=${InboxScreen} />
          <${Route} path="/panel/duyurular" component=${AnnouncementsScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/duyurular/yeni" component=${AnnouncementFormScreen} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/kaynaklar" component=${ResourcesScreen} profile=${profile} subteams=${subteams} subteamNames=${subteamNames} />
          <${Route} path="/panel/haftalik" component=${WeeklyNoteScreen} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/cuma" component=${isPm ? FridayCloseScreen : Forbidden} profile=${profile} subteams=${subteams} subteamNames=${subteamNames} />
          <${Route} path="/panel/bekleyen" component=${isPm ? BlockersScreen : Forbidden} profile=${profile} subteamNames=${subteamNames} />
          <${Route} path="/panel/diger" component=${MoreScreen} menu=${menu} onSignOut=${onSignOut} />
          <${Route} path="/panel/haberler" component=${canReadNews ? NewsListScreen : Forbidden} profile=${profile} />
          <${Route} path="/panel/haberler/yeni" component=${canWriteNews ? NewArticleScreen : Forbidden} profile=${profile} subteams=${subteams} />
          <${Route} path="/panel/haberler/:id" component=${canReadNews ? NewsEditorScreen : Forbidden} profile=${profile} />
          <${Route} path="/panel/yayin" component=${canPublish ? NewsDeskScreen : Forbidden} profile=${profile} />
          <${Route} path="/panel/medya" component=${canManageMedia ? MediaScreen : Forbidden} profile=${profile} />
          <${Route} path="/panel/uyeler" component=${isAdmin ? MembersScreen : Forbidden} profile=${profile} subteams=${subteams} />
          <${Route} default component=${NotFound} />
        <//>
      </main>
      <${BottomNav} menu=${menu} path=${here} />
    </div>
  `;
}

function Panel() {
  const { path, route } = useLocation();
  const session = useSession();
  const here = withSlash(path);
  const onLogin = here === LOGIN;
  useEffect(() => {
    if (session.status === 'signed_out' && !onLogin) {
      wanted = here;
      route(LOGIN, true);
    }
    if ((session.status === 'ready' || session.status === 'inactive') && onLogin) {
      route(wanted || '/panel/', true);
      wanted = null;
    }
  }, [session.status, here]);

  async function leave() {
    // Leave the page first: someone else may sign in next and should start at Bugün.
    route(LOGIN, true);
    await signOut();
    wanted = null;
  }

  if (session.status === 'loading') return html`<${Loading} />`;
  if (session.status === 'signed_out') return onLogin ? html`<${LoginScreen} />` : html`<${Loading} />`;
  if (session.status === 'mfa_setup') return html`<${MfaSetupScreen} onLeave=${leave} />`;
  if (session.status === 'mfa_code') return html`<${MfaCodeScreen} factorId=${session.factorId} onLeave=${leave} />`;
  if (session.status === 'inactive') {
    return html`
      <${AuthLayout} title="Üyelik etkin değil">
        <p class="auth-lead" role="alert">Üyeliğiniz etkin değil. Takım yöneticisiyle görüşün.</p>
        <button type="button" class="button button-primary" onClick=${leave}>Çıkış yap</button>
      <//>
    `;
  }
  if (session.status === 'error') {
    return html`
      <${AuthLayout} title="Panel açılamadı">
        <p class="auth-lead" role="alert">Üyelik bilgileriniz okunamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
        <button type="button" class="button button-primary" onClick=${reloadSession}>Tekrar dene</button>
        <button type="button" class="button button-ghost" onClick=${leave}>Çıkış yap</button>
      <//>
    `;
  }
  if (onLogin) return html`<${Loading} />`;
  return html`<${Shell} profile=${session.profile} here=${here} onSignOut=${leave} />`;
}

export function App() {
  if (!isConfigured) {
    return html`
      <${AuthLayout} title="Panel yapılandırılmamış.">
        <p class="auth-lead">Bu derlemede panelin bağlanacağı sunucu ayarları yok.</p>
      <//>
    `;
  }
  return html`<${LocationProvider} scope="/panel/"><${Panel} /><//>`;
}
