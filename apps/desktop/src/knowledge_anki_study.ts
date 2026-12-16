// Anki studio wiring: keyboard shortcuts, deck tree, cram mode and the study session buttons.

import type { SrsCardItem } from './bridge';
import type { FsrsRating } from './fsrs6_core';
import { persistSuiteView } from './knowledge_state';
import type {
  AnkiFlagColor,
  AnkiSubView,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { ankiUi } from './knowledge_anki_ui_state';
import { todayIsoDate } from './knowledge_util';
import { cardBelongsToDeckFilter } from './knowledge_anki_render';

export function wireAnkiStudyControls({
  anki,
  applyRatingToCurrentCard,
  ctx,
  currentStudyCard,
  host,
  isRevealed,
  rerender,
  state,
  undoLastAnkiRating,
}: {
  anki: AnkiSuiteState;
  applyRatingToCurrentCard: (rating: FsrsRating) => void;
  ctx: KnowledgeSuiteCtx;
  currentStudyCard: SrsCardItem;
  host: HTMLElement;
  isRevealed: boolean;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
  undoLastAnkiRating: () => void;
}) {
  // --- Wire Anki Studio Event Handlers & Keyboard Shortcuts ---

  if (ankiUi.cleanupWindowKeydown) {
    ankiUi.cleanupWindowKeydown();
    ankiUi.cleanupWindowKeydown = null;
  }

  if (anki.subView === 'study') {
    const onKeyDown = (ev: KeyboardEvent) => {
      if (ev.defaultPrevented || ev.isComposing || ev.repeat || !host.isConnected || !host.getClientRects().length ||
        state.activeSubSuite !== 'anki' || anki.subView !== 'study') return;
      const active = document.activeElement;
      if (active instanceof HTMLElement) {
        if (active !== document.body && !host.contains(active)) return;
        if (active.isContentEditable || active.matches('input,textarea,select,[role=textbox]')) return;
        if ((ev.key === ' ' || ev.key === 'Enter') && active.closest('button,a,summary,[role=button]')) return;
      }
      // A focused Cancel or Replace button belongs to the dialog. Suppress
      // every study shortcut even if focus has yet to move into the modal.
      const overlays = document.querySelectorAll('dialog[open],[aria-modal=true],.qiqqa-modal-backdrop,.q-drawer-backdrop');
      if ([...overlays].some((el) => el.getClientRects().length)) return;

      if (ev.ctrlKey || ev.metaKey || ev.altKey) {
        if (!((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'z')) return;
      }
      if ((ev.key === ' ' || ev.key === 'Enter') && currentStudyCard && !isRevealed) {
        ev.preventDefault();
        ankiUi.studyAnswerRevealedCardId = currentStudyCard.id;
        rerender();
      } else if (isRevealed && ['1', '2', '3', '4'].includes(ev.key)) {
        ev.preventDefault();
        applyRatingToCurrentCard(parseInt(ev.key, 10) as FsrsRating);
      } else if ((ev.ctrlKey || ev.metaKey) && !ev.shiftKey && ev.key.toLowerCase() === 'z') {
        // Anki desktop: Ctrl+Z (Cmd+Z on macOS) undoes the last answer.
        ev.preventDefault();
        undoLastAnkiRating();
      } else if (ev.key.toLowerCase() === 'b' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-bury-btn')?.click();
      } else if (ev.key.toLowerCase() === 's' && currentStudyCard) {
        ev.preventDefault();
        host.querySelector<HTMLButtonElement>('#ank-suspend-btn')?.click();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    ankiUi.cleanupWindowKeydown = () => window.removeEventListener('keydown', onKeyDown);
  }

  // Deck Tree & Sub-Views
  host.querySelectorAll<HTMLElement>('[data-ank-select-deck]').forEach((el) => {
    el.addEventListener('click', async () => {
      anki.selectedDeck = el.dataset.ankSelectDeck || 'ALL';
      ankiUi.studyAnswerRevealedCardId = null;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelector('#ank-new-subdeck')?.addEventListener('click', async () => {
    const path = window.prompt(
      'Enter Deck or Hierarchical Subdeck Name (use Parent::Child):',
      'Research::Causal Inference::IV'
    );
    if (path?.trim()) {
      const clean = path.trim();
      if (!anki.decks.includes(clean)) anki.decks.push(clean);
      anki.selectedDeck = clean;
      if (!await persistSuiteView(state)) return;
      ctx.onToast(`Created deck "${clean}"`);
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-view]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      anki.subView = btn.dataset.ankView as AnkiSubView;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  // Desired Retention Slider
  const retSlider = host.querySelector<HTMLInputElement>('#ank-retention-slider');
  retSlider?.addEventListener('change', async () => {
    anki.desiredRetention = Math.max(0.75, Math.min(0.97, parseInt(retSlider.value, 10) / 100));
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  // Cram / Filtered Exam Mode
  const launchCramSession = async () => {
    const tagSel = host.querySelector<HTMLSelectElement>('#ank-cram-tag')?.value ?? anki.cramTag;
    const leechOnly =
      host.querySelector<HTMLInputElement>('#ank-cram-leeches')?.checked ?? anki.cramLeechesOnly;
    anki.cramTag = tagSel;
    anki.cramLeechesOnly = leechOnly;

    const matching = anki.cards.filter((c) => {
      if (!cardBelongsToDeckFilter(c, anki.selectedDeck)) return false;
      const m = anki.cardMeta[c.id];
      if (leechOnly && (c.lapses ?? 0) < 4) return false;
      if (tagSel && !(m?.tags || []).includes(tagSel)) return false;
      return true;
    });

    if (matching.length === 0) {
      ctx.onToast('No cards match those Cram filters.');
      return;
    }
    anki.cramQueueIds = matching.map((c) => c.id);
    anki.cramActive = true;
    anki.subView = 'study';
    ankiUi.studyAnswerRevealedCardId = null;
    if (!await persistSuiteView(state)) return;
    ctx.onToast(`Started Custom Cram Session with ${matching.length} card(s).`);
    rerender();
  };

  host.querySelector('#ank-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-empty-start-cram')?.addEventListener('click', launchCramSession);
  host.querySelector('#ank-stop-cram')?.addEventListener('click', async () => {
    anki.cramActive = false;
    anki.cramQueueIds = [];
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelector('#ank-empty-go-create')?.addEventListener('click', async () => {
    anki.subView = 'create';
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  // Study Session Buttons
  const typeInput = host.querySelector<HTMLInputElement>('#ank-type-answer');
  if (typeInput && currentStudyCard) {
    typeInput.focus();
    typeInput.setSelectionRange(typeInput.value.length, typeInput.value.length);
    typeInput.addEventListener('input', () => {
      ankiUi.typedAnswers[currentStudyCard.id] = typeInput.value;
    });
    typeInput.addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') {
        ev.preventDefault();
        ankiUi.typedAnswers[currentStudyCard.id] = typeInput.value;
        ankiUi.studyAnswerRevealedCardId = currentStudyCard.id;
        rerender();
      }
    });
  }

  host.querySelector('#ank-toggle-type')?.addEventListener('click', async () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? { tags: [], flag: 'none', suspended: false, buriedUntilDay: null, createdAtMs: Date.now() };
    meta.typeAnswer = !meta.typeAnswer;
    anki.cardMeta[currentStudyCard.id] = meta;
    if (!await persistSuiteView(state)) return;
    ctx.onToast(meta.typeAnswer ? 'You will type the answer to this card before it is revealed.' : 'This card reveals its answer without typing.');
    rerender();
  });

  host.querySelector('#ank-show-answer')?.addEventListener('click', () => {
    if (currentStudyCard && typeInput) ankiUi.typedAnswers[currentStudyCard.id] = typeInput.value;
    if (currentStudyCard) {
      ankiUi.studyAnswerRevealedCardId = currentStudyCard.id;
      rerender();
    }
  });

  host.querySelectorAll<HTMLElement>('[data-ank-rate]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const r = parseInt(btn.dataset.ankRate || '3', 10) as FsrsRating;
      applyRatingToCurrentCard(r);
    });
  });

  host.querySelector('#ank-undo-btn')?.addEventListener('click', undoLastAnkiRating);

  host.querySelector('#ank-bury-btn')?.addEventListener('click', async () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.buriedUntilDay = todayIsoDate();
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    ankiUi.studyAnswerRevealedCardId = null;
    if (!await persistSuiteView(state)) return;
    ctx.onToast('Buried card until tomorrow.');
    rerender();
  });

  host.querySelector('#ank-suspend-btn')?.addEventListener('click', async () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.suspended = true;
    anki.cardMeta[currentStudyCard.id] = meta;
    if (anki.cramActive) {
      anki.cramQueueIds = anki.cramQueueIds.filter((id) => id !== currentStudyCard.id);
    }
    ankiUi.studyAnswerRevealedCardId = null;
    if (!await persistSuiteView(state)) return;
    ctx.onToast('Suspended card (can be unsuspended in Browser).');
    rerender();
  });

  host.querySelector<HTMLSelectElement>('#ank-flag-select')?.addEventListener('change', async (ev) => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id] ?? {
      tags: [],
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      createdAtMs: Date.now(),
    };
    meta.flag = (ev.target as HTMLSelectElement).value as AnkiFlagColor;
    anki.cardMeta[currentStudyCard.id] = meta;
    if (!await persistSuiteView(state)) return;
    rerender();
  });

  host.querySelector('#ank-open-source-pdf')?.addEventListener('click', () => {
    if (!currentStudyCard) return;
    const meta = anki.cardMeta[currentStudyCard.id];
    let docId = meta?.docId;
    let page = meta?.docPage;
    if (!docId && currentStudyCard.source_anchor_id) {
      const [dPart, pPart] = currentStudyCard.source_anchor_id.split('#p=');
      docId = dPart;
      page = pPart ? parseInt(pPart, 10) : undefined;
    }
    if (docId) ctx.onOpenDoc(docId, page);
  });
}
