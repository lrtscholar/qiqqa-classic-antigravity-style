// Anki studio card creators: cloze, basic and visual image/formula occlusion drawing.

import type { SrsCardItem } from './bridge';
import { autoGenerateAnkiDeckFromDocHighlights, clozeifySentence } from './knowledge_actions';
import { loadSuiteState, persistSuiteView } from './knowledge_state';
import type {
  AnkiCreatorKind,
  AnkiSuiteState,
  KnowledgeSuiteCtx,
  OcclusionDiagramPreset,
  PersistedKnowledgeSuitesState,
} from './knowledge_types';
import { ankiUi } from './knowledge_anki_ui_state';
import { uid, DEFAULT_ANKI_DECK } from './knowledge_util';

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
    frontTa.focus();
  });

  host.querySelector('#ank-save-card-btn')?.addEventListener('click', async () => {
    const deck = host.querySelector<HTMLSelectElement>('#ank-new-deck')?.value || DEFAULT_ANKI_DECK;
    const docId = host.querySelector<HTMLSelectElement>('#ank-new-doc')?.value || '';
    const docPage = parseInt(host.querySelector<HTMLInputElement>('#ank-new-page')?.value || '1', 10) || 1;
    const tags = (host.querySelector<HTMLInputElement>('#ank-new-tags')?.value || '')
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean);
    const typeAnswer = host.querySelector<HTMLInputElement>('#ank-new-typeans')?.checked === true;
    const front = (host.querySelector<HTMLTextAreaElement>('#ank-new-front')?.value || '').trim();
    const back = (host.querySelector<HTMLTextAreaElement>('#ank-new-back')?.value || '').trim();

    if (!front) {
      ctx.onToast('Card Front cannot be empty.');
      return;
    }

    const now = Date.now();
    const anchor = docId ? `${docId}#p=${docPage}` : null;
    const kind: SrsCardItem['card_kind'] =
      anki.creatorKind === 'cloze'
        ? 'cloze'
        : front.includes('$') || back.includes('$')
          ? 'math_formula'
          : 'basic';

    const c1Id = uid('srs');
    anki.cards.unshift({
      id: c1Id,
      deck_id: deck,
      source_anchor_id: anchor,
      card_kind: kind,
      source_label: docId ? `Paper p.${docPage}` : 'Manual Studio',
      front: anki.creatorKind === 'cloze' ? clozeifySentence(front) : front,
      back: back || '—',
      stability: 0,
      difficulty: 5.0,
      reps: 0,
      lapses: 0,
      state: 0,
      due_at_ms: now,
    });
    anki.cardMeta[c1Id] = {
      tags,
      flag: 'none',
      suspended: false,
      buriedUntilDay: null,
      docId: docId || undefined,
      docPage: docId ? docPage : undefined,
      typeAnswer: typeAnswer && anki.creatorKind !== 'cloze' ? true : undefined,
      createdAtMs: now,
    };

    if (anki.creatorKind === 'bidirectional' && back) {
      const c2Id = uid('srs-rev');
      anki.cards.unshift({
        id: c2Id,
        deck_id: deck,
        source_anchor_id: anchor,
        card_kind: kind,
        source_label: 'Bidirectional Reverse',
        front: back,
        back: front,
        stability: 0,
        difficulty: 5.0,
        reps: 0,
        lapses: 0,
        state: 0,
        due_at_ms: now,
      });
      anki.cardMeta[c2Id] = {
        tags: [...tags, 'reverse'],
        flag: 'none',
        suspended: false,
        buriedUntilDay: null,
        docId: docId || undefined,
        docPage: docId ? docPage : undefined,
        typeAnswer: typeAnswer ? true : undefined,
        createdAtMs: now,
      };
    }

    if (!await persistSuiteView(state)) return;
    ctx.onToast(anki.creatorKind === 'bidirectional' && back ? 'Created both Forward and Reverse cards.' : 'Added card to FSRS-6 deck.');
    ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
    rerender();
  });

  // Visual Image / Formula Occlusion Creator Interactive Drawing
  if (anki.subView === 'create' && anki.creatorKind === 'occlusion') {
    host.querySelector<HTMLSelectElement>('#ank-occ-preset')?.addEventListener('change', (ev) => {
      ankiUi.creatorOcclusionPreset = (ev.target as HTMLSelectElement).value as OcclusionDiagramPreset;
      rerender();
    });

    host.querySelector<HTMLInputElement>('#ank-occ-hideall')?.addEventListener('change', (ev) => {
      ankiUi.creatorHideAllGuessOne = (ev.target as HTMLInputElement).checked;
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
          ankiUi.creatorCustomImageUrl = String(reader.result || '');
          ankiUi.creatorOcclusionPreset = 'custom_image';
          ankiUi.creatorSourceDocId = '';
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
      if (!snap.ok) {
        ctx.onToast(`Could not snapshot the page: ${snap.error}.`);
        return;
      }
      ankiUi.creatorCustomImageUrl = snap.dataUrl;
      ankiUi.creatorOcclusionPreset = 'custom_image';
      ankiUi.creatorSourceDocId = doc.id;
      ankiUi.creatorSourcePage = snap.page;
      ankiUi.creatorOcclusionMasks = [];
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
      rerender();
    });

    host.querySelectorAll<HTMLInputElement>('[data-occ-mask-label]').forEach((inp) => {
      inp.addEventListener('change', () => {
        const mask = ankiUi.creatorOcclusionMasks.find((m) => m.id === inp.dataset.occMaskLabel);
        if (mask) mask.label = inp.value;
      });
    });

    host.querySelectorAll<HTMLElement>('[data-occ-mask-del]').forEach((btn) => {
      btn.addEventListener('click', () => {
        ankiUi.creatorOcclusionMasks = ankiUi.creatorOcclusionMasks.filter(
          (m) => m.id !== btn.dataset.occMaskDel
        );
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
        rerender();
      }
    };
    occStage?.addEventListener('mouseup', finishOccDraw);

    host.querySelector('#ank-occ-save')?.addEventListener('click', async () => {
      if (ankiUi.creatorOcclusionMasks.length === 0) {
        ctx.onToast('Draw at least 1 mask rectangle on the diagram.');
        return;
      }
      const deck = host.querySelector<HTMLSelectElement>('#ank-occ-deck')?.value || DEFAULT_ANKI_DECK;
      const promptText =
        host.querySelector<HTMLInputElement>('#ank-occ-prompt')?.value ||
        'Identify the highlighted masked node:';
      const now = Date.now();
      const rectsCopy = ankiUi.creatorOcclusionMasks.map((m) => ({ ...m }));

      // Generate 1 card per mask ("Hide All, Guess One" or "Hide One, Guess One")
      for (const mask of rectsCopy) {
        const cid = uid('srs-occ');
        const srcDoc =
          ankiUi.creatorOcclusionPreset === 'custom_image' && ankiUi.creatorSourceDocId
            ? ctx.docs.find((d) => d.id === ankiUi.creatorSourceDocId)
            : undefined;
        anki.cards.unshift({
          id: cid,
          deck_id: deck,
          source_anchor_id: srcDoc ? `${srcDoc.id}#p=${ankiUi.creatorSourcePage}` : null,
          card_kind: 'image_occlusion',
          source_label: srcDoc ? `@${srcDoc.citekey || srcDoc.id.slice(0, 8)} (p. ${ankiUi.creatorSourcePage})` : 'Visual Occlusion',
          front: promptText,
          back: `**Answer**: ${mask.label}`,
          stability: 0,
          difficulty: 5.2,
          reps: 0,
          lapses: 0,
          state: 0,
          due_at_ms: now,
          occlusion_labels: rectsCopy.map((r) => r.label),
        });
        anki.cardMeta[cid] = {
          tags: ['image-occlusion', ankiUi.creatorOcclusionPreset],
          flag: 'none',
          suspended: false,
          buriedUntilDay: null,
          occlusionPreset: ankiUi.creatorOcclusionPreset,
          occlusionImageDataUrl:
            ankiUi.creatorOcclusionPreset === 'custom_image' ? ankiUi.creatorCustomImageUrl : undefined,
          occlusionRects: rectsCopy,
          activeMaskId: mask.id,
          hideAllGuessOne: ankiUi.creatorHideAllGuessOne,
          docId: srcDoc?.id,
          docPage: srcDoc ? ankiUi.creatorSourcePage : undefined,
          createdAtMs: now,
        };
      }

      anki.subView = 'study';
      if (!await persistSuiteView(state)) return;
      ctx.onMutateSrsCards?.([...loadSuiteState().anki.cards]);
      ctx.onToast(`Generated ${rectsCopy.length} Visual Occlusion card(s).`);
      rerender();
    });
  }
}
