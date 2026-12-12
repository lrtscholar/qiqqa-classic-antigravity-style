// The brief presents a researcher's observations and unanswered questions.
// Counts describe recorded work. They never assign a strength or quality score.
import type { DocRecord } from './bridge';
import type { DocExtraUserMeta } from './qiqqa_doc_extra';
import { portableCitation } from './bundle_archive';
import { itemOf, type CslItem } from './csl_item';
import { noteSourceUrl } from './reader_clip_events';
import { evidenceMap } from './research_map_core';
import { BRIEF_FIELDS, emptyBrief, groupEvidence, STANCES, type BriefField, type ProjectBrief, type ResearchProject } from './research_project';
import { analyzeDraft, writingCatalog, writingLocation } from './research_writing_core';
import { isSampleDoc } from './sample_library';
import { pdfPageWarning, pdfSourceAvailable } from './pdf_file_details';

export const BRIEF_PROMPTS: Record<ProjectBrief['mode'], Record<BriefField, [string, string]>> = {
  research: {
    context: ['Setting and stakes', 'Which people, organizations and period does the question concern?'],
    comparison: ['Competing explanations', 'What would each account predict? What could tell them apart?'],
    synthesis: ['Working interpretation', 'What pattern do the papers suggest? Where do they disagree?'],
    limits: ['Limits and uncertainty', 'Which methods, assumptions or missing cases could change your interpretation?'],
    nextStep: ['Next test', 'What would you measure or read next? What would change your mind?'],
  },
  decision: {
    context: ['Decision and stakeholders', 'Who will act on this, who is affected, and why does it matter now?'],
    comparison: ['Options and trade-offs', 'Compare the current approach with alternatives, costs and possible harms.'],
    synthesis: ['Recommendation and rationale', 'Which option would you try? What leads you to that choice?'],
    limits: ['Limits and uncertainty', 'Where could the evidence fail to transfer? Whose experience is missing?'],
    nextStep: ['Trial and evaluation', 'Who will test the decision? Which outcome and review date would trigger a change?'],
  },
};

export function reviewProject(project: ResearchProject, docs: DocRecord[]) {
  const catalog = writingCatalog(docs);
  const { rows, unassigned } = evidenceMap(project.evidence, project.paperIds);
  const sources = new Set(project.evidence.map((e) => e.docId));
  const selected = new Set(project.paperIds);
  const draft = analyzeDraft(project.draft, catalog, project.draftCaptured, project.draftBindings);
  const linked = new Set([...selected, ...sources, ...project.ideas.flatMap((i) => i.paperIds), ...draft.citedIds]);
  const missing = [...linked].filter((id) => !catalog.byId.has(id));
  const pending = project.evidence.filter((entry) => !entry.checked);
  const recordedTitles = new Map(project.evidence.map((e) => [e.docId, e.title]));
  const uncovered = [...selected].filter((id) => !sources.has(id) && catalog.byId.has(id));
  const coverage = [...selected].filter((id) => sources.has(id) && catalog.byId.has(id));
  const single = rows.filter((row) => row.byPaper.size === 1);
  const contested = rows.filter((row) => row.hasSupport && row.hasChallenge);
  const reviewed = new Map(project.reviews.map((r) => [r.evidenceId, r.rating]));
  const recalled = project.evidence.filter((e) => reviewed.get(e.id) === 'recalled').length;
  const attempted = project.evidence.filter((e) => reviewed.has(e.id)).length;
  return {
    project, byId: catalog.byId, draft, rows, unassigned, missing, pending, uncovered, single, contested, linked,
    recordedTitles, covered: coverage.length, available: coverage.length + uncovered.length,
    recalled, attempted, samples: [...linked].filter(isSampleDoc).length,
  };
}
export type ProjectReview = ReturnType<typeof reviewProject>;

export interface BriefExport {
  evidence: 'summary' | 'linked' | 'checked' | 'all' | 'none';
  references: 'included' | 'project' | 'none';
  links: boolean;
  ideas: boolean;
  draft: boolean;
  practice: boolean;
}
export const DEFAULT_BRIEF_EXPORT: BriefExport = {
  evidence: 'summary', references: 'included', links: false, ideas: false, draft: false, practice: false,
};

