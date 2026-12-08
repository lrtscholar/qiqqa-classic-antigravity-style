// Related-work assembler and the seven-slot paper brief.

import type { DocRecord } from './bridge';
import { formatInTextAuthors, parseAuthors } from './citation_format';
import {
  buildCorpusPassages,
  computePaperMatryoshkaEmbedding,
  detectMatchingConceptSynsets,
  dotCosine,
  formatEmbeddingGemmaTaskPrefix,
  safeCitekey,
  tokenizeContentWords,
} from './cpu_lab_search';
import type { BriefSlotId } from './cpu_lab_state';
import type { DocPassageInput, MatryoshkaDim } from './cpu_lab_types';
import type { RelatedWorkThemeCluster } from './cpu_lab_reviewer2';

export function formatDocCitation(doc: DocRecord, style: 'apa' | 'author_year' | 'latex', narrative = false): string {
  const ck = safeCitekey(doc);
  const rawAuth = (doc.authors_display || '').trim();
  const hasEtAl = /\bet\s+al\b/i.test(rawAuth);
  const people = parseAuthors(rawAuth.replace(/,?\s*\bet\s+al\.?.*$/i, ''));
  // One author "Kim", two "Kim & Lee", three or more (or a list that says et al.) "Kim et al."
  const authLabel =
    people.length === 0 ? 'Author' : hasEtAl && people.length < 3 ? `${people[0].family} et al.` : formatInTextAuthors(people);
  const yr = doc.year ?? 'n.d.';

  if (style === 'latex') {
    return narrative ? `${authLabel}~\\cite{${ck}}` : `\\cite{${ck}}`;
  }
  if (style === 'apa') {
    return narrative ? `${authLabel} (${yr})` : `(${authLabel}, ${yr})`;
  }
  return narrative ? `${authLabel} [@${ck}]` : `[@${ck}]`;
}

function summarizePaperCoreFocus(doc: DocRecord, item?: DocPassageInput): string {
  const abs = (doc.abstract_text || '').replace(/\s+/g, ' ').trim();
  const sents = abs.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 24);
  if (sents.length > 0) {
    const methodOrFinding =
      sents.find((s) => /\b(?:propose|introduce|develop|demonstrate|show|find|estimate|model|achieve)\b/i.test(s)) ?? sents[0];
    return methodOrFinding
      .replace(/^(?:In\s+this\s+(?:paper|study|work|article),?\s*)?(?:we|this\s+paper|the\s+authors?)\s+(?:propose|introduce|present|develop|investigate|examine|study|show\s+that)\s+/i, '')
      .replace(/[.!?]+$/, '')
      .trim();
  }
  const hl = item?.highlights?.[0]?.text;
  if (hl) return hl.replace(/[.!?]+$/, '').trim();
  return doc.title.replace(/[.!?]+$/, '').trim();
}

