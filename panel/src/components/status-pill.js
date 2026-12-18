// A status label. The words carry the meaning; the tone only reinforces it.
import { html } from 'htm/preact';

const TONES = new Set(['ok', 'off', 'warn', 'danger', 'neutral']);

export function StatusPill({ tone = 'neutral', children }) {
  return html`<span class=${`status-pill is-${TONES.has(tone) ? tone : 'neutral'}`}>${children}</span>`;
}
