// The article as the public site would draw it: an iframe of /panel/preview.html that receives
// the draft by postMessage (same origin only). Phone and desktop widths.
import { html } from 'htm/preact';
import { useEffect, useRef, useState } from 'preact/hooks';

const WIDTHS = [['phone', 'Telefon (375)', 375], ['desktop', 'Masaüstü (1280)', 1280]];

export function NewsPreview({ lang, item }) {
  const frame = useRef(null);
  const [ready, setReady] = useState(false);
  const [size, setSize] = useState('desktop');
  const label = `${lang.toUpperCase()} önizleme`;

  useEffect(() => {
    function onMessage(event) {
      if (event.origin !== location.origin || event.source !== frame.current?.contentWindow) return;
      if (event.data?.type === 'af-preview-ready') setReady(true);
    }
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, []);

  // `item` is a new object at every render; only a change in its content is worth a redraw.
  const content = JSON.stringify(item);
  const send = () => frame.current?.contentWindow?.postMessage({ type: 'af-preview', lang, item }, location.origin);
  useEffect(() => { if (ready) send(); }, [ready, lang, content]);

  const width = WIDTHS.find(([id]) => id === size)[2];
  return html`
    <section class="card stack news-preview" aria-label=${label}>
      <div class="news-preview-bar">
        <h2 class="card-title">Önizleme</h2>
        <div class="row-actions" role="group" aria-label="Önizleme genişliği">
          ${WIDTHS.map(([id, text]) => html`
            <button type="button" class="button button-secondary" aria-pressed=${size === id ? 'true' : 'false'}
              onClick=${() => setSize(id)}>${text}</button>
          `)}
        </div>
      </div>
      <div class="news-preview-frame">
        <iframe ref=${frame} src="/panel/preview.html" title=${label} width=${width} height="720"
          onLoad=${() => { setReady(true); send(); }}></iframe>
      </div>
    </section>
  `;
}
