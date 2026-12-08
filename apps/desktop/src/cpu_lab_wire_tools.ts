// CPU lab wiring for copilot tools 2 to 8: grounded Q&A, fact-checker, gap radar, Reviewer #2, related work, paper brief and glossary.

import {
  analyzeResearchGapsAndQuestions,
  assembleThematicRelatedWork,
  critiqueManuscriptReviewer2,
  extractSevenSlotPaperBrief,
  synthesizeGroundedMultiPaperQa,
  verifyManuscriptClaim,
} from './cpu_lab_copilot';
import { extractAcronymGlossaryFromText, extractReferenceCitationsFromText } from './cpu_lab_extractors';
import { generateLocalCpuLlmText } from './cpu_lab_model';
import { safeCitekey, semanticSearchCorpus } from './cpu_lab_search';
import { saveLabState } from './cpu_lab_state';
import type { BriefSlotId, CpuAiLabPersistedState } from './cpu_lab_state';
import { copyTextToClipboard } from './cpu_lab_styles';
import type { CpuSemanticLlmCtx } from './cpu_lab_types';
import { checkModelCitations } from './llm_citation_check';
import { buildGlossarySourceText, buildSampleDraftFromCorpus } from './cpu_lab_ui_tools';

export function wireCpuLabQaFactAndGapTools({
  container,
  ctx,
  renderAll,
  state,
}: {
  container: HTMLElement;
  ctx: CpuSemanticLlmCtx;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
}) {
  // Tool 2: Grounded Q&A wiring
  const runQaNow = (): void => {
    const inp = container.querySelector<HTMLInputElement>('#cai-qa-input');
    if (inp) state.qaQuestion = inp.value;
    saveLabState(state);
    renderAll();
  };
  container.querySelector('#cai-btn-run-qa')?.addEventListener('click', runQaNow);
  container.querySelector<HTMLInputElement>('#cai-qa-input')?.addEventListener('keydown', (e) => {
    if (e.key === 'Enter') runQaNow();
  });
  container.querySelector('#cai-btn-clear-qa-llm')?.addEventListener('click', () => {
    state.qaLlmOverride = '';
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-qa-llm')?.addEventListener('click', async () => {
    const inp = container.querySelector<HTMLInputElement>('#cai-qa-input');
    if (inp) state.qaQuestion = inp.value;
    const { hits } = synthesizeGroundedMultiPaperQa(state.qaQuestion, ctx.items, state.engine);
    if (hits.length === 0) {
      ctx.onToast('No passages available to ground Q&A.');
      return;
    }
    ctx.onToast(`Querying local CPU model (${state.connector.chatModel})...`);
    const contextBlock = hits
      .slice(0, 6)
      .map((h) => `[@${h.citekey}, p.${h.page}] (${h.title}): "${h.snippet}"`)
      .join('\n\n');
    const out = await generateLocalCpuLlmText(
      state.connector,
      'Answer only from the provided passages. End every sentence with the citation [@citekey, p.X] of the passage it comes from. If the passages do not answer the question, say so.',
      `Question: ${state.qaQuestion}\n\nRetrieved Passages:\n${contextBlock}`
    );
    if (out.ok && out.text) {
      state.qaLlmOverride = out.text;
      ctx.onToast('Local model answered. Each sentence is checked against the passage it cites.');
    } else {
      ctx.onToast(`Local LLM offline (${out.error ?? 'unreachable'}) — showing the quoted-passage answer only.`);
    }
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-qa-export')?.addEventListener('click', () => {
    const q = state.qaQuestion || 'Multi-Paper Synthesis Question';
    const { sentences } = synthesizeGroundedMultiPaperQa(q, ctx.items, state.engine);
    const md = [
      `---`,
      `title: "Grounded Q&A — ${q.replace(/"/g, "'")}"`,
      `tags: [folio-ai-lab, cited-qa]`,
      `---`,
      `# ${q}`,
      ``,
      ...(state.qaLlmOverride
        ? [
            `## Local model answer (unverified; checked by word overlap)\n`,
            ...checkModelCitations(
              state.qaLlmOverride,
              synthesizeGroundedMultiPaperQa(q, ctx.items, state.engine).hits.slice(0, 6).map((h) => ({ citekey: h.citekey, page: h.page, snippet: h.snippet }))
            ).map((c) => `- ${c.sentence} — *${c.status === 'supported' ? `matches cited passage (${c.overlapPct}% word overlap)` : c.status === 'weak' ? `cited passage does not say this (${c.overlapPct}% overlap)` : c.status === 'unknown-source' ? 'cites a passage the model was not given' : 'no citation'}*`),
            ``,
          ]
        : []),
      `## Answer lines quoted from your library`,
      ...sentences.map((s) => `- **${s.section}:** ${s.statement}\n  - *Quote (${s.verificationKind}):* "${s.verbatimQuote}"`),
    ].join('\n');
    if (ctx.onSendToNotes) {
      ctx.onSendToNotes(md, `Grounded Q&A: ${q.slice(0, 44)}`);
      ctx.onToast('Exported Grounded Q&A to Obsidian Note.');
    } else {
      copyTextToClipboard(md, ctx.onToast, 'Obsidian Q&A Note');
    }
  });

  // Tool 3: Fact-Checker wiring
  container.querySelector('#cai-btn-run-fact')?.addEventListener('click', () => {
    const ta = container.querySelector<HTMLTextAreaElement>('#cai-fact-input');
    if (ta) state.factClaim = ta.value;
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-export-fact')?.addEventListener('click', () => {
    const ta = container.querySelector<HTMLTextAreaElement>('#cai-fact-input');
    const cl = ta ? ta.value : state.factClaim;
    const res = verifyManuscriptClaim(cl, ctx.items, state.engine);
    const md = [
      `# Claim Verification Report`,
      `**Claim:** ${cl}`,
      `**Calibrated Rewrite:** ${res.calibratedRewrite}`,
      `## Supporting Evidence (${res.supporting.length})`,
      ...res.supporting.map((c) => `- [@${c.citekey}, p.${c.page}] (${c.confidencePct}%): "${c.quote}"`),
      `## Contrasting / Boundary Conditions (${res.contrasting.length})`,
      ...res.contrasting.map((c) => `- [@${c.citekey}, p.${c.page}] (${c.confidencePct}%): "${c.quote}"`),
    ].join('\n\n');
    if (ctx.onSendToNotes) ctx.onSendToNotes(md, `Fact-Check: ${cl.slice(0, 40)}`);
    else copyTextToClipboard(md, ctx.onToast, 'Fact-Check Report');
  });

  // Tool 4: Gap Radar wiring
  container.querySelector('#cai-btn-run-gaps')?.addEventListener('click', () => {
    const inp = container.querySelector<HTMLInputElement>('#cai-gap-focus');
    if (inp) state.gapFocusQuery = inp.value;
    saveLabState(state);
    renderAll();
  });
  container.querySelectorAll<HTMLInputElement>('[data-gap-doc]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.gapDoc ?? '';
      const set = new Set(state.gapSelectedDocIds);
      if (cb.checked) set.add(id);
      else set.delete(id);
      state.gapSelectedDocIds = Array.from(set);
      saveLabState(state);
      renderAll();
    });
  });
  container.querySelector('#cai-btn-gap-send-notes')?.addEventListener('click', () => {
    const res = analyzeResearchGapsAndQuestions(ctx.items, state.gapSelectedDocIds, state.gapFocusQuery);
    const md = [
      `# Research Gap & Candidate RQ Radar`,
      `## Candidate Thesis / Paper Research Questions`,
      ...res.candidateRqs.map((r) => `${r.rank}. **${r.rqText}**\n   - *Design:* ${r.studyDesign}\n   - *Anchors:* ${r.anchorCitekeys.map((k) => `@${k}`).join(', ')}`),
      `## Extracted Limitations & Open Problems`,
      ...res.findings.map((f) => `- **[${f.kind}] @${f.citekey} (p.${f.page}):** ${f.excerpt}`),
    ].join('\n\n');
    if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Research-gap finder');
    else copyTextToClipboard(md, ctx.onToast, 'Gap Radar Report');
  });
  container.querySelector('#cai-btn-gap-send-matrix')?.addEventListener('click', () => {
    const res = analyzeResearchGapsAndQuestions(ctx.items, state.gapSelectedDocIds, state.gapFocusQuery);
    if (!ctx.onSendToMatrix) {
      ctx.onToast('Matrix callback not wired in this view — copied limitations summary.');
      return;
    }
    let sent = 0;
    for (const f of res.findings) {
      ctx.onSendToMatrix(f.docId, 'limitations', f.excerpt);
      sent++;
    }
    ctx.onToast(`Sent ${sent} limitation & boundary statements to Synthesis Matrix.`);
  });
}

