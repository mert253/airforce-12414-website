// Select and textarea with the same label, hint and error wiring as Field.
import { html } from 'htm/preact';

function describedBy(id, hint, error) {
  return [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
}

export function SelectField({ id, label, hint, error, value, onChange, children, ...rest }) {
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <select class="field-input" id=${id} name=${id} value=${value} aria-invalid=${error ? 'true' : undefined}
        aria-describedby=${describedBy(id, hint, error)} onChange=${(event) => onChange(event.currentTarget.value)} ...${rest}>${children}</select>
      ${hint && html`<p class="field-hint" id=${`${id}-hint`}>${hint}</p>`}
      ${error && html`<p class="field-error" id=${`${id}-error`}>${error}</p>`}
    </div>
  `;
}

export function TextAreaField({ id, label, hint, error, value, onInput, rows = 3, ...rest }) {
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <textarea class="field-input news-textarea" id=${id} name=${id} rows=${rows} value=${value}
        aria-invalid=${error ? 'true' : undefined} aria-describedby=${describedBy(id, hint, error)}
        onInput=${(event) => onInput(event.currentTarget.value)} ...${rest}></textarea>
      ${hint && html`<p class="field-hint" id=${`${id}-hint`}>${hint}</p>`}
      ${error && html`<p class="field-error" id=${`${id}-error`}>${error}</p>`}
    </div>
  `;
}
