// Academic Writer event wiring for the shell toolbar and the writing workbench.

import { localYmdHm } from './date_local';
import { fitTextareaToLines } from './fit_textarea';
import { triggerBlobDownload } from './office_download';
import { SAMPLE_MARK_TEXT, isSampleContent, saveState } from './office_state';
import type {
  AcademicOfficeStatsCtx,
  CitationStyleId,
  OfficeStatsPersistedState,
  TrackedChangeItem,
  WriterModeTab,
  WriterTemplateId,
} from './office_types';
import { uid } from './office_util';
import { html, rawHtml, setHtml } from './html_util';
import {
  WRITER_TEMPLATES,
  buildWriterFodtXml,
  buildWriterLatex,
  buildWriterTypst,
  safeRenderKatex,
} from './office_writer_core';
import type { WriterState } from './office_types';
import type { ResolvedBibEntry, WriterTemplateMeta } from './office_writer_core';

/** Wires the Writer shell toolbar: modes, templates, citation style, tracked changes, snapshots, comments, exports and Word push. */
export function wireWriterToolbar({
  ctx,
  host,
  renderedPreview,
  rerenderAll,
  state,
  tplMeta,
  w,
}: {
  ctx: AcademicOfficeStatsCtx;
  host: HTMLElement;
  renderedPreview: { bodyHtml: string; referencesHtml: string; orderedEntries: ResolvedBibEntry[]; };
  rerenderAll: () => void;
  state: OfficeStatsPersistedState;
  tplMeta: WriterTemplateMeta;
  w: WriterState;
}) {
  // Mode buttons
  host.querySelectorAll<HTMLButtonElement>('[data-wmode]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const m = btn.dataset.wmode as WriterModeTab | undefined;
      if (m) {
        w.mode = m;
        saveState(state);
        rerenderAll();
      }
    });
  });

  // Template & Citation style selectors
  host.querySelector<HTMLSelectElement>('#aos-w-tpl')?.addEventListener('change', (ev) => {
    const val = (ev.target as HTMLSelectElement).value as WriterTemplateId;
    w.templateId = val;
    const found = WRITER_TEMPLATES.find((t) => t.id === val);
    if (found) {
      w.targetWords = found.defaultTargetWords;
      w.citationStyle = found.defaultCiteStyle;
    }
    saveState(state);
    ctx.onToast(`Switched layout & citation profile to ${found?.label ?? val}`);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-apply-tpl')?.addEventListener('click', () => {
    const c1 = ctx.docs[0]?.citekey || 'bloom2013management';
    const c2 = ctx.docs[1]?.citekey || 'angrist2009mostly';
    w.bodyMarkdown = tplMeta.starterSections(c1, c2);
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(`Loaded ${tplMeta.label} manuscript structure`);
    rerenderAll();
  });

  host.querySelector<HTMLSelectElement>('#aos-w-cstyle')?.addEventListener('change', (ev) => {
    w.citationStyle = (ev.target as HTMLSelectElement).value as CitationStyleId;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLButtonElement>('#aos-w-toggle-tc')?.addEventListener('click', () => {
    w.trackChangesEnabled = !w.trackChangesEnabled;
    if (w.trackChangesEnabled) w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    rerenderAll();
  });

  host.querySelector<HTMLInputElement>('#aos-w-author')?.addEventListener('change', (ev) => {
    w.currentAuthor = (ev.target as HTMLInputElement).value.trim() || 'Author';
    saveState(state);
  });

  // Snapshot diff detector
  host.querySelector<HTMLButtonElement>('#aos-w-snap-diff')?.addEventListener('click', () => {
    const oldLines = new Set(w.baselineSnapshot.split('\n').map((s) => s.trim()).filter(Boolean));
    const newLines = new Set(w.bodyMarkdown.split('\n').map((s) => s.trim()).filter(Boolean));
    let added = 0;
    const nowStr = localYmdHm();
    for (const nl of newLines) {
      if (!oldLines.has(nl)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'insert',
          text: nl.slice(0, 120),
          beforeContext: 'Manuscript diff',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    for (const ol of oldLines) {
      if (!newLines.has(ol)) {
        w.trackedChanges.unshift({
          id: uid('tc'),
          kind: 'delete',
          text: ol.slice(0, 120),
          beforeContext: 'Removed paragraph/sentence',
          author: w.currentAuthor,
          createdAt: nowStr,
          status: 'pending',
        });
        added++;
      }
    }
    w.baselineSnapshot = w.bodyMarkdown;
    saveState(state);
    ctx.onToast(added > 0 ? `Recorded ${added} tracked redline change(s).` : 'No paragraph diffs since last baseline snapshot.');
    rerenderAll();
  });

  // Add margin comment from current selection
  host.querySelector<HTMLButtonElement>('#aos-w-add-comment')?.addEventListener('click', () => {
    const ta = host.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
    const selected = ta && ta.selectionStart !== ta.selectionEnd
      ? w.bodyMarkdown.slice(ta.selectionStart, ta.selectionEnd).trim()
      : w.title.slice(0, 52);
    w.marginComments.unshift({
      id: uid('mc'),
      anchorQuote: selected.slice(0, 80) || 'General Manuscript Note',
      author: w.currentAuthor,
      comment: 'Verify construct validity and cross-check table numbers prior to submission.',
      createdAt: localYmdHm(),
      resolved: false,
      replies: [],
    });
    saveState(state);
    ctx.onToast('Anchored new reviewer margin comment thread.');
    rerenderAll();
  });

  // Manuscript exporters
  host.querySelectorAll<HTMLButtonElement>('[data-wexp]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const fmt = btn.dataset.wexp;
      const isSample = isSampleContent();
      const slug = `${isSample ? 'SAMPLE_' : ''}${w.title.toLowerCase().replace(/[^a-z0-9]+/g, '_').slice(0, 36) || 'manuscript'}`;
      if (fmt === 'fodt') {
        triggerBlobDownload(`${slug}.fodt`, buildWriterFodtXml(w, ctx.docs), 'application/vnd.oasis.opendocument.text+xml');
        ctx.onToast('Exported LibreOffice Writer Flat OpenDocument (.fodt)');
      } else if (fmt === 'doc') {
        const htmlDoc = html`<!DOCTYPE html><html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:w="urn:schemas-microsoft-com:office:word"><head><meta charset="utf-8"><title>${w.title}</title></head><body style="font-family:Georgia,serif;line-height:1.8;max-width:760px;margin:32px auto;">${isSample ? html`<p style="color:#b91c1c;font-weight:700;">${SAMPLE_MARK_TEXT}</p>` : ''}<h1>${w.title}</h1><p><strong>${w.authors}</strong><br/><em>${w.affiliation}</em></p><h3>Abstract</h3><p>${w.abstractText}</p><hr/>${rawHtml(renderedPreview.bodyHtml)}<h2>References</h2>${rawHtml(renderedPreview.referencesHtml)}</body></html>`.toString();
        triggerBlobDownload(`${slug}.doc`, htmlDoc, 'application/msword');
        ctx.onToast('Exported Word-compatible .doc manuscript');
      } else if (fmt === 'tex') {
        triggerBlobDownload(`${slug}.tex`, `${isSample ? `% ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterLatex(w, ctx.docs)}`, 'application/x-tex');
        ctx.onToast('Exported journal-formatted LaTeX (.tex)');
      } else if (fmt === 'typ') {
        triggerBlobDownload(`${slug}.typ`, `${isSample ? `// ${SAMPLE_MARK_TEXT}\n` : ''}${buildWriterTypst(w, ctx.docs)}`, 'text/plain;charset=utf-8');
        ctx.onToast('Exported Typst (.typ) manuscript');
      } else if (fmt === 'md') {
        const mdOut = `${isSample ? `> **${SAMPLE_MARK_TEXT}**\n\n` : ''}# ${w.title}\n\n**${w.authors}**  \n*${w.affiliation}*\n\n## Abstract\n${w.abstractText}\n\n**Keywords:** ${w.keywords}\n\n${w.bodyMarkdown}\n`;
        triggerBlobDownload(`${slug}.md`, mdOut, 'text/markdown;charset=utf-8');
        ctx.onToast('Exported Markdown (.md) manuscript');
      }
    });
  });

  host.querySelector<HTMLButtonElement>('#aos-w-push-word')?.addEventListener('click', () => {
    if (!ctx.onExportToMainWord) return;
    const blocks: { heading?: string; body: string }[] = [
      { heading: w.title, body: `${w.authors} (${w.affiliation})\n\nAbstract: ${w.abstractText}` },
    ];
    let curHeading: string | undefined = 'Introduction';
    let curLines: string[] = [];
    for (const line of w.bodyMarkdown.split('\n')) {
      if (line.startsWith('#')) {
        if (curLines.length > 0) {
          blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
          curLines = [];
        }
        curHeading = line.replace(/^#+\s*/, '').trim();
      } else {
        curLines.push(line);
      }
    }
    if (curLines.length > 0) blocks.push({ heading: curHeading, body: curLines.join('\n').trim() });
    ctx.onExportToMainWord(blocks);
    ctx.onToast('Sent manuscript sections to Main Folio Word Studio.');
  });
}

/** Wires the writing workbench rendered by renderWriterWorkbench. */
export function wireWriterWorkbench({
  ctx,
  rerenderAll,
  stage,
  state,
  w,
}: {
  ctx: AcademicOfficeStatsCtx;
  rerenderAll: () => void;
  stage: HTMLElement;
  state: OfficeStatsPersistedState;
  w: WriterState;
}) {
  // Wire manuscript inputs
  const bodyTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-body-ta');
  const insertAtCursor = (snippet: string) => {
    if (!bodyTa) {
      w.bodyMarkdown += `\n${snippet}`;
    } else {
      const start = bodyTa.selectionStart ?? w.bodyMarkdown.length;
      const end = bodyTa.selectionEnd ?? start;
      w.bodyMarkdown = w.bodyMarkdown.slice(0, start) + snippet + w.bodyMarkdown.slice(end);
    }
    if (w.trackChangesEnabled) {
      w.trackedChanges.unshift({
        id: uid('tc'),
        kind: 'insert',
        text: snippet.trim().slice(0, 100),
        beforeContext: 'Inserted in editor',
        author: w.currentAuthor,
        createdAt: localYmdHm(),
        status: 'pending',
      });
    }
    saveState(state);
    rerenderAll();
  };

  bodyTa?.addEventListener('input', () => {
    w.bodyMarkdown = bodyTa.value;
    saveState(state);
  });
  bodyTa?.addEventListener('blur', () => rerenderAll());

  stage.querySelector<HTMLInputElement>('#aos-w-title')?.addEventListener('change', (e) => { w.title = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-authors')?.addEventListener('change', (e) => { w.authors = (e.target as HTMLInputElement).value; saveState(state); });
  stage.querySelector<HTMLInputElement>('#aos-w-affil')?.addEventListener('change', (e) => { w.affiliation = (e.target as HTMLInputElement).value; saveState(state); });
  // Scrolling lists show a whole number of rows, never a row cut in half.
  stage.querySelectorAll<HTMLElement>('[data-snap-rows]').forEach((list) => {
    const rows = Array.from(list.children) as HTMLElement[];
    const want = Number(list.dataset.snapRows) || 5;
    if (rows.length <= want) {
      list.style.maxHeight = 'none';
      return;
    }
    const gap = parseFloat(getComputedStyle(list).rowGap) || 0;
    const top = rows[0].offsetTop;
    list.style.maxHeight = `${Math.ceil(rows[want - 1].offsetTop + rows[want - 1].offsetHeight - top + gap / 2)}px`;
  });
  const absTa = stage.querySelector<HTMLTextAreaElement>('#aos-w-abs');
  if (absTa) {
    // Grow the abstract box to whole lines of its text (up to 10), so no line is ever cut in half.
    fitTextareaToLines(absTa, 2, 10);
    absTa.addEventListener('input', () => fitTextareaToLines(absTa, 2, 10));
    absTa.addEventListener('change', () => { w.abstractText = absTa.value; saveState(state); });
  }
  stage.querySelector<HTMLInputElement>('#aos-w-target')?.addEventListener('change', (e) => {
    w.targetWords = Math.max(250, Number((e.target as HTMLInputElement).value) || 8000);
    saveState(state);
    rerenderAll();
  });

  // KaTeX palette
  const ktexIn = stage.querySelector<HTMLInputElement>('#aos-w-ktex-in');
  const ktexPrev = stage.querySelector<HTMLElement>('#aos-w-ktex-prev');
  stage.querySelectorAll<HTMLButtonElement>('[data-ktex]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const tex = btn.dataset.ktex ?? '';
      w.katexDraft = tex;
      if (ktexIn) ktexIn.value = tex;
      if (ktexPrev) setHtml(ktexPrev, safeRenderKatex(tex, true));
      saveState(state);
    });
  });
  ktexIn?.addEventListener('input', () => {
    w.katexDraft = ktexIn.value;
    if (ktexPrev) setHtml(ktexPrev, safeRenderKatex(w.katexDraft, true));
    saveState(state);
  });
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-eq')?.addEventListener('click', () => {
    insertAtCursor(`\n\n$$${w.katexDraft}$$\n\n`);
    ctx.onToast('Inserted KaTeX display equation into manuscript');
  });

  // Citation cluster insert & Open PDF
  stage.querySelector<HTMLButtonElement>('#aos-w-ins-cite')?.addEventListener('click', () => {
    const checked = Array.from(stage.querySelectorAll<HTMLInputElement>('.aos-cite-chk:checked')).map((c) => `@${c.value}`);
    if (checked.length === 0) {
      ctx.onToast('Select at least one paper in the Citation Cluster Picker.');
      return;
    }
    insertAtCursor(` [${checked.join('; ')}]`);
    ctx.onToast(`Inserted citation cluster [${checked.join('; ')}]`);
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-open-doc]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.openDoc;
      if (id) ctx.onOpenDoc(id, 1);
    });
  });

  // Phrasebank
  stage.querySelector<HTMLSelectElement>('#aos-w-phrase-cat')?.addEventListener('change', (e) => {
    w.selectedPhraseCategory = Number((e.target as HTMLSelectElement).value) || 0;
    saveState(state);
    rerenderAll();
  });
  stage.querySelectorAll<HTMLButtonElement>('[data-phrase]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const p = btn.dataset.phrase ?? '';
      insertAtCursor(p);
      ctx.onToast('Inserted scholarly phrase at cursor');
    });
  });

  // Track changes actions
  const applyTcDecision = (tc: TrackedChangeItem, decision: 'accept' | 'reject') => {
    tc.status = decision === 'accept' ? 'accepted' : 'rejected';
    if (tc.kind === 'insert' && decision === 'reject') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'accept') {
      w.bodyMarkdown = w.bodyMarkdown.replace(tc.text, '');
    } else if (tc.kind === 'delete' && decision === 'reject' && !w.bodyMarkdown.includes(tc.text)) {
      w.bodyMarkdown += `\n${tc.text}`;
    }
    w.baselineSnapshot = w.bodyMarkdown;
  };

  stage.querySelectorAll<HTMLButtonElement>('[data-tc-act]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.tcId;
      const act = btn.dataset.tcAct as 'accept' | 'reject';
      const item = w.trackedChanges.find((c) => c.id === id);
      if (item) {
        applyTcDecision(item, act);
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-accept-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'accept');
    }
    saveState(state);
    ctx.onToast('Accepted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-reject-all')?.addEventListener('click', () => {
    for (const tc of w.trackedChanges) {
      if (tc.status === 'pending') applyTcDecision(tc, 'reject');
    }
    saveState(state);
    ctx.onToast('Rejected and reverted all pending tracked changes.');
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-ins')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor first.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'insert', text: txt, beforeContext: 'Manual selection',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  stage.querySelector<HTMLButtonElement>('#aos-tc-rec-del')?.addEventListener('click', () => {
    if (!bodyTa || bodyTa.selectionStart === bodyTa.selectionEnd) {
      ctx.onToast('Select text in the manuscript editor to mark for deletion.');
      return;
    }
    const txt = w.bodyMarkdown.slice(bodyTa.selectionStart, bodyTa.selectionEnd).trim();
    w.trackedChanges.unshift({
      id: uid('tc'), kind: 'delete', text: txt, beforeContext: 'Marked deletion',
      author: w.currentAuthor, createdAt: localYmdHm(), status: 'pending',
    });
    saveState(state);
    rerenderAll();
  });

  // Margin comments resolve & reply
  stage.querySelectorAll<HTMLButtonElement>('[data-mc-toggle]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const mc = w.marginComments.find((m) => m.id === btn.dataset.mcToggle);
      if (mc) {
        mc.resolved = !mc.resolved;
        saveState(state);
        rerenderAll();
      }
    });
  });

  stage.querySelectorAll<HTMLButtonElement>('[data-mc-reply-btn]').forEach((btn) => {
    btn.addEventListener('click', () => {
      const id = btn.dataset.mcReplyBtn ?? '';
      const inp = stage.querySelector<HTMLInputElement>(`[data-mc-reply-in="${id}"]`);
      const text = inp?.value.trim() ?? '';
      const mc = w.marginComments.find((m) => m.id === id);
      if (mc && text) {
        mc.replies.push({
          id: uid('mcr'),
          author: w.currentAuthor,
          text,
          createdAt: localYmdHm(),
        });
        saveState(state);
        rerenderAll();
      }
    });
  });
}
