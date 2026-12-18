// A labelled input. The label is always bound to the input; hints and errors are linked with
// aria-describedby so screen readers read them with the field.
import { html } from 'htm/preact';
import { useState } from 'preact/hooks';

export function Field({ id, label, hint, error, value, onInput, ...input }) {
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <input
        class="field-input"
        id=${id}
        name=${id}
        value=${value}
        onInput=${(event) => onInput?.(event.currentTarget.value)}
        aria-invalid=${error ? 'true' : undefined}
        aria-describedby=${described}
        ...${input}
      />
      ${hint && html`<p class="field-hint" id=${`${id}-hint`}>${hint}</p>`}
      ${error && html`<p class="field-error" id=${`${id}-error`}>${error}</p>`}
    </div>
  `;
}

// A password input with a show/hide button. The visible text is the accessible name and says
// what a press does; the input keeps its label and autocomplete hint.
export function PasswordField({ id, label, hint, error, value, onInput, ...input }) {
  const [shown, setShown] = useState(false);
  const described = [hint && `${id}-hint`, error && `${id}-error`].filter(Boolean).join(' ') || undefined;
  return html`
    <div class="field">
      <label class="field-label" for=${id}>${label}</label>
      <div class="field-password">
        <input
          class="field-input"
          id=${id}
          name=${id}
          type=${shown ? 'text' : 'password'}
          value=${value}
          onInput=${(event) => onInput?.(event.currentTarget.value)}
          aria-invalid=${error ? 'true' : undefined}
          aria-describedby=${described}
          autocapitalize="none"
          spellcheck="false"
          ...${input}
        />
        <button type="button" class="field-password-toggle" aria-controls=${id}
          onClick=${() => setShown(!shown)}>${shown ? 'Şifreyi gizle' : 'Şifreyi göster'}</button>
      </div>
      ${hint && html`<p class="field-hint" id=${`${id}-hint`}>${hint}</p>`}
      ${error && html`<p class="field-error" id=${`${id}-error`}>${error}</p>`}
    </div>
  `;
}

// Form-level message: errors interrupt (role=alert), confirmations are polite.
export function FormMessage({ error, success }) {
  if (error) return html`<p class="form-message is-error" role="alert">${error}</p>`;
  if (success) return html`<p class="form-message is-success" role="status">${success}</p>`;
  return null;
}