export function wireCpuLabReviewerAndRelatedWork({
  container,
  ctx,
  renderAll,
  state,
}: {
  container: HTMLElement;
  ctx: CpuSemanticLlmCtx;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
}) {
  // Tool 5: Reviewer #2 wiring
  container.querySelector('#cai-btn-run-rev2')?.addEventListener('click', () => {
    const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
    const sec = container.querySelector<HTMLSelectElement>('#cai-rev2-section');
    if (ta) state.rev2ManuscriptText = ta.value;
    if (sec) state.rev2SectionKind = sec.value as CpuAiLabPersistedState['rev2SectionKind'];
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-rev2-sample')?.addEventListener('click', () => {
    state.rev2ManuscriptText = buildSampleDraftFromCorpus(ctx.items);
    saveLabState(state);
    renderAll();
  });
  container.querySelectorAll<HTMLButtonElement>('[data-insert-draft-cite]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const cite = btn.dataset.insertDraftCite ?? '';
      const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
      const cur = (ta ? ta.value : state.rev2ManuscriptText) || buildSampleDraftFromCorpus(ctx.items);
      state.rev2ManuscriptText = `${cur.replace(/[.!?]\s*$/, '')} ${cite}.`;
      saveLabState(state);
      ctx.onToast(`Inserted ${cite} into manuscript draft.`);
      renderAll();
    });
  });
  container.querySelectorAll<HTMLInputElement>('[data-rev2-chk]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const id = cb.dataset.rev2Chk ?? '';
      state.rev2CheckedIds[id] = cb.checked;
      saveLabState(state);
      renderAll();
    });
  });
  container.querySelector('#cai-btn-clear-rev2-llm')?.addEventListener('click', () => {
    state.rev2LlmReport = '';
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-rev2-llm')?.addEventListener('click', async () => {
    const ta = container.querySelector<HTMLTextAreaElement>('#cai-rev2-input');
    if (ta) state.rev2ManuscriptText = ta.value;
    ctx.onToast(`Running draft critique with your local model (${state.connector.chatModel})…`);
    const out = await generateLocalCpuLlmText(
      state.connector,
      'You are Reviewer #2 at a top peer-reviewed venue. Provide concise, constructive critiques on clarity, identification/validity threats, overclaiming, and missing methodological details.',
      state.rev2ManuscriptText || buildSampleDraftFromCorpus(ctx.items)
    );
    if (out.ok && out.text) {
      state.rev2LlmReport = out.text;
      ctx.onToast('Local LLM Referee #2 critique complete.');
    } else {
      ctx.onToast('Local model unreachable. Showing the built-in heuristic critique instead.');
    }
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-rev2-export')?.addEventListener('click', () => {
    const draft = state.rev2ManuscriptText || buildSampleDraftFromCorpus(ctx.items);
    const audit = critiqueManuscriptReviewer2(draft, state.rev2SectionKind, ctx.items, state.engine.dim);
    const md = [
      `# Draft critique, heuristic (${audit.overallScore}/100 — ${audit.recommendation})`,
      ...audit.axes.map((a) => `- **${a.label} (${a.score}/100):** ${a.verdict}`),
      `## Forgotten Library Citations`,
      ...audit.missingCitations.map((m) => `- \`@${m.citekey}\` — ${m.title} (${m.reason})`),
      `## Actionable Revision Checklist`,
      ...audit.checklist.map((c) => `- [${state.rev2CheckedIds[c.id] ? 'x' : ' '}] **[${c.severity}] ${c.category}:** ${c.instruction}`),
    ].join('\n');
    if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Draft critique');
    else copyTextToClipboard(md, ctx.onToast, 'Reviewer #2 Report');
  });

  // Tool 6: Related-Work Assembler wiring
  container.querySelector('#cai-rw-style')?.addEventListener('change', (ev) => {
    state.rwCiteStyle = (ev.target as HTMLSelectElement).value as CpuAiLabPersistedState['rwCiteStyle'];
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-rw-clusters')?.addEventListener('change', (ev) => {
    const v = (ev.target as HTMLSelectElement).value;
    state.rwClusterCount = v === 'auto' ? 'auto' : (Number(v) as 2 | 3 | 4);
    saveLabState(state);
    renderAll();
  });
  container.querySelectorAll<HTMLInputElement>('[data-rw-doc]').forEach((cb) => {
    cb.addEventListener('change', () => {
      const base =
        state.rwSelectedDocIds.length > 0
          ? state.rwSelectedDocIds
          : ctx.items.slice(0, Math.min(6, ctx.items.length)).map((it) => it.doc.id);
      const set = new Set(base);
      const id = cb.dataset.rwDoc ?? '';
      if (cb.checked) {
        if (set.size >= 15) {
          ctx.onToast('Maximum 15 papers per Related-Work synthesis.');
          cb.checked = false;
          return;
        }
        set.add(id);
      } else {
        set.delete(id);
      }
      state.rwSelectedDocIds = Array.from(set);
      saveLabState(state);
      renderAll();
    });
  });
  container.querySelector('#cai-btn-rw-all15')?.addEventListener('click', () => {
    state.rwSelectedDocIds = ctx.items.slice(0, 15).map((it) => it.doc.id);
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-rw-autoselect')?.addEventListener('click', () => {
    const inp = container.querySelector<HTMLInputElement>('#cai-rw-topic');
    state.rwTopicHint = inp ? inp.value : state.rwTopicHint;
    if (!state.rwTopicHint.trim()) {
      state.rwSelectedDocIds = ctx.items.slice(0, Math.min(8, ctx.items.length)).map((it) => it.doc.id);
    } else {
      const hits = semanticSearchCorpus(state.rwTopicHint, ctx.items, { dim: state.engine.dim, topK: 15, mmrLambda: 0.65 });
      const ids = Array.from(new Set(hits.map((h) => h.docId))).slice(0, 10);
      if (ids.length > 0) state.rwSelectedDocIds = ids;
    }
    saveLabState(state);
    renderAll();
  });
  const getCurrentRwDraft = (): string => {
    const ids =
      state.rwSelectedDocIds.length > 0
        ? state.rwSelectedDocIds
        : ctx.items.slice(0, Math.min(6, ctx.items.length)).map((it) => it.doc.id);
    return state.rwLlmDraft || assembleThematicRelatedWork(ctx.items, ids, state.rwCiteStyle, state.rwClusterCount, state.engine.dim).fullDraft;
  };
  container.querySelector('#cai-btn-rw-copy')?.addEventListener('click', () => {
    copyTextToClipboard(getCurrentRwDraft(), ctx.onToast, 'Related-Work Draft');
  });
  container.querySelector('#cai-btn-rw-notes')?.addEventListener('click', () => {
    const md = getCurrentRwDraft();
    if (ctx.onSendToNotes) {
      ctx.onSendToNotes(md, 'Thematic Related-Work Draft');
      ctx.onToast('Sent Thematic Related-Work Draft to Notes.');
    } else {
      copyTextToClipboard(md, ctx.onToast, 'Related-Work Draft');
    }
  });
  container.querySelector('#cai-btn-clear-rw-llm')?.addEventListener('click', () => {
    state.rwLlmDraft = '';
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-rw-llm')?.addEventListener('click', async () => {
    const baseDraft = getCurrentRwDraft();
    ctx.onToast(`Polishing Related-Work prose via local CPU LLM (${state.connector.chatModel})...`);
    const out = await generateLocalCpuLlmText(
      state.connector,
      'Polish the following academic Related Work paragraphs for smooth transitions while strictly preserving every inline citation key unchanged.',
      baseDraft
    );
    if (out.ok && out.text) {
      state.rwLlmDraft = out.text;
      ctx.onToast('Local LLM Related-Work polish complete.');
    } else {
      ctx.onToast('Local LLM offline — deterministic thematic draft preserved.');
    }
    saveLabState(state);
    renderAll();
  });
}

