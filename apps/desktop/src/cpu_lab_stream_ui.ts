// Live panel that shows a local model's answer as it streams in, with a Stop button.
// Built with DOM calls (no HTML strings), because the text comes from the model.

export interface StreamPanel {
  onToken: (soFar: string) => void;
  signal: AbortSignal;
  /** Removes the panel (the caller re-renders with the final answer). */
  close: () => void;
}

/**
 * Opens a streaming panel right after `anchor` (or at the end of `container`). Only one runs at a
 * time: opening another stops the earlier request.
 */
export function openStreamPanel(container: HTMLElement, anchor: Element | null, title: string): StreamPanel {
  container.querySelector('[data-cai-stream]')?.dispatchEvent(new CustomEvent('cai-stream-stop'));
  container.querySelector('[data-cai-stream]')?.remove();

  const ctrl = new AbortController();
  const card = document.createElement('div');
  card.className = 'cai-card';
  card.dataset.caiStream = '1';
  card.setAttribute('role', 'region');
  card.setAttribute('aria-label', title);

  const head = document.createElement('div');
  head.className = 'cai-row-between';
  const strong = document.createElement('strong');
  strong.textContent = title;
  const status = document.createElement('span');
  status.className = 'cai-muted';
  status.textContent = 'Waiting for the first words…';
  const stop = document.createElement('button');
  stop.type = 'button';
  stop.className = 'cai-btn cai-btn-sm';
  stop.textContent = 'Stop';
  stop.title = 'Stop the model and keep what it has written so far';
  stop.addEventListener('click', () => ctrl.abort());
  card.addEventListener('cai-stream-stop', () => ctrl.abort());
  const right = document.createElement('div');
  right.className = 'cai-row';
  right.append(status, stop);
  head.append(strong, right);

  const body = document.createElement('div');
  body.className = 'cai-quote-box';
  body.style.whiteSpace = 'pre-wrap';
  body.setAttribute('aria-live', 'polite');
  body.setAttribute('aria-busy', 'true');
  card.append(head, body);

  if (anchor && anchor.parentElement) anchor.after(card);
  else container.append(card);

  let words = 0;
  let lastStatusAt = 0;
  return {
    signal: ctrl.signal,
    onToken: (soFar) => {
      // The tool re-rendered (tab switch, new search): stop the request instead of streaming into nothing.
      if (!card.isConnected) {
        ctrl.abort();
        return;
      }
      body.textContent = soFar;
      // Update the word count at most twice a second so screen readers and layout are not flooded.
      const now = Date.now();
      if (now - lastStatusAt < 500) return;
      lastStatusAt = now;
      words = soFar.trim() ? soFar.trim().split(/\s+/).length : 0;
      status.textContent = `${words} word${words === 1 ? '' : 's'} so far`;
    },
    close: () => {
      body.setAttribute('aria-busy', 'false');
      card.remove();
    },
  };
}
