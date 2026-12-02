// Shared pieces of the long forms: a titled section, an error summary and a retryable load error.
import { html } from 'htm/preact';

export function FormSection({ id, title, hint, children }) {
  return html`
    <section class="form-section" aria-labelledby=${`${id}-title`}>
      <header class="form-section-head">
        <h2 class="form-section-title" id=${`${id}-title`}>${title}</h2>
        ${hint && html`<p class="field-hint">${hint}</p>`}
      </header>
      ${children}
    </section>
  `;
}

// Lists what to fix; each link moves focus to its field. Rendered only when there are errors.
export function ErrorSummary({ items }) {
  if (items.length === 0) return null;
  const go = (id) => (event) => {
    event.preventDefault();
    document.getElementById(id)?.focus();
  };
  return html`
    <div class="form-summary" role="alert" id="form-summary">
      <p class="form-summary-title">${items.length === 1 ? 'Bir alanı düzeltin:' : `${items.length} alanı düzeltin:`}</p>
      <ul>${items.map((item) => html`<li key=${item.key}><a href=${`#${item.id}`} onClick=${go(item.id)}>${item.message}</a></li>`)}</ul>
    </div>
  `;
}

export function LoadError({ onRetry }) {
  return html`
    <section class="card" role="alert">
      <p class="card-text">Form açılamadı. Bağlantınızı kontrol edip tekrar deneyin.</p>
      <div class="row-actions"><button type="button" class="button button-secondary" onClick=${onRetry}>Tekrar dene</button></div>
    </section>
  `;
}