export function assembleThematicRelatedWork(
  items: DocPassageInput[],
  selectedDocIds: string[],
  citeStyle: 'apa' | 'author_year' | 'latex',
  clusterChoice: 'auto' | 2 | 3 | 4,
  dim: MatryoshkaDim
): { clusters: RelatedWorkThemeCluster[]; fullDraft: string; bibKeys: string[] } {
  const chosenItems = items.filter((it) => selectedDocIds.includes(it.doc.id)).slice(0, 15);
  if (chosenItems.length === 0) {
    return { clusters: [], fullDraft: '', bibKeys: [] };
  }

  const n = chosenItems.length;
  const targetK =
    n <= 2
      ? 1
      : clusterChoice === 'auto'
      ? Math.min(4, Math.max(2, Math.round(Math.sqrt(n))))
      : Math.min(clusterChoice, n);

  const docVecs = chosenItems.map((it) => {
    const txt = `title: ${it.doc.title} | text: ${it.doc.abstract_text || ''} ${(it.doc.tags ?? []).join(' ')}`;
    return computePaperMatryoshkaEmbedding(txt, dim, formatEmbeddingGemmaTaskPrefix('clustering'));
  });

  // Agglomerative average-linkage cosine clustering
  let groups: number[][] = chosenItems.map((_, idx) => [idx]);
  while (groups.length > targetK) {
    let bestA = 0;
    let bestB = 1;
    let bestSim = -Infinity;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        let sumSim = 0;
        let pairs = 0;
        for (const a of groups[i]) {
          for (const b of groups[j]) {
            sumSim += dotCosine(docVecs[a], docVecs[b]);
            pairs++;
          }
        }
        const avgSim = pairs > 0 ? sumSim / pairs : 0;
        if (avgSim > bestSim) {
          bestSim = avgSim;
          bestA = i;
          bestB = j;
        }
      }
    }
    const merged = [...groups[bestA], ...groups[bestB]];
    groups = groups.filter((_, idx) => idx !== bestA && idx !== bestB);
    groups.push(merged);
  }

  const clusters: RelatedWorkThemeCluster[] = groups.map((memberIndices, cIdx) => {
    const sortedMembers = [...memberIndices].sort(
      (a, b) => (chosenItems[a].doc.year ?? 9999) - (chosenItems[b].doc.year ?? 9999)
    );
    const clusterDocs = sortedMembers.map((i) => chosenItems[i].doc);
    const combinedText = clusterDocs.map((d) => `${d.title} ${(d.tags ?? []).join(' ')} ${d.abstract_text || ''}`).join(' ');
    const synsets = detectMatchingConceptSynsets(combinedText);

    let themeLabel = synsets[0]?.label ?? '';
    if (!themeLabel) {
      const { rawTokens } = tokenizeContentWords(clusterDocs.map((d) => d.title).join(' '));
      const freq = new Map<string, number>();
      for (const tok of rawTokens) {
        if (tok.length >= 4) freq.set(tok, (freq.get(tok) ?? 0) + 1);
      }
      const topWords = Array.from(freq.entries())
        .sort((a, b) => b[1] - a[1])
        .slice(0, 3)
        .map(([w]) => w.charAt(0).toUpperCase() + w.slice(1));
      themeLabel = topWords.join(' & ') || `Research Stream ${cIdx + 1}`;
    }

    const groupParenthetical =
      citeStyle === 'latex'
        ? `\\cite{${clusterDocs.map((d) => safeCitekey(d)).join(',')}}`
        : citeStyle === 'apa'
        ? `(${clusterDocs.map((d) => formatDocCitation(d, 'apa', false).replace(/^\(|\)$/g, '')).join('; ')})`
        : `[${clusterDocs.map((d) => `@${safeCitekey(d)}`).join('; ')}]`;

    const lines: string[] = [];
    lines.push(
      `A foundational strand of scholarship examines ${themeLabel.toLowerCase()} ${groupParenthetical}.`
    );

    for (let i = 0; i < sortedMembers.length; i++) {
      const itemObj = chosenItems[sortedMembers[i]];
      const doc = itemObj.doc;
      const focus = summarizePaperCoreFocus(doc, itemObj);
      const narCite = formatDocCitation(doc, citeStyle, true);
      if (i === 0) {
        lines.push(`Specifically, ${narCite} investigates ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      } else if (i === sortedMembers.length - 1 && sortedMembers.length >= 3) {
        lines.push(`Building on these foundations, ${narCite} further demonstrates ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      } else {
        lines.push(`Complementing this perspective, ${narCite} examines ${focus.charAt(0).toLowerCase()}${focus.slice(1)}.`);
      }
    }

    return {
      clusterIndex: cIdx + 1,
      themeLabel,
      docs: clusterDocs,
      paragraph: lines.join(' '),
    };
  });

  const themeSummary = clusters.map((c) => c.themeLabel.toLowerCase()).join(', ');
  const synthesisClosing =
    `Taken together, prior studies across ${themeSummary} establish essential methodological building blocks; however, unified frameworks that jointly reconcile these dimensions under strict reproducibility and resource constraints remain comparatively underexplored.`;

  const fullDraft = [
    ...clusters.map((c) => `### ${c.themeLabel}\n\n${c.paragraph}`),
    `### Synthesis & Research Gap Positioning\n\n${synthesisClosing}`,
  ].join('\n\n');

  return {
    clusters,
    fullDraft,
    bibKeys: chosenItems.map((it) => safeCitekey(it.doc)),
  };
}

export interface PaperBriefSlotEntry {
  id: BriefSlotId;
  label: string;
  matrixColId: string;
  value: string;
  sourcePage: number;
}

