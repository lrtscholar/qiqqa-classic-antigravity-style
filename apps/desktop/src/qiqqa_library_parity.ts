// v2.0 library wiring: View popover and table header, drag papers onto tags/stages/collections,
// smart collection management, and the keyboard (J/K, Space Quick Look, Del, Ctrl+E batch edit,
// Ctrl+Shift+M merge, Ctrl+L look up by identifier).

import type { DocRecord } from './bridge';
import type { QiqqaLibraryCtx } from './qiqqa_library';
import type { LibraryFilterState } from './qiqqa_library_filters';
import { loadSmartCollections } from './library_pro';
import { openLibraryViewMenu, wireCatalogDragAndDrop, wireLibraryTableHeader } from './library_interactions';
import { applyBatchEdit, openBatchEditDialog, openDeleteDocsDialog, openKeyPatternDialog, openQuickLook } from './library_batch_ui';
import { openSmartCollectionsManager, smartCollectionTag } from './library_smart_ui';
import { openDuplicateMergeDialog } from './library_dupes_ui';

export function wireLibraryParityFeatures(opts: {
  container: HTMLElement;
  ctx: QiqqaLibraryCtx;
  f: LibraryFilterState;
  filteredDocs: DocRecord[];
  checkedDocs: () => DocRecord[];
  currentSel: () => DocRecord | null;
  selectRow: (id: string) => void;
  moveSelection: (delta: number) => void;
}) {
  const { container, ctx, f, filteredDocs } = opts;
  const targetDocs = () => {
    const checked = opts.checkedDocs();
    const sel = opts.currentSel();
    return checked.length > 0 ? checked : sel ? [sel] : [];
  };

  const viewBtn = container.querySelector<HTMLElement>('#lc-view-menu');
  viewBtn?.addEventListener('click', () => openLibraryViewMenu(viewBtn, ctx.onRerender));
  wireLibraryTableHeader(container, f, ctx.onRerender);
  container.querySelector('#lc-lookup-id')?.addEventListener('click', () => ctx.onLookupIdentifier(null));

  // Smart collections: manage, right-click a chip to edit it.
  const manage = (focusId?: string) =>
    openSmartCollectionsManager({ query: ctx.searchQuery, filters: f, focusId, onChanged: ctx.onRerender, onToast: ctx.onToast });
  container.querySelector('#lc-smart-manage')?.addEventListener('click', () => manage());
  container.querySelectorAll<HTMLElement>('[data-lc-smart]').forEach((chip) =>
    chip.addEventListener('contextmenu', (e) => {
      e.preventDefault();
      manage(chip.dataset.lcSmart);
    })
  );

  // Drag papers onto tags, stages and single-tag smart collections.
  const addTag = (docs: DocRecord[], tag: string) => {
    let n = 0;
    for (const d of docs) {
      if (d.tags.includes(tag)) continue;
      d.tags = [...d.tags, tag];
      ctx.onMutateDoc(d, [tag]);
      n += 1;
    }
    ctx.onToast(n ? `Tagged ${n} paper${n === 1 ? '' : 's'} "${tag}".` : `Already tagged "${tag}".`);
    ctx.onRerender();
  };
  wireCatalogDragAndDrop(container, {
    docsForDrag: (rowId) => {
      const checked = opts.checkedDocs();
      if (checked.some((d) => d.id === rowId)) return checked;
      const d = ctx.allDocs.find((x) => x.id === rowId);
      return d ? [d] : [];
    },
    findDocs: (ids) => ctx.allDocs.filter((d) => ids.includes(d.id)),
    onDropOnTag: addTag,
    onDropOnStage: (docs, stage) => {
      for (const d of docs) {
        d.reading_stage = stage;
        ctx.onMutateDoc(d);
      }
      ctx.onToast(`Set ${docs.length} paper${docs.length === 1 ? '' : 's'} to "${stage}".`);
      ctx.onRerender();
    },
    tagForSmartCollection: (id) => smartCollectionTag(loadSmartCollections().find((c) => c.id === id)),
  });

  // Studio dialogs outlive the pane that opened them. Never decide which
  // layout's selection to use based on the state *after* confirmation.
  const catalog = container.querySelector<HTMLElement>('#lc-catalog-zone');
  const stillSelected = (opened: LibraryFilterState['treeSelection'], docs: DocRecord[]) => {
    const current = opened ? docs.find((d) => d.id === opened.current) : docs[0];
    if (catalog?.isConnected && f.treeSelection === opened && current && ctx.resolveDocument(current.id) === current) {
      const now = targetDocs();
      if (now.length === docs.length && now.every((d, i) => d === docs[i])) return true;
    }
    ctx.onToast('The selected papers changed. Review them and try again.');
    return false;
  };

  const openBatchEdit = () => {
    const opened = f.treeSelection;
    const docs = targetDocs();
    if (!docs.length) return;
    openBatchEditDialog({
      docs,
      onApply: (spec) => {
        if (!stillSelected(opened, docs)) return;
        const changes = docs.map((doc) => ({ doc, ...applyBatchEdit(doc, spec) })).filter((c) => c.changed);
        for (const c of changes) {
          ctx.onMutateDoc(c.doc, c.added);
          if (c.removed.length) ctx.onRemoveTags(c.doc, c.removed);
        }
        ctx.onToast(changes.length ? `Updated ${changes.length} paper${changes.length === 1 ? '' : 's'}.` : 'Nothing to change.');
        ctx.onRerender();
      },
    });
  };
  const openDelete = () => {
    const opened = f.treeSelection;
    const docs = targetDocs();
    if (!docs.length) return;
    openDeleteDocsDialog({
      docs,
      onConfirm: () => {
        if (!stillSelected(opened, docs)) return;
        if (!opened) f.checkedDocIds = f.checkedDocIds.filter((id) => !docs.some((d) => d.id === id));
        ctx.onDeleteDocs(docs);
      },
    });
  };
  const openMerge = () => {
    const opened = f.treeSelection;
    const docs = opts.checkedDocs();
    if (docs.length < 2) {
      ctx.onToast('Check two or more copies of the same paper to merge them.');
      return;
    }
    void openDuplicateMergeDialog({
      docs,
      getExtra: ctx.getExtra,
      onMerge: (plan, others) => {
        if (!stillSelected(opened, docs)) return;
        if (!opened) f.checkedDocIds = [];
        ctx.onApplyMerge(plan, others);
      },
    });
  };
  container.querySelector('#lc-batch-edit-button')?.addEventListener('click', openBatchEdit);
  container.querySelector('#lc-merge-checked')?.addEventListener('click', openMerge);

  catalog?.addEventListener('keydown', (e) => {
    const tgt = e.target as HTMLElement | null;
    if (tgt && (tgt.tagName === 'INPUT' || tgt.tagName === 'TEXTAREA' || tgt.tagName === 'SELECT' || tgt.isContentEditable)) return;
    // Space and Delete on a focused button or link belong to that control, not the list.
    const onControl = !!tgt?.closest('button, a[href], [role="button"], [role="menuitem"]');
    const mod = e.ctrlKey || e.metaKey;
    if (!mod && !e.altKey && (e.key === 'j' || e.key === 'k')) {
      e.preventDefault();
      opts.moveSelection(e.key === 'j' ? 1 : -1);
    } else if (!mod && e.key === ' ' && !onControl) {
      const sel = opts.currentSel();
      if (!sel) return;
      e.preventDefault();
      openQuickLook({ docs: filteredDocs, startId: sel.id, onSelect: (id) => opts.selectRow(id), onOpen: (id) => ctx.onOpenDocTab(id) });
    } else if (!mod && !onControl && (e.key === 'Delete' || (e.key === 'Backspace' && /Mac/.test(navigator.platform)))) {
      e.preventDefault();
      openDelete();
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'e') {
      e.preventDefault();
      openBatchEdit();
    } else if (mod && e.shiftKey && e.key.toLowerCase() === 'm') {
      e.preventDefault();
      openMerge();
    } else if (mod && !e.shiftKey && e.key.toLowerCase() === 'l') {
      e.preventDefault();
      const doc = opts.currentSel();
      if (f.treeSelection && !doc) return ctx.onToast('Select one item for identifier lookup.');
      ctx.onLookupIdentifier(doc);
    }
  });
  return openDelete;
}

