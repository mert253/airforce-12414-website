// /panel/haberler/yeni/ — author | publisher: template, title and address of a new article.
// Creates the article and its first TR draft, then opens the editor.
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';
import { useLocation } from 'preact-iso';
import { supabase } from '../lib/supabase.js';
import { isValidSlug, slugify } from '../lib/slug.js';
import { SLUG_TAKEN, newsErrorMessage } from '../lib/article-state.js';
import { articleTemplates } from '../lib/templates.js';
import { Field, FormMessage } from '../components/field.js';
import { NotesPicker } from './notes-picker.js';

export function NewArticleScreen({ profile, subteams = [] }) {
  const { route } = useLocation();
  const [templateId, setTemplateId] = useState('bos');
  const [title, setTitle] = useState('');
  const [slug, setSlug] = useState('');
  const [slugEdited, setSlugEdited] = useState(false);
  const [errors, setErrors] = useState({});
  const [error, setError] = useState(null);
  const [busy, setBusy] = useState(false);

  const template = articleTemplates.find((item) => item.id === templateId);

  function changeTitle(value) {
    setTitle(value);
    if (!slugEdited) setSlug(slugify(value));
  }

  async function create(event) {
    event.preventDefault();
    if (busy) return;
    const next = {};
    if (!title.trim()) next.title = 'Başlık yazın.';
    if (!isValidSlug(slug)) next.slug = 'Adres yalnız küçük harf, rakam ve tire içerebilir.';
    setErrors(next);
    setError(null);
    if (Object.keys(next).length) return;

    setBusy(true);
    const created = await supabase.from('articles')
      .insert({ slug, category: template.category, created_by: profile.id }).select('id').single();
    if (created.error) {
      setBusy(false);
      const message = newsErrorMessage(created.error);
      if (message === SLUG_TAKEN) setErrors({ slug: SLUG_TAKEN });
      else setError(message);
      return;
    }
    const draft = await supabase.from('article_versions')
      .insert({ article_id: created.data.id, lang: 'tr', title: title.trim(), paragraphs: template.paragraphs, author_id: profile.id });
    setBusy(false);
    // Without its draft the article still opens; the editor offers to start the TR draft.
    if (draft.error) setError(newsErrorMessage(draft.error));
    route(`/panel/haberler/${created.data.id}/`);
  }

  return html`
    <header class="screen-heading">
      <p class="screen-kicker"><a href="/panel/haberler/">Haberler</a></p>
      <h1 class="screen-title" tabindex="-1">Yeni haber</h1>
    </header>
    <div class="card stack" role="group" aria-label="Yeni haber">
      <fieldset class="choice-group">
        <legend class="field-label">Şablon</legend>
        <div class="choice-grid">
          ${articleTemplates.map((template) => html`
            <label class="choice">
              <input type="radio" name="template" value=${template.id} checked=${templateId === template.id}
                onChange=${() => setTemplateId(template.id)} />
              ${template.label} <span class="choice-secondary">${template.category}</span>
            </label>
          `)}
        </div>
      </fieldset>
      ${template.fromNotes
        ? html`<${NotesPicker} subteams=${subteams} />`
        : html`
          <form class="stack" aria-label="Haber bilgileri" onSubmit=${create} noValidate>
            <${Field} id="news-title" label="Başlık" autocomplete="off" maxLength=${160} value=${title}
              error=${errors.title} onInput=${changeTitle} />
            <${Field} id="news-slug" label="Adres" autocomplete="off" maxLength=${80} value=${slug}
              hint=${`Sitede: /gunluk/${slug || '…'}/`} error=${errors.slug}
              onInput=${(value) => { setSlugEdited(true); setSlug(value.trim()); }} />
            <${FormMessage} error=${error} />
            <button type="submit" class="button button-primary news-submit" disabled=${busy} aria-busy=${busy ? 'true' : undefined}>
              Haberi oluştur
            </button>
          </form>`}
    </div>
  `;
}