/** Treat user-entered and imported material as literal text. Link destinations
 * are made by Folio from source identities, never taken from note content. */
function literal(text: string): string {
  return text.replace(/[\u0000-\u0008\u000B\u000C\u000E-\u001F]/g, '')
    .split(/\r\n?|\n/g).map((line) => line.trim()
      .replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;')
      .replace(/([\\`*_{}\[\]()#!|~$^@])/g, '\\$1')
      .replace(/={2,}/g, (run) => '\\='.repeat(run.length))
      .replace(/^([+=-])/, '\\$1').replace(/^(\d+)\./, '$1\\.')).join('  \n');
}

const count = (n: number, singular: string, plural = singular + 's') => `${n} ${n === 1 ? singular : plural}`;
const oneLine = (s: string) => literal(s.replace(/\s+/g, ' ').trim());

/** The preview, clipboard, saved note and file use the exact same projection.
 * Scope the source index to the sections the user chose to include. */
export function projectMarkdown(view: ProjectReview, settings: BriefExport, libraryId: string) {
  const { project, byId } = view;
  const memo = project.brief ?? emptyBrief();
  const prompts = BRIEF_PROMPTS[memo.mode];
  const lines = [`# ${oneLine(project.title)}`, memo.mode === 'decision' ? 'Decision brief' : 'Research brief'];
  if (project.question) lines.push('## Research question', literal(project.question));
  const ids = new Map<string, string>();
  const identify = (id: string) => {
    if (!ids.has(id)) ids.set(id, `S${ids.size + 1}`);
    return ids.get(id)!;
  };
  function ref(id: string, page?: number, unit?: 'chapter' | 'page', pdfId?: string, pdfPageCount?: number) {
    const doc = byId.get(id);
    const name = settings.references === 'none'
      ? oneLine(doc?.title || view.recordedTitles.get(id) || 'Source') : identify(id);
    const locator = writingLocation(doc, page, unit);
    const source = { page, pdfId, pdfPageCount };
    const available = doc && pdfSourceAvailable(doc, source);
    const label = [name, locator, !doc ? 'unavailable' : available ? '' : pdfPageWarning(doc, source) ? 'printed locator' : 'original PDF unavailable',
      isSampleDoc(id) ? 'sample' : ''].filter(Boolean).join(' · ');
    return settings.links && available ? `[${label}](${noteSourceUrl(id, page, libraryId, pdfId)})` : label;
  }
  const linked = new Set(BRIEF_FIELDS.flatMap((field) => memo[field].trim() ? memo.links?.[field] ?? [] : []));
  const selected = settings.evidence === 'none' ? []
    : settings.evidence === 'linked' ? project.evidence.filter((e) => linked.has(e.id))
      : settings.evidence === 'checked' ? project.evidence.filter((e) => e.checked) : project.evidence;
  const visible = new Map(selected.map((e) => [e.id, e]));
  const existing = new Set(project.evidence.map((e) => e.id));
  for (const field of BRIEF_FIELDS) {
    if (!memo[field].trim()) continue;
    lines.push(`## ${prompts[field][0]}`, literal(memo[field]));
    if (settings.evidence === 'none') continue;
    const trail: string[] = [];
    for (const id of memo.links?.[field] ?? []) {
      const entry = visible.get(id);
      if (entry) {
        const page = ref(entry.docId, entry.page, entry.locator, entry.pdfId, entry.pdfPageCount);
        trail.push(`${STANCES[entry.stance]} · ${page}${entry.checked ? '' : ' · unchecked'}`);
      } else if (!existing.has(id)) trail.push('Linked entry no longer available');
    }
    if (trail.length) lines.push(`**Linked evidence** — ${trail.join(' / ')}`);
  }
  if (settings.evidence !== 'none') {
    const entries = count(selected.length, 'entry', 'entries');
    const checked = selected.filter((e) => e.checked).length;
    lines.push('## Evidence', settings.evidence === 'checked'
      ? `${entries} marked as checked. Other entries are omitted.`
      : `${entries} · ${checked} checked against the source. Roles and checks are my own assessments.`);
    for (const [claim, items] of groupEvidence(selected)) {
      lines.push(`### ${oneLine(claim) || 'No claim assigned'}`);
      if (settings.evidence === 'summary') {
        const group = new Map<string, string[]>();
        for (const e of items) {
          const label = STANCES[e.stance];
          const text = `${ref(e.docId, e.page, e.locator, e.pdfId, e.pdfPageCount)}${e.checked ? '' : ' · unchecked'}`;
          const list = group.get(label) ?? [];
          list.push(text);
          group.set(label, list);
        }
        lines.push([...group].map(([label, refs]) => `- **${label}** — ${refs.join(' / ')}`).join('\n'));
      } else {
        for (const e of items) {
          lines.push(`**${STANCES[e.stance]}** · ${ref(e.docId, e.page, e.locator, e.pdfId, e.pdfPageCount)} · ${oneLine(e.kind)} · ${e.checked ? 'checked' : 'unchecked'}`,
            literal(e.text));
          if (e.interpretation) lines.push(`**My interpretation** — ${literal(e.interpretation)}`);
        }
      }
    }
  }
  if (settings.ideas && project.ideas.length) {
    lines.push('## Ideas and tests');
    for (const idea of project.ideas) {
      lines.push(`**${{ open: 'Open', testing: 'Testing', parked: 'Parked' }[idea.stage]}** — ${literal(idea.text)}`);
      if (idea.nextStep) lines.push(`**Next test** — ${literal(idea.nextStep)}`);
      if (idea.paperIds.length) lines.push(idea.paperIds.map((id) => ref(id)).join(' / '));
    }
  }
  if (settings.practice) {
    lines.push('## Practice', `${view.attempted} of ${project.evidence.length} entries attempted. ${view.recalled} last rated recalled. Self-assessment only.`);
  }
  if (settings.draft && project.draft.trim()) {
    lines.push('## Working draft', literal(project.draft));
    const citations = [...view.draft.citedIds].map((id) => {
      const key = view.byId.get(id)?.citekey;
      return [key ? oneLine('@' + key) : '', ref(id)].filter(Boolean).join(' · ');
    });
    if (citations.length) lines.push(citations.join('  \n'));
    if (view.draft.issues.length) lines.push(`${count(view.draft.issues.length, 'citation')} to check in Writing.`);
  }
  if (settings.references === 'project') for (const id of project.paperIds) identify(id);
  const refs = [...ids].map(([id, code]) => ({ code, id, doc: byId.get(id) }));
  if (settings.references !== 'none' && refs.length) {
    lines.push('## Sources');
    for (const { id, doc, code } of refs) {
      const title = oneLine(doc?.title || view.recordedTitles.get(id) || 'Untitled source');
      const name = settings.links && doc ? `[${title}](${noteSourceUrl(id, undefined, libraryId)})` : title;
      const meta = doc ? [doc.authors_display, doc.year, doc.venue, doc.doi ? `DOI ${doc.doi}` : '']
        .filter(Boolean).map((part) => oneLine(String(part))) : ['Record unavailable'];
      lines.push([`**${code}**`, isSampleDoc(id) ? 'Sample' : '', name, ...meta].filter(Boolean).join(' · '));
    }
  }
  return { markdown: lines.join('\n\n') + '\n', refs, entries: selected.length };
}

/** Bibliography sidecar only. No private ids, tags, abstracts, files, catalog
 * paths, local links, sample rows, or arbitrary CSL extension objects. */
export function referenceItems(
  refs: ReturnType<typeof projectMarkdown>['refs'], includeUrls = false, getExtra?: (doc: DocRecord) => DocExtraUserMeta,
): CslItem[] {
  const items: CslItem[] = [];
  for (const { code, doc } of refs) {
    if (!doc || isSampleDoc(doc.id)) continue;
    const item = portableCitation(itemOf(doc, getExtra?.(doc)));
    if (!item) continue;
    delete item.abstract;
    delete item.keyword;
    delete item.note;
    delete item.archive_location;
    delete item['call-number'];
    if (!includeUrls) delete item.URL;
    items.push({ ...item, id: code });
  }
  return items;
}
