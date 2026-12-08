// Classic Qiqqa MassDuplicateCheckingControl and cross-library search.

import type { DocRecord, DuplicateClusterDto } from './bridge';
import { escapeHtml } from './qiqqa_widgets';

// ============================================================================
// 4. MASS DUPLICATE CHECKER & CROSS-LIBRARY SEARCH
// ============================================================================

export function renderMassDuplicateCheckingView(
  container: HTMLElement,
  libraryTitle: string,
  clusters: DuplicateClusterDto[],
  docs: DocRecord[],
  onMarkStageDuplicate: (docId: string) => void,
  onDeleteDuplicate: (docId: string) => void,
  onOpenDoc: (docId: string) => void
) {
  container.innerHTML = `
    <div style="display:flex;flex-direction:column;width:100%;height:100%;min-height:0;overflow:hidden;">
      <div style="padding:10px 14px;background:var(--q-light);border-bottom:1px solid var(--q-veryverydark);line-height:1.5;">
        The following documents appear to have duplicates in library <strong>${escapeHtml(libraryTitle)}</strong>.
        Qiqqa recommends marking them as <strong>Duplicate</strong> using the Reading Stage field rather than deleting them so you don't re-import them later — or click Delete to remove the copy from the library.
      </div>
      <div style="flex:1;overflow-y:auto;padding:12px;background:var(--q-surface);">
        ${
          clusters.length === 0
            ? `<div style="padding:40px;text-align:center;color:var(--q-muted);font-size:13px;">No duplicates found (${docs.length} documents checked via exact DOI &amp; 64-bit SimHash LSH)...</div>`
            : clusters
                .map(
                  (c) => `
              <div style="padding:10px 12px;margin-bottom:8px;border:1px solid var(--q-veryverydark);background:var(--q-verylight);">
                <div style="font-weight:700;color:var(--q-link);margin-bottom:4px;">${escapeHtml(c.reason)} (Hamming distance: ${c.hamming_distance})</div>
                <div style="margin-bottom:4px;">Primary: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.primary_id)}"><strong>${escapeHtml(c.primary_title)}</strong></button></div>
                <div style="display:flex;justify-content:space-between;align-items:center;gap:8px;">
                  <span>Candidate Duplicate: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.duplicate_id)}">${escapeHtml(c.duplicate_title)}</button></span>
                  <div style="display:flex;gap:5px;">
                    <button class="aug-small-btn primary" data-dup-stage="${escapeHtml(c.duplicate_id)}">Mark Stage = Duplicate</button>
                    <button class="aug-small-btn" data-dup-del="${escapeHtml(c.duplicate_id)}" style="color:var(--accent-danger, #b91c1c);">Delete (DEL)</button>
                  </div>
                </div>
              </div>`
                )
                .join('')
        }
      </div>
    </div>
  `;

  container.querySelectorAll<HTMLButtonElement>('[data-dup-open]').forEach((b) =>
    b.addEventListener('click', () => onOpenDoc(b.dataset.dupOpen!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-dup-stage]').forEach((b) =>
    b.addEventListener('click', () => onMarkStageDuplicate(b.dataset.dupStage!))
  );
  container.querySelectorAll<HTMLButtonElement>('[data-dup-del]').forEach((b) =>
    b.addEventListener('click', () => onDeleteDuplicate(b.dataset.dupDel!))
  );
}
