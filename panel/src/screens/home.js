// /panel/ — Bugün. Plan 02 fills it with the day's tasks and meetings. A publisher also sees
// how many articles wait for review (hidden when none do).
import { html } from 'htm/preact';
import { useEffect, useState } from 'preact/hooks';
import { supabase } from '../lib/supabase.js';
import { formatIstanbul } from '../lib/format.js';
import { pendingReviewCount } from '../lib/article-state.js';

function ReviewCard() {
  const [count, setCount] = useState(0);
  useEffect(() => {
    let stopped = false;
    supabase.from('article_versions').select('article_id, status').eq('status', 'in_review').then(({ data, error }) => {
      if (!stopped && !error) setCount(pendingReviewCount(data || []));
    });
    return () => { stopped = true; };
  }, []);
  if (count === 0) return null;
  return html`
    <section class="card home-review" aria-label="Yayın masası">
      <a class="home-review-link" href="/panel/yayin/">İnceleme bekleyen ${count} haber</a>
    </section>
  `;
}

export function HomeScreen({ profile, subteamNames = {} }) {
  const today = formatIstanbul(new Date().toISOString(), 'date');
  const subteams = profile.subteams.map((item) => `${subteamNames[item.slug] || item.slug}${item.isLead ? ' (lider)' : ''}`);
  return html`
    <header class="screen-heading">
      <p class="screen-kicker">${today}</p>
      <h1 class="screen-title" tabindex="-1">Bugün</h1>
    </header>
    ${profile.grants.includes('publisher') && html`<${ReviewCard} />`}
    <section class="card" aria-labelledby="home-welcome">
      <h2 class="card-title" id="home-welcome">Merhaba, ${profile.displayName}</h2>
      ${subteams.length > 0
        ? html`<p class="card-text">Alt ekip: ${subteams.join(', ')}</p>`
        : html`<p class="card-text">Henüz bir alt ekibe eklenmediniz.</p>`}
      <p class="card-text muted">Günün işleri ve toplantılar bu ekranda görünecek.</p>
    </section>
  `;
}