export function wireCpuLabPaperBrief({
  container,
  ctx,
  renderAll,
  state,
}: {
  container: HTMLElement;
  ctx: CpuSemanticLlmCtx;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
}) {
  // Tool 7: 7-Slot Paper Brief wiring
  container.querySelector('#cai-brief-doc-select')?.addEventListener('change', (ev) => {
    state.briefSelectedDocId = (ev.target as HTMLSelectElement).value;
    saveLabState(state);
    renderAll();
  });
  const activeBriefItem = ctx.items.find((it) => it.doc.id === state.briefSelectedDocId) ?? ctx.items[0];
  container.querySelectorAll<HTMLTextAreaElement>('[data-brief-slot-input]').forEach((ta) => {
    ta.addEventListener('change', () => {
      if (!activeBriefItem) return;
      const slotId = ta.dataset.briefSlotInput as BriefSlotId;
      if (!state.briefEdits[activeBriefItem.doc.id]) state.briefEdits[activeBriefItem.doc.id] = {};
      state.briefEdits[activeBriefItem.doc.id][slotId] = ta.value;
      saveLabState(state);
    });
  });
  container.querySelector('#cai-btn-brief-reset')?.addEventListener('click', () => {
    if (activeBriefItem) {
      delete state.briefEdits[activeBriefItem.doc.id];
      saveLabState(state);
      renderAll();
    }
  });
  container.querySelectorAll<HTMLButtonElement>('[data-slot-matrix]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeBriefItem) return;
      const slotId = btn.dataset.slotMatrix as BriefSlotId;
      const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
      const found = slots.find((s) => s.id === slotId);
      if (!found) return;
      if (ctx.onSendToMatrix) {
        ctx.onSendToMatrix(activeBriefItem.doc.id, found.matrixColId, found.value);
        ctx.onToast(`Sent "${found.label}" to Synthesis Matrix (@${safeCitekey(activeBriefItem.doc)}).`);
      } else {
        copyTextToClipboard(found.value, ctx.onToast, found.label);
      }
    });
  });
  container.querySelector('#cai-btn-brief-all-matrix')?.addEventListener('click', () => {
    if (!activeBriefItem) return;
    const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
    if (ctx.onSendToMatrix) {
      for (const sl of slots) {
        ctx.onSendToMatrix(activeBriefItem.doc.id, sl.matrixColId, `[${sl.label}] ${sl.value}`);
      }
      ctx.onToast(`Synced all 7 structured slots for @${safeCitekey(activeBriefItem.doc)} to Synthesis Matrix.`);
    } else {
      copyTextToClipboard(slots.map((s) => `${s.label}: ${s.value}`).join('\n'), ctx.onToast, '7-Slot Brief');
    }
  });
  container.querySelectorAll<HTMLButtonElement>('[data-slot-card]').forEach((btn) => {
    btn.addEventListener('click', () => {
      if (!activeBriefItem) return;
      const slotId = btn.dataset.slotCard as BriefSlotId;
      const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
      const found = slots.find((s) => s.id === slotId);
      if (!found) return;
      const ck = safeCitekey(activeBriefItem.doc);
      const front = `[${found.label}] In @${ck} (${activeBriefItem.doc.title}), what is the ${found.label.toLowerCase()}?`;
      const back = `${found.value} (p.${found.sourcePage})`;
      if (ctx.onCreateFlashcard) {
        ctx.onCreateFlashcard(activeBriefItem.doc, front, back);
        ctx.onToast(`Created FSRS flashcard: ${found.label} (@${ck})`);
      } else {
        copyTextToClipboard(`Q: ${front}\nA: ${back}`, ctx.onToast, 'Flashcard');
      }
    });
  });
  container.querySelector('#cai-btn-brief-flashcards')?.addEventListener('click', () => {
    if (!activeBriefItem) return;
    const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
    const ck = safeCitekey(activeBriefItem.doc);
    if (ctx.onCreateFlashcard) {
      for (const sl of slots) {
        ctx.onCreateFlashcard(
          activeBriefItem.doc,
          `[${sl.label} — @${ck}] ${activeBriefItem.doc.title}`,
          `${sl.value} (p.${sl.sourcePage})`
        );
      }
      ctx.onToast(`Generated 7 FSRS flashcards from @${ck} Structured Brief.`);
    } else {
      copyTextToClipboard(slots.map((s) => `Q: ${s.label} (@${ck})\nA: ${s.value}`).join('\n\n'), ctx.onToast, '7 Flashcards');
    }
  });
  container.querySelector('#cai-btn-brief-notes')?.addEventListener('click', () => {
    if (!activeBriefItem) return;
    const slots = extractSevenSlotPaperBrief(activeBriefItem, state.briefEdits[activeBriefItem.doc.id]);
    const ck = safeCitekey(activeBriefItem.doc);
    const md = [
      `# 7-Slot Literature Brief — @${ck}`,
      `**Title:** ${activeBriefItem.doc.title}`,
      `**Authors:** ${activeBriefItem.doc.authors_display} (${activeBriefItem.doc.year ?? 'n.d.'})`,
      ``,
      ...slots.map((s) => `### ${s.label} (p.${s.sourcePage})\n${s.value}`),
    ].join('\n\n');
    if (ctx.onSendToNotes) ctx.onSendToNotes(md, `7-Slot Brief: @${ck}`);
    else copyTextToClipboard(md, ctx.onToast, '7-Slot Brief Note');
  });
}

