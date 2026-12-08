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
    <div class="is-e259c91">
      <div class="is-0738194">
        The following documents appear to have duplicates in library <strong>${escapeHtml(libraryTitle)}</strong>.
        Qiqqa recommends marking them as <strong>Duplicate</strong> using the Reading Stage field rather than deleting them so you don't re-import them later — or click Delete to remove the copy from the library.
      </div>
      <div class="is-b853632">
        ${
          clusters.length === 0
            ? `<div class="is-f9723d4">No duplicates found (${docs.length} documents checked via exact DOI &amp; 64-bit SimHash LSH)...</div>`
            : clusters
                .map(
                  (c) => `
              <div class="is-961e49c">
                <div class="is-5151263">${escapeHtml(c.reason)} (Hamming distance: ${c.hamming_distance})</div>
                <div class="is-c81ce4b">Primary: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.primary_id)}"><strong>${escapeHtml(c.primary_title)}</strong></button></div>
                <div class="is-e84fc1d">
                  <span>Candidate Duplicate: <button class="q-hyperlink" data-dup-open="${escapeHtml(c.duplicate_id)}">${escapeHtml(c.duplicate_title)}</button></span>
                  <div class="is-31a824a">
                    <button class="aug-small-btn primary" data-dup-stage="${escapeHtml(c.duplicate_id)}">Mark Stage = Duplicate</button>
                    <button class="is-0db23d2 aug-small-btn" data-dup-del="${escapeHtml(c.duplicate_id)}">Delete (DEL)</button>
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