/** Citekey pattern dialog for the visible/checked papers (keys stay unique across the library). */
export function openCitekeyPatternNow(ctx: QiqqaLibraryCtx, docs: DocRecord[]) {
  const ids = new Set(docs.map((d) => d.id));
  openKeyPatternDialog({
    mode: 'citekey',
    docs,
    getExtra: ctx.getExtra,
    otherKeys: ctx.allDocs.filter((d) => !ids.has(d.id)).map((d) => d.citekey),
    onApply: (result, _pattern, pin) => {
      for (const { doc, value } of result) {
        doc.citekey = value;
        if (pin) ctx.getExtra(doc).citekeyPinned = true;
        ctx.onMutateDoc(doc);
      }
      ctx.onToast(`Gave ${result.length} paper${result.length === 1 ? '' : 's'} a new citekey${pin ? ' and pinned it' : ''}.`);
      ctx.onRerender();
    },
    onSetPinned: (list, pinned) => {
      for (const doc of list) {
        ctx.getExtra(doc).citekeyPinned = pinned || undefined;
        ctx.onMutateDoc(doc);
      }
      ctx.onToast(`${pinned ? 'Pinned' : 'Unpinned'} ${list.length} citekey${list.length === 1 ? '' : 's'}.`);
    },
  });
}

/** File-name pattern dialog, then export the PDFs/EPUBs under those names. */
export function openRenamedExportNow(ctx: QiqqaLibraryCtx, docs: DocRecord[]) {
  const withFiles = docs.filter((d) => d.doc_kind !== 'vanilla');
  if (!withFiles.length) {
    ctx.onToast('None of these papers has a PDF or EPUB to export.');
    return;
  }
  openKeyPatternDialog({
    mode: 'filename',
    docs: withFiles,
    getExtra: ctx.getExtra,
    otherKeys: [],
    onApply: (result) => ctx.onExportRenamedFiles(result.map((r) => ({ doc: r.doc, fileName: r.value }))),
  });
}
