// A confirmation in a native modal <dialog>: showModal() keeps focus inside and Escape closes
// it. Focus starts on the confirm button (or on Vazgeç for a destructive action) and goes back
// to the element that opened the dialog when it closes.
import { html } from 'htm/preact';
import { useEffect, useRef } from 'preact/hooks';
import { FormMessage } from './field.js';

let counter = 0;

export function ConfirmDialog({
  open, title, confirmLabel, onConfirm, onClose, busy = false, error = null, destructive = false, children,
}) {
  const dialog = useRef(null);
  const confirm = useRef(null);
  const cancel = useRef(null);
  const opener = useRef(null);
  const id = useRef(`confirm-${(counter += 1)}`).current;

  useEffect(() => {
    const element = dialog.current;
    if (!element) return;
    if (open && !element.open) {
      opener.current = document.activeElement;
      element.showModal();
      (destructive ? cancel : confirm).current?.focus();
    } else if (!open && element.open) {
      element.close();
    }
  }, [open]);

  function closed() {
    const back = opener.current;
    opener.current = null;
    if (back && back.isConnected && !back.disabled) back.focus();
    onClose();
  }

  return html`
    <dialog ref=${dialog} class="confirm-dialog" aria-labelledby=${`${id}-title`} aria-describedby=${`${id}-body`}
      onClose=${closed}>
      <h2 class="card-title" id=${`${id}-title`}>${title}</h2>
      <div class="confirm-dialog-body" id=${`${id}-body`}>${children}</div>
      <${FormMessage} error=${error} />
      <div class="row-actions">
        <button type="button" ref=${confirm} class=${`button ${destructive ? 'button-danger' : 'button-primary'}`}
          aria-busy=${busy ? 'true' : undefined} onClick=${onConfirm}>${confirmLabel}</button>
        <button type="button" ref=${cancel} class="button button-secondary" onClick=${() => dialog.current?.close()}>Vazgeç</button>
      </div>
    </dialog>
  `;
}
