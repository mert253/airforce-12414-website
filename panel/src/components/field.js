// A labelled input. The label is always bound to the input; hints and errors are linked with
// aria-describedby so screen readers read them with the field.
import { html } from 'htm/preact';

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

// Form-level message: errors interrupt (role=alert), confirmations are polite.
export function FormMessage({ error, success }) {
  if (error) return html`<p class="form-message is-error" role="alert">${error}</p>`;
  if (success) return html`<p class="form-message is-success" role="status">${success}</p>`;
  return null;
}
