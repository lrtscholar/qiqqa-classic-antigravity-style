// v1.1.0 shared accessible modal shell for new studio dialogs (role="dialog", aria-modal, labelled
// title, Escape to close, Tab focus trap, focus restore). Reuses the Classic Qiqqa modal chrome so
// Looseleaf hand-inked borders and Classic Powder Blue styling apply automatically.
import { escapeHtml } from './html_util';

export { escapeHtml };

/** Keep keyboard navigation in the active dialog, including when results or
 * controls change while it is open. A child dialog owns its own Tab key. */
export function cycleDialogFocus(wrap: HTMLElement, event: KeyboardEvent): void {
  if (event.key !== 'Tab' || event.defaultPrevented || !wrap.contains(document.activeElement)) return;
  const candidates = wrap.querySelectorAll<HTMLElement>(
    'button, [href], input, select, textarea, [tabindex], [contenteditable=true], summary'
  );
  const visible = Array.from(candidates).filter((el) => el.tabIndex >= 0 && !el.matches(':disabled') &&
    !el.closest('[inert]') && el.getClientRects().length > 0 && getComputedStyle(el).visibility === 'visible');
  const boundary = event.shiftKey ? visible[0] : visible.at(-1);
  if (visible.length && document.activeElement !== boundary) return;
  event.preventDefault();
  (event.shiftKey ? visible.at(-1) : visible[0])?.focus();
}

export interface StudioModalHandle {
  root: HTMLElement;
  body: HTMLElement;
  close: () => void;
  rerender: () => void;
}

export function openStudioModal(opts: {
  id: string;
  title: string;
  width?: string;
  render: (body: HTMLElement, handle: StudioModalHandle) => void;
  onClose?: () => void;
  canClose?: () => boolean;
}): StudioModalHandle {
  document.getElementById(opts.id)?.remove();
  const previouslyFocused = document.activeElement as HTMLElement | null;
  const wrap = document.createElement('div');
  wrap.id = opts.id;
  wrap.className = 'qiqqa-modal-backdrop';
  const titleId = `${opts.id}-title`;
  wrap.innerHTML = `
    <div class="qiqqa-modal-window studio-modal-window" role="dialog" aria-modal="true" aria-labelledby="${titleId}"
      style="width:min(${opts.width ?? '760px'}, 96vw);max-height:88vh;display:flex;flex-direction:column;">
      <div class="qiqqa-modal-titlebar">
        <span id="${titleId}">${escapeHtml(opts.title)}</span>
        <button class="aug-small-btn" data-close-modal aria-label="Close dialog">✕</button>
      </div>
      <div class="is-27e74ca studio-modal-body"></div>
    </div>`;
  const body = wrap.querySelector<HTMLElement>('.studio-modal-body')!;

  const onKey = (e: KeyboardEvent) => {
    // The clipboard picker can open on top of this dialog; it handles its own keys.
    if (document.getElementById('cs-picker')) return;
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      handle.close();
      return;
    }
    cycleDialogFocus(wrap, e);
  };

  const handle: StudioModalHandle = {
    root: wrap,
    body,
    close: () => {
      if (!wrap.isConnected || opts.canClose?.() === false) return;
      window.removeEventListener('keydown', onKey, true);
      wrap.remove();
      opts.onClose?.();
      previouslyFocused?.focus?.();
    },
    rerender: () => {
      opts.render(body, handle);
    },
  };

  wrap.querySelector('[data-close-modal]')?.addEventListener('click', () => handle.close());
  wrap.addEventListener('mousedown', (e) => {
    if (e.target === wrap) handle.close();
  });
  window.addEventListener('keydown', onKey, true);
  document.body.appendChild(wrap);
  opts.render(body, handle);
  const firstFocusable = body.querySelector<HTMLElement>('input, select, textarea, button');
  (firstFocusable ?? wrap.querySelector<HTMLElement>('[data-close-modal]'))?.focus();
  return handle;
}