export function wireCpuLabGlossary({
  container,
  ctx,
  renderAll,
  state,
}: {
  container: HTMLElement;
  ctx: CpuSemanticLlmCtx;
  renderAll: () => void;
  state: CpuAiLabPersistedState;
}) {
  // Tool 8: Glossary & Missing-Reference Detector wiring
  container.querySelector('#cai-gloss-mode')?.addEventListener('change', (ev) => {
    state.glossMode = (ev.target as HTMLSelectElement).value as CpuAiLabPersistedState['glossMode'];
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-gloss-doc')?.addEventListener('change', (ev) => {
    state.glossDocId = (ev.target as HTMLSelectElement).value;
    saveLabState(state);
    renderAll();
  });
  container.querySelector('#cai-btn-run-gloss')?.addEventListener('click', () => {
    const ta = container.querySelector<HTMLTextAreaElement>('#cai-gloss-custom-text');
    if (ta) state.glossCustomText = ta.value;
    saveLabState(state);
    renderAll();
  });
  container.querySelector<HTMLInputElement>('#cai-gloss-filter')?.addEventListener('input', (ev) => {
    const el = ev.target as HTMLInputElement;
    const pos = el.selectionStart ?? el.value.length;
    state.glossFilter = el.value;
    saveLabState(state);
    renderAll();
    const next = container.querySelector<HTMLInputElement>('#cai-gloss-filter');
    if (next) {
      next.focus();
      next.setSelectionRange(pos, pos);
    }
  });
  const curGlossText = buildGlossarySourceText(state, ctx.items);
  const curRefs = extractReferenceCitationsFromText(curGlossText, ctx.items.map((i) => i.doc));
  container.querySelectorAll<HTMLButtonElement>('[data-add-missing-idx]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const idx = Number(btn.dataset.addMissingIdx || '0');
      const ref = curRefs[idx];
      if (!ref) return;
      if (ctx.onAddMissingRef) {
        ctx.onAddMissingRef(ref);
        ctx.onToast(`Added missing reference: ${ref.titleGuess.slice(0, 48)}`);
      } else {
        copyTextToClipboard(ref.raw, ctx.onToast, 'Missing Reference');
      }
    });
  });
  container.querySelector('#cai-btn-add-all-missing')?.addEventListener('click', () => {
    const missing = curRefs.filter((r) => !r.matchedDocId);
    if (ctx.onAddMissingRef) {
      for (const r of missing) ctx.onAddMissingRef(r);
      ctx.onToast(`Queued ${missing.length} missing reference(s) into Library.`);
    } else {
      copyTextToClipboard(missing.map((m) => m.raw).join('\n'), ctx.onToast, 'Missing References');
    }
  });
  container.querySelector('#cai-btn-gloss-cards')?.addEventListener('click', () => {
    const gloss = extractAcronymGlossaryFromText(curGlossText);
    const targetDoc = ctx.items.find((i) => i.doc.id === state.glossDocId)?.doc ?? ctx.items[0]?.doc;
    if (ctx.onCreateFlashcard && targetDoc && gloss.length > 0) {
      for (const g of gloss.slice(0, 15)) {
        ctx.onCreateFlashcard(targetDoc, `What does the technical acronym "${g.acronym}" stand for?`, `${g.expansion} (appears ${g.count}×)`);
      }
      ctx.onToast(`Created ${Math.min(15, gloss.length)} acronym FSRS flashcards.`);
    } else {
      copyTextToClipboard(gloss.map((g) => `${g.acronym}: ${g.expansion}`).join('\n'), ctx.onToast, 'Acronym Glossary');
    }
  });
  container.querySelector('#cai-btn-gloss-notes')?.addEventListener('click', () => {
    const gloss = extractAcronymGlossaryFromText(curGlossText);
    const md = [
      `# Technical Acronym Glossary & Reference Audit`,
      `## Acronyms (${gloss.length})`,
      `| Acronym | Expansion | Occurrences |`,
      `|---|---|---|`,
      ...gloss.map((g) => `| **${g.acronym}** | ${g.expansion} | ${g.count} |`),
      ``,
      `## Extracted References (${curRefs.length})`,
      ...curRefs.map((r) => `- ${r.matchedDocId ? '✓ In Library' : '⚠ Missing'} — **${r.authors} (${r.year ?? 'n.d.'})**: ${r.titleGuess}${r.doi ? ` (DOI: \`${r.doi}\`)` : ''}`),
    ].join('\n');
    if (ctx.onSendToNotes) ctx.onSendToNotes(md, 'Acronym Glossary & Reference Audit');
    else copyTextToClipboard(md, ctx.onToast, 'Glossary & Reference Note');
  });
}
