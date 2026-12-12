// Anki studio card creators: cloze, basic and visual image/formula occlusion drawing.

import type { SrsCardItem } from './bridge';
import { autoGenerateAnkiDeckFromDocHighlights, clozeifySentence } from './knowledge_actions';
import { loadSuiteState, persistSuiteView, refreshActiveMountUnlessEditing, saveSuiteState, withKnowledgeWrite } from './knowledge_state';
import { additionForms } from './knowledge_insert_drafts';
import { getAllDeckPaths } from './knowledge_anki_render';
import type {
  AnkiCreatorKind,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  OcclusionDiagramPreset,
  OcclusionMaskRect,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { ankiUi } from './knowledge_anki_ui_state';
import { uid, DEFAULT_ANKI_DECK } from './knowledge_util';

interface CardDraft {
  kind: AnkiCreatorKind;
  deck: string;
  docId: string;
  page: string;
  tags: string;
  front: string;
  back: string;
  typeAnswer: boolean;
  hint: string;
}
const cardForms = additionForms<CardDraft>('card');

// One transaction owns both directions. A denied write never places a card
// in the mounted study queue and a retry cannot leak a previous insertion.
function saveTextCards(draft: CardDraft): Promise<boolean> {
  const { deck, docId, typeAnswer } = draft;
  const docPage = Number(draft.page);
  const tags = draft.tags.split(',').map((s) => s.trim()).filter(Boolean);
  const front = draft.front.trim();
  const back = draft.back.trim();
  const now = Date.now();
  const cardKind: SrsCardItem['card_kind'] = draft.kind === 'cloze' ? 'cloze'
    : front.includes('$') || back.includes('$') ? 'math_formula' : 'basic';
  return withKnowledgeWrite(() => {
    const latest = loadSuiteState();
    const anki = latest.anki;
    if (!getAllDeckPaths(anki).includes(deck)) return false;
    const add = (reverse: boolean) => {
      const id = uid(reverse ? 'srs-rev' : 'srs');
      anki.cards.unshift({
        id, deck_id: deck, source_anchor_id: docId ? `${docId}#p=${docPage}` : null, card_kind: cardKind,
        source_label: reverse ? 'Bidirectional Reverse' : docId ? `Paper p.${docPage}` : 'Manual Studio',
        front: reverse ? back : draft.kind === 'cloze' ? clozeifySentence(front) : front,
        back: reverse ? front : back || '—', stability: 0, difficulty: 5.0, reps: 0, lapses: 0, state: 0, due_at_ms: now,
      });
      anki.cardMeta[id] = {
        tags: reverse ? [...tags, 'reverse'] : tags, flag: 'none', suspended: false, buriedUntilDay: null,
        docId: docId || undefined, docPage: docId ? docPage : undefined,
        typeAnswer: typeAnswer && draft.kind !== 'cloze' ? true : undefined, createdAtMs: now,
      };
    };
    add(false);
    if (draft.kind === 'bidirectional' && back) add(true);
    return saveSuiteState(latest);
  }, false);
}

interface OcclusionDraft {
  deck: string;
  prompt: string;
  preset: OcclusionDiagramPreset;
  image: string;
  masks: OcclusionMaskRect[];
  hideAll: boolean;
  docId: string;
  docPage: number;
  paper: string;
  page: string;
}
const occlusionForms = additionForms<OcclusionDraft>('card');

function saveMasks(draft: OcclusionDraft, ctx: KnowledgeSuiteCtx, current: () => boolean): Promise<boolean> {
  const { deck, preset, masks, docId, docPage } = draft;
  const source = preset === 'custom_image' && docId ? ctx.docs.find((d) => d.id === docId) : undefined;
  if (preset === 'custom_image' && (!draft.image || (docId && !source))) return Promise.resolve(false);
  return withKnowledgeWrite(() => {
    const latest = loadSuiteState();
    const { anki } = latest;
    if (!getAllDeckPaths(anki).includes(deck)) return false;
    const now = Date.now();
    for (const mask of masks) {
      const id = uid('srs-occ');
      anki.cards.unshift({
        id, deck_id: deck, card_kind: 'image_occlusion',
        source_anchor_id: source ? `${source.id}#p=${docPage}` : null,
        source_label: source ? `@${source.citekey || source.id.slice(0, 8)} (p. ${docPage})` : 'Visual Occlusion',
        front: draft.prompt || 'Identify the highlighted masked node.',
        back: `**Answer**: ${mask.label}`, stability: 0, difficulty: 5.2, reps: 0, lapses: 0, state: 0,
        due_at_ms: now, occlusion_labels: masks.map((item) => item.label),
      });
      anki.cardMeta[id] = {
        tags: ['image-occlusion', preset], flag: 'none', suspended: false, buriedUntilDay: null,
        occlusionPreset: preset, occlusionImageDataUrl: preset === 'custom_image' ? draft.image : undefined,
        occlusionRects: masks, activeMaskId: mask.id, hideAllGuessOne: draft.hideAll,
        docId: source?.id, docPage: source ? docPage : undefined, createdAtMs: now,
      };
    }
    if (current() && anki.subView === 'create' && anki.creatorKind === 'occlusion') anki.subView = 'study';
    return saveSuiteState(latest);
  }, false);
}

function bindOcclusionDraft(host: HTMLElement, ctx: KnowledgeSuiteCtx, rerender: () => void) {
  const deck = host.querySelector<HTMLSelectElement>('#ank-occ-deck')!;
  const prompt = host.querySelector<HTMLInputElement>('#ank-occ-prompt')!;
  const paper = host.querySelector<HTMLSelectElement>('#ank-occ-pdf-doc');
  const page = host.querySelector<HTMLInputElement>('#ank-occ-pdf-page');
  const form = occlusionForms('occlusion', {
    populate(draft) {
      if (![...deck.options].some((option) => option.value === draft.deck)) {
        deck.add(new Option(`Unavailable · ${draft.deck}`, draft.deck));
      }
      deck.value = draft.deck;
      prompt.value = draft.prompt;
      if (paper) paper.value = draft.paper;
      if (page) page.value = draft.page;
    },
    reset() {
      ankiUi.creatorOcclusionMasks = [];
      ankiUi.creatorCustomImageUrl = '';
      ankiUi.creatorSourceDocId = '';
      ankiUi.creatorSourcePage = 1;
      ankiUi.creatorOcclusionPreset = 'iv_causal_dag';
      ankiUi.creatorHideAllGuessOne = true;
      if (host.isConnected) rerender();
    },
    summarize: (draft) => [
      `Image occlusion · ${draft.deck} · ${draft.preset}`, draft.prompt, ...draft.masks.map((mask) => mask.label),
      draft.docId && `${draft.docId} · p. ${draft.docPage}`,
    ].filter(Boolean).join('\n'),
    async save(draft) {
      const saved = await saveMasks(draft, ctx, () => host.isConnected && form.value() === draft);
      ctx.onToast(saved ? `Created ${draft.masks.length} occlusion card(s).`
        : 'Occlusion cards not saved. Check your image, deck and storage before retrying.');
      return saved;
    },
    confirmed: () => {
      ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
      refreshActiveMountUnlessEditing();
    },
  });
  const edit = () => form.edit({
    deck: deck.value || DEFAULT_ANKI_DECK, prompt: prompt.value, preset: ankiUi.creatorOcclusionPreset,
    image: ankiUi.creatorCustomImageUrl, masks: ankiUi.creatorOcclusionMasks.map((mask) => ({ ...mask })),
    hideAll: ankiUi.creatorHideAllGuessOne, docId: ankiUi.creatorSourceDocId, docPage: ankiUi.creatorSourcePage,
    paper: paper?.value ?? '', page: page?.value ?? '',
  });
  for (const field of [deck, prompt, paper, page]) field?.addEventListener('input', edit);
  host.querySelector('#ank-occ-discard')?.addEventListener('click', form.discard);
  host.querySelector('#ank-occ-save')?.addEventListener('click', () => {
    if (!ankiUi.creatorOcclusionMasks.length) return ctx.onToast('Draw at least one mask on the diagram.');
    if (!form.value()) edit();
    void form.save();
  });
  return edit;
}

export function wireAnkiCardCreators({
  anki,
  ctx,
  host,
  rerender,
  state,
}: {
  anki: AnkiSuiteState;
  ctx: KnowledgeSuiteCtx;
  host: HTMLElement;
  rerender: () => void;
  state: PersistedKnowledgeSuitesState;
}) {
  // --- Card Creators & Auto-Generator ---
  host.querySelectorAll<HTMLElement>('[data-ank-creator]').forEach((btn) => {
    btn.addEventListener('click', async () => {
      // The selected kind already owns the visible fields. Re-selecting it
      // must not enqueue a redraw over the first line the user starts typing.
      if (btn.dataset.ankCreator === anki.creatorKind) return;
      anki.creatorKind = btn.dataset.ankCreator as AnkiCreatorKind;
      if (!await persistSuiteView(state)) return;
      rerender();
    });
  });

  host.querySelector('#ank-autogen-run')?.addEventListener('click', async () => {
    const docId = host.querySelector<HTMLSelectElement>('#ank-autogen-doc')?.value || '';
    const doc = ctx.docs.find((d) => d.id === docId);
    if (!doc) {
      ctx.onToast('Select a library paper first.');
      return;
    }
    const highlights = ctx.getDocHighlights ? ctx.getDocHighlights(doc.id) : [];
    const generated = await autoGenerateAnkiDeckFromDocHighlights(doc, highlights);
    if (!generated) return ctx.onToast('Could not save the generated cards. Check storage and retry.');
    ctx.onToast(
      `Auto-generated ${generated.length} new FSRS-6 card(s) from @${doc.citekey || doc.id.slice(0, 8)}!`
    );
  });

  // Wrap Cloze Button
  host.querySelector('#ank-wrap-cloze-btn')?.addEventListener('click', () => {
    const frontTa = host.querySelector<HTMLTextAreaElement>('#ank-new-front');
    const hintInp = host.querySelector<HTMLInputElement>('#ank-cloze-hint');
    if (!frontTa) return;
    const start = frontTa.selectionStart;
    const end = frontTa.selectionEnd;
    const selected = frontTa.value.slice(start, end) || 'answer';
    const existingNums = Array.from(frontTa.value.matchAll(/\{\{c(\d+)::/g)).map((m) =>
      parseInt(m[1], 10)
    );
    const nextIdx = existingNums.length > 0 ? Math.max(...existingNums) + 1 : 1;
    const hint = (hintInp?.value || '').trim();
    const wrapped = `{{c${nextIdx}::${selected}${hint ? `::${hint}` : ''}}}`;
    frontTa.value = frontTa.value.slice(0, start) + wrapped + frontTa.value.slice(end);
    frontTa.dispatchEvent(new Event('input', { bubbles: true }));
    frontTa.focus();
  });

  const saveCard = host.querySelector<HTMLButtonElement>('#ank-save-card-btn');
  if (saveCard) {
    const kind = anki.creatorKind;
    const deck = host.querySelector<HTMLSelectElement>('#ank-new-deck')!;
    const source = host.querySelector<HTMLSelectElement>('#ank-new-doc')!;
    const page = host.querySelector<HTMLInputElement>('#ank-new-page')!;
    const tags = host.querySelector<HTMLInputElement>('#ank-new-tags')!;
    const type = host.querySelector<HTMLInputElement>('#ank-new-typeans');
    const hint = host.querySelector<HTMLInputElement>('#ank-cloze-hint');
    const front = host.querySelector<HTMLTextAreaElement>('#ank-new-front')!;
    const back = host.querySelector<HTMLTextAreaElement>('#ank-new-back')!;
    const read = (): CardDraft => ({
      kind, deck: deck.value, docId: source.value, page: page.value, tags: tags.value,
      front: front.value, back: back.value, typeAnswer: !!type?.checked, hint: hint?.value ?? '',
    });
    const original = read();
    const populate = (draft: CardDraft) => {
      // Do not silently retarget a removed deck or paper after a redraw.
      for (const [field, value] of [[deck, draft.deck], [source, draft.docId]] as const) {
        if (![...field.options].some((option) => option.value === value)) {
          field.add(new Option(`Unavailable · ${value}`, value));
        }
        field.value = value;
      }
      page.value = draft.page;
      tags.value = draft.tags;
      front.value = draft.front;
      back.value = draft.back;
      if (type) type.checked = draft.typeAnswer;
      if (hint) hint.value = draft.hint;
    };
    const form = cardForms(JSON.stringify([ctx.libraryId, kind]), {
      populate,
      reset: () => populate(original),
      summarize: (draft) => [
        `${draft.kind} · ${draft.deck}`, draft.front, draft.back, draft.tags,
        draft.docId && `${draft.docId} · p. ${draft.page}`, draft.hint, draft.typeAnswer && 'Type the answer',
      ].filter(Boolean).join('\n'),
      save: async (draft) => {
        const { docId } = draft;
        const docPage = Number(draft.page);
        if (docId && (!ctx.docs.some((doc) => doc.id === docId) || !Number.isSafeInteger(docPage) || docPage < 1)) {
          ctx.onToast('Select an available paper and page before saving the card.');
          return false;
        }
        const saved = await saveTextCards(draft);
        if (!saved) ctx.onToast('Card not saved. Check local storage and the selected deck, then retry.');
        else ctx.onToast(draft.kind === 'bidirectional' && draft.back.trim() ? 'Created both forward and reverse cards.' : 'Added card to deck.');
        return saved;
      },
      confirmed: () => {
        ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
        refreshActiveMountUnlessEditing();
      },
    });
    const edited = () => {
      const draft = read();
      form.edit(JSON.stringify(draft) === JSON.stringify(original) ? undefined : draft);
    };
    for (const field of [deck, source, page, tags, type, hint, front, back]) field?.addEventListener('input', edited);
    host.querySelector('#ank-discard-card')?.addEventListener('click', form.discard);
    saveCard.addEventListener('click', () => {
      if (!front.value.trim()) return ctx.onToast('Card front cannot be empty.');
      void form.save();
    });
  }

  // Visual Image / Formula Occlusion Creator Interactive Drawing
  if (anki.subView === 'create' && anki.creatorKind === 'occlusion') {
    const edit = bindOcclusionDraft(host, ctx, rerender);
    host.querySelector<HTMLSelectElement>('#ank-occ-preset')?.addEventListener('change', (ev) => {
      ankiUi.creatorOcclusionPreset = (ev.target as HTMLSelectElement).value as OcclusionDiagramPreset;
      edit();
      rerender();
    });

    host.querySelector<HTMLInputElement>('#ank-occ-hideall')?.addEventListener('change', (ev) => {
      ankiUi.creatorHideAllGuessOne = (ev.target as HTMLInputElement).checked;
      edit();
    });

    host.querySelector('#ank-occ-upload')?.addEventListener('click', () => {
      const inp = document.createElement('input');
      inp.type = 'file';
      inp.accept = 'image/*';
      inp.addEventListener('change', () => {
        const file = inp.files?.[0];
        if (!file) return;
        const reader = new FileReader();
        reader.onload = () => {
          if (!host.isConnected) return ctx.onToast('Reopen the occlusion editor to choose that image again.');
          ankiUi.creatorCustomImageUrl = String(reader.result || '');
          ankiUi.creatorOcclusionPreset = 'custom_image';
          ankiUi.creatorSourceDocId = '';
          edit();
          rerender();
        };
        reader.readAsDataURL(file);
      });
      inp.click();
    });

    host.querySelector('#ank-occ-pdf-snap')?.addEventListener('click', async () => {
      const docId = host.querySelector<HTMLSelectElement>('#ank-occ-pdf-doc')?.value ?? '';
      const page = parseInt(host.querySelector<HTMLInputElement>('#ank-occ-pdf-page')?.value ?? '1', 10) || 1;
      const doc = ctx.docs.find((d) => d.id === docId);
      if (!doc) return;
      ctx.onToast(`Rendering page ${page} of ${doc.citekey ? `@${doc.citekey}` : doc.title}…`);
      const { snapshotDocPage } = await import('./pdf_page_snapshot');
      const snap = await snapshotDocPage(doc, page);
      if (!host.isConnected) return ctx.onToast('Reopen the occlusion editor to take this snapshot again.');
      if (!snap.ok) {
        ctx.onToast(`Could not snapshot the page: ${snap.error}.`);
        return;
      }
      ankiUi.creatorCustomImageUrl = snap.dataUrl;
      ankiUi.creatorOcclusionPreset = 'custom_image';
      ankiUi.creatorSourceDocId = doc.id;
      ankiUi.creatorSourcePage = snap.page;
      ankiUi.creatorOcclusionMasks = [];
      edit();
      ctx.onToast(`Page ${snap.page} of ${snap.numPages} is ready. Drag over the parts to hide.`);
      rerender();
    });

    host.querySelector('#ank-occ-add-box')?.addEventListener('click', () => {
      ankiUi.creatorOcclusionMasks.push({
        id: uid('cmask'),
        x: 15 + (ankiUi.creatorOcclusionMasks.length * 12) % 55,
        y: 25 + (ankiUi.creatorOcclusionMasks.length * 10) % 45,
        w: 22,
        h: 18,
        label: `Region ${ankiUi.creatorOcclusionMasks.length + 1}`,
      });
      edit();
      rerender();
    });

    host.querySelectorAll<HTMLInputElement>('[data-occ-mask-label]').forEach((inp) => {
      inp.addEventListener('input', () => {
        const mask = ankiUi.creatorOcclusionMasks.find((m) => m.id === inp.dataset.occMaskLabel);
        if (mask) mask.label = inp.value;
        edit();
      });
    });

    host.querySelectorAll<HTMLElement>('[data-occ-mask-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ankiUi.creatorOcclusionMasks = ankiUi.creatorOcclusionMasks.filter(
          (m) => m.id !== btn.dataset.occMaskDel
        );
        edit();
        rerender();
      });
    });

    // Rubber-band rectangle drawing on #ank-occ-editor-stage
    const occStage = host.querySelector<HTMLElement>('#ank-occ-editor-stage');
    const rubber = host.querySelector<HTMLElement>('#ank-occ-rubberband');
    let drawStart: { xPct: number; yPct: number } | null = null;

    occStage?.addEventListener('mousedown', (ev) => {
      const rect = occStage.getBoundingClientRect();
      drawStart = {
        xPct: ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100,
        yPct: ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100,
      };
      if (rubber) {
        rubber.style.display = 'block';
        rubber.style.left = `${drawStart.xPct}%`;
        rubber.style.top = `${drawStart.yPct}%`;
        rubber.style.width = '1%';
        rubber.style.height = '1%';
      }
    });

    occStage?.addEventListener('mousemove', (ev) => {
      if (!drawStart || !occStage || !rubber) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.min(drawStart.xPct, curX);
      const y = Math.min(drawStart.yPct, curY);
      const w = Math.abs(curX - drawStart.xPct);
      const h = Math.abs(curY - drawStart.yPct);
      rubber.style.left = `${x}%`;
      rubber.style.top = `${y}%`;
      rubber.style.width = `${w}%`;
      rubber.style.height = `${h}%`;
    });

    const finishOccDraw = (ev: MouseEvent) => {
      if (!drawStart || !occStage) return;
      const rect = occStage.getBoundingClientRect();
      const curX = Math.max(0, Math.min(100, ((ev.clientX - rect.left) / Math.max(1, rect.width)) * 100));
      const curY = Math.max(0, Math.min(100, ((ev.clientY - rect.top) / Math.max(1, rect.height)) * 100));
      const x = Math.round(Math.min(drawStart.xPct, curX));
      const y = Math.round(Math.min(drawStart.yPct, curY));
      const w = Math.round(Math.abs(curX - drawStart.xPct));
      const h = Math.round(Math.abs(curY - drawStart.yPct));
      drawStart = null;
      if (rubber) rubber.style.display = 'none';
      if (w >= 4 && h >= 4) {
        ankiUi.creatorOcclusionMasks.push({
          id: uid('cmask'),
          x,
          y,
          w,
          h,
          label: `Concept ${ankiUi.creatorOcclusionMasks.length + 1}`,
        });
        edit();
        rerender();
      }
    };
    occStage?.addEventListener('mouseup', finishOccDraw);

  }
}