export function extractSevenSlotPaperBrief(
  item: DocPassageInput,
  overrides?: Partial<Record<BriefSlotId, string>>
): PaperBriefSlotEntry[] {
  const doc = item.doc;
  const ck = safeCitekey(doc);
  const passages = buildCorpusPassages([item]);

  interface TaggedSentence {
    text: string;
    page: number;
  }
  const allSents: TaggedSentence[] = [];
  for (const p of passages) {
    const split = p.text.split(/(?<=[.!?])\s+/).map((s) => s.trim()).filter((s) => s.length >= 18);
    for (const s of split) {
      allSents.push({ text: s, page: p.page });
    }
  }

  const used = new Set<string>();
  const pickSent = (re: RegExp, fallbackIdx: number, fallbackStr: string): { text: string; page: number } => {
    const found = allSents.find((s) => re.test(s.text) && !used.has(s.text));
    if (found) {
      used.add(found.text);
      return found;
    }
    if (fallbackIdx >= 0 && fallbackIdx < allSents.length && !used.has(allSents[fallbackIdx].text)) {
      const fb = allSents[fallbackIdx];
      used.add(fb.text);
      return fb;
    }
    return { text: fallbackStr, page: 1 };
  };

  const rq = pickSent(
    /\b(?:investigate|examine|address|ask|problem|question|whether|how\s+to|aims?\s+to|objective|challenge|motivat)\b/i,
    0,
    `Addresses core challenges in ${doc.title}.`
  );
  const theory = pickSent(
    /\b(?:theory|mechanism|framework|architecture|model|principle|hypothesis|formulat|concept|representation|identif)\b/i,
    1,
    `Conceptualizes ${doc.title} via domain mechanisms (${(doc.tags ?? []).slice(0, 3).join(', ') || 'formal modeling'}).`
  );
  const method = pickSent(
    /\b(?:method|dataset|sample|experiment|corpus|benchmark|algorithm|estimator|regress|evaluat|implement|n\s*=)\b/i,
    2,
    `Empirical / algorithmic evaluation reported in ${doc.venue || 'manuscript'} (${doc.page_or_spine_cnt || 1} pp.).`
  );
  const finding = pickSent(
    /\b(?:show|demonstrate|find|achieve|outperform|improv|reduct|significant|result|accuracy|recall|\d+(?:\.\d+)?%)\b/i,
    3,
    `Demonstrates primary empirical contributions of ${doc.title}.`
  );
  const limits = pickSent(
    /\b(?:limit|caveat|assum|future|restrict|boundary|however|although|trade-off|overhead|scope)\b/i,
    allSents.length - 1,
    `Scoped to the empirical setting and assumptions evaluated in @${ck}.`
  );

  const tldrDefault = `${doc.authors_display || 'Authors'} (${doc.year ?? 'n.d.'}) ${summarizePaperCoreFocus(doc, item).replace(/^[A-Z]/, (c) => c.toLowerCase())}.`;
  const takeawayDefault = `${formatDocCitation(doc, 'author_year', true)} demonstrates that ${finding.text.replace(/[.!?]+$/, '').charAt(0).toLowerCase()}${finding.text.replace(/[.!?]+$/, '').slice(1)} (p.${finding.page}).`;

  const rawSlots: Omit<PaperBriefSlotEntry, 'value'>[] = [
    { id: 'tldr', label: 'TL;DR', matrixColId: 'objective', sourcePage: 1 },
    { id: 'research_question', label: 'Research Question', matrixColId: 'objective', sourcePage: rq.page },
    { id: 'theory_mechanism', label: 'Theory/Mechanism', matrixColId: 'methodology', sourcePage: theory.page },
    { id: 'method_data', label: 'Method/Data', matrixColId: 'dataset', sourcePage: method.page },
    { id: 'key_finding', label: 'Key Finding', matrixColId: 'metric', sourcePage: finding.page },
    { id: 'limitations', label: 'Limitations', matrixColId: 'limitations', sourcePage: limits.page },
    { id: 'citeable_takeaway', label: 'Citeable Takeaway', matrixColId: 'artifacts', sourcePage: finding.page },
  ];

  const defaultsMap: Record<BriefSlotId, string> = {
    tldr: tldrDefault,
    research_question: rq.text,
    theory_mechanism: theory.text,
    method_data: method.text,
    key_finding: finding.text,
    limitations: limits.text,
    citeable_takeaway: takeawayDefault,
  };

  return rawSlots.map((slot) => ({
    ...slot,
    value: overrides?.[slot.id] !== undefined ? (overrides[slot.id] as string) : defaultsMap[slot.id],
  }));
}
