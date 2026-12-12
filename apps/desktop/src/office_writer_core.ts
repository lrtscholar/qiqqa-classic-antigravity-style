import { buildCitationKeyLookup, citeIdOf, findCitationKey, type CitationKeyMatch } from './citation_keys';
// Academic Writer data and logic: templates, phrasebank, citations, diagnostics and exports.
import katex from 'katex';
import { getBibDetails } from './bib_details';
import type { DocRecord } from './bridge';
import {
  formatInTextAuthors,
  formatReferenceAuthors,
  inferBibType,
  parseAuthors,
  toSentenceCase,
} from './citation_format';
import type { PersonName } from './citation_format';
import type { CitationStyleId, TrackedChangeItem, WriterState, WriterTemplateId } from './office_types';
import { escapeHtml, escapeXml } from './office_util';
import { html as safeHtml, rawHtml, type SafeHtml } from './html_util';
import { changeRange } from './writing_changes';
import { countWords as countWordsShared, proseWithMathLabels } from './submission_desk_core';
import { doiUrl } from './doi_url';
import { WRITER_KEY, writingCitationGroups, writingCitations, writingInlineParts, writingLines } from './writing_citations';

// ============================================================================
// Academic Writer Pro: Templates, Phrasebank, Citations, Diagnostics & Exports
// ============================================================================

export interface WriterTemplateMeta {
  id: WriterTemplateId;
  label: string;
  defaultTargetWords: number;
  defaultCiteStyle: CitationStyleId;
  latexClass: string;
  summary: string;
  starterSections: (c1: string, c2: string) => string;
}

export const WRITER_TEMPLATES: readonly WriterTemplateMeta[] = [
  {
    id: 'abdc_amj',
    label: 'Academy of Management style (AMJ / AMR)',
    defaultTargetWords: 10000,
    defaultCiteStyle: 'amj',
    latexClass: '\\documentclass[12pt,letterpaper]{article}\n\\usepackage{setspace}\\doublespacing',
    summary: 'Double-spaced serif, strong theoretical tension, explicit H1–H3 hypotheses & managerial implications.',
    starterSections: (_c1, _c2) =>
      `# 1. Introduction\n\nWhy do firms with similar strategic resources diverge in innovation yield [@citekey]? Addressing this tension...\n\n# 2. Theory and Hypotheses\n\n**Hypothesis 1:** *Codified synthesis intensity positively moderates R&D productivity.*\n\n# 3. Methods & Empirical Sample\n\nFollowing longitudinal panel conventions [@citekey], we analyze...\n\n# 4. Results\n\n$$Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}$$\n\n# 5. Discussion & Managerial Implications\n\nOur findings advance organizational learning theory in three ways.`,
  },
  {
    id: 'apa7',
    label: 'APA 7th Edition Psychology',
    defaultTargetWords: 7500,
    defaultCiteStyle: 'apa7',
    latexClass: '\\documentclass[man,floatsintext]{apa7}',
    summary: 'APA 7th IMRaD structure (Participants, Design, Materials, Procedure, Transparency & Openness).',
    starterSections: (_c1, _c2) =>
      `# Introduction\n\nCognitive load during complex evidence evaluation shapes judgment accuracy [@citekey].\n\n# Method\n\n## Participants and Power Justification\nA-priori power analysis ($d = 0.50, \\alpha = .05, 1-\\beta = .80$) indicated $N = 128$ [@citekey].\n\n## Measures and Procedure\nParticipants completed two counterbalanced synthesis tasks.\n\n# Results\n\nStructured tables reduced judgment error, $t(126) = 3.42, p < .001, d = 0.61$.\n\n# Discussion\n\n Constraints on generality and boundary conditions are discussed.`,
  },
  {
    id: 'aer',
    label: 'American Economic Review (AER)',
    defaultTargetWords: 11000,
    defaultCiteStyle: 'chicago',
    latexClass: '\\documentclass[AER]{AEA}',
    summary: 'Identification-first economics structure: Institutional Background, Econometric Model, Main Estimates, Mechanisms.',
    starterSections: (_c1, _c2) =>
      `# I. Introduction\n\nEstimating causal returns to organizational practices requires exogenous variation [@citekey].\n\n# II. Institutional Setting and Data\n\nWe merge administrative patent records with staggered R&D tax-documentation mandates.\n\n# III. Empirical Framework\n\n$$Y_{it} = \\alpha_i + \\lambda_t + \\sum_{k \\neq -1} \\delta_k \\mathbb{1}[t - E_i = k] + \\varepsilon_{it}$$\n\n# IV. Main Estimates and Event-Study Pre-Trends\n\nPre-treatment coefficients are jointly indistinguishable from zero ($F = 0.48, p = .79$).\n\n# V. Conclusion`,
  },
  {
    id: 'ieee',
    label: 'IEEE Two-Column Conference / Transactions',
    defaultTargetWords: 6000,
    defaultCiteStyle: 'ieee',
    latexClass: '\\documentclass[conference]{IEEEtran}',
    summary: 'Live two-column conference layout, Roman section headings, bracketed [1] numbered citations.',
    starterSections: (_c1, _c2) =>
      `# I. Introduction\n\nHigh-throughput literature synthesis pipelines require calibrated retrieval and verification [@citekey].\n\n# II. System Architecture & Formulation\n\nLet precision weight $w_i = (\\sigma_i^2 + \\hat{\\tau}^2)^{-1}$ [@citekey]:\n\n$$\\hat{\\theta} = \\frac{\\sum_{i=1}^{k} w_i y_i}{\\sum_{i=1}^{k} w_i}$$\n\n# III. Experimental Evaluation\n\nAcross 12 benchmark corpora, recall@50 improves by 18.4%.\n\n# IV. Conclusion`,
  },
  {
    id: 'nature',
    label: 'Nature / Science Brief',
    defaultTargetWords: 3000,
    defaultCiteStyle: 'nature',
    latexClass: '\\documentclass[10pt]{article} % Nature Brief',
    summary: 'High-impact concise report: bold summary lead, streamlined main findings, superscript references, Methods last.',
    starterSections: (_c1, _c2) =>
      `# Main Report\n\n**Scientific output expands exponentially, yet quantitative synthesis remains largely manual [@citekey]. Here we show across 420 laboratories that precision-weighted synthesis protocols elevate citation-weighted discovery yield by 34%.**\n\nAcross eight replication cohorts, pooled transfer effects remain robust [@citekey].\n\n$$g = J(df) \\cdot \\frac{\\bar{X}_1 - \\bar{X}_2}{s_p}$$\n\n# Methods\n\nLongitudinal fixed-effects and DerSimonian–Laird estimators were pre-registered prior to data lock.`,
  },
  {
    id: 'misq',
    label: 'MIS Quarterly (Senior Scholars’ Basket IS)',
    defaultTargetWords: 9500,
    defaultCiteStyle: 'apa7',
    latexClass: '\\documentclass[12pt]{article} % MISQ Submission',
    summary: 'Sociotechnical IT artifact theorizing, research model, empirical validation & IS design principles.',
    starterSections: (_c1, _c2) =>
      `# 1. Introduction\n\nHow do epistemic IT artifacts reshape collective sensemaking in R&D organizations [@citekey]?\n\n# 2. Sociotechnical Theoretical Model\n\nWe conceptualize verification-aware synthesis systems as boundary objects [@citekey].\n\n# 3. Mixed-Methods Research Design\n\nStudy 1 analyzes panel telemetry; Study 2 conducts axial coding across five field sites.\n\n# 4. Implications for IS Theory and Design`,
  },
  {
    id: 'phd_chapter',
    label: 'PhD Dissertation Monograph Chapter',
    defaultTargetWords: 14000,
    defaultCiteStyle: 'harvard',
    latexClass: '\\documentclass[12pt,oneside]{book}',
    summary: 'Comprehensive doctoral chapter with Chapter Overview, Exhaustive Literature Matrix, Analytical Model & Chapter Bridge.',
    starterSections: (_c1, _c2) =>
      `# Chapter 2: Quantitative Synthesis and Organizational Absorptive Capacity\n\n> *"Cumulative science depends not merely on generating observations, but on disciplined synthesis."*\n\n## 2.1 Chapter Overview\nThis chapter develops the formal bridge between meta-analytic estimation [@citekey] and R&D resource allocation [@citekey].\n\n## 2.2 Critical Synthesis of Prior Streams\nWe synthesize 42 empirical studies spanning 1995–2026.\n\n## 2.3 Formal Analytical Model\n$$Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\varepsilon_{it}$$\n\n## 2.4 Summary and Bridge to Chapter 3`,
  },
];

export const ACADEMIC_PHRASEBANK: readonly { category: string; phrases: readonly string[] }[] = [
  {
    category: '1. Establishing Research Territory',
    phrases: [
      'A central question in contemporary strategic and empirical scholarship concerns why organizations vary systematically in ',
      'Over the past two decades, a burgeoning stream of research has examined the institutional determinants of ',
      'Recent advances in quasi-experimental econometrics have renewed scholarly interest in the micro-foundations of ',
      'Understanding how decision-makers aggregate noisy signals lies at the heart of ',
      'Across science-based industries, resource allocation under epistemic uncertainty represents a foundational challenge.',
    ],
  },
  {
    category: '2. Identifying a Gap',
    phrases: [
      'Despite substantial progress, extant literature remains largely silent on the mechanisms through which ',
      'However, prior empirical investigations have predominantly relied on cross-sectional proxies, leaving unresolved whether ',
      'Surprisingly little empirical attention has been devoted to disentangling selection effects from causal treatment gains in ',
      'Whereas theoretical accounts emphasize variance-weighted updating, empirical studies rarely observe internal synthesis routines directly.',
      'Consequently, an important tension persists between macro-level productivity trends and micro-level laboratory practices.',
    ],
  },
  {
    category: '3. Stating Contribution',
    phrases: [
      'This study makes three primary contributions to the intersection of innovation strategy and quantitative methodology.',
      'First, we advance theory by isolating the cognitive and procedural mechanisms linking codified synthesis to ',
      'Empirically, we assemble a novel longitudinal dataset that overcomes endogeneity limitations in prior work by ',
      'Our findings Bound and qualify prevailing assumptions by demonstrating when synthesis routines yield diminishing vs. super-additive returns.',
      'Methodologically, we introduce a reproducible verification protocol combining random-effects pooling with exact test-statistic auditing.',
    ],
  },
  {
    category: '4. Theorizing & Hypotheses',
    phrases: [
      'Building on this logic, we theorize that precision-weighted evidence synthesis attenuates confirmation bias during project selection.',
      'When environmental turbulence rises, the option value of pruning false-positive research leads increases correspondingly.',
      'Taken together, these arguments suggest a positive baseline relationship that is amplified in multi-site teams:',
      'Formally, holding total R&D expenditure and time-invariant firm heterogeneity constant, we hypothesize:',
      'Conversely, under routine incremental tasks, formalized synthesis overhead may yield negligible marginal benefit.',
    ],
  },
  {
    category: '5. Describing Empirical Strategy',
    phrases: [
      'To identify causal effects net of time-invariant unit heterogeneity and common macroeconomic shocks, we estimate a two-way fixed-effects specification:',
      'Standard errors are clustered at the firm level to accommodate arbitrary serial correlation within panels.',
      'We verify the plausibility of the parallel-trends assumption by estimating dynamic event-study leads and lags around adoption.',
      'To guard against omitted-variable bias from time-varying slack, we instrument adoption using staggered regulatory mandates.',
      'For meta-analytic pooling across heterogeneous cohorts, we employ the DerSimonian–Laird random-effects estimator alongside 95% prediction intervals.',
    ],
  },
  {
    category: '6. Discussing Findings',
    phrases: [
      'Consistent with Hypothesis 1, the estimated coefficient on synthesis intensity is positive, economically meaningful, and statistically precise.',
      'In practical terms, a one-standard-deviation increase in synthesis rigor corresponds to a 34% rise in forward-citation-weighted output.',
      'Notably, placebo regressions on routine administrative filings yield near-zero estimates, bolstering confidence against halo confounds.',
      'Viewed alongside prior findings, our estimates reconcile why raw R&D spending alone exhibits heterogeneous elasticity.',
      'Leave-one-out sensitivity checks confirm that no single cohort or industry drives the pooled inference.',
    ],
  },
  {
    category: '7. Acknowledging Limitations',
    phrases: [
      'Several boundary conditions warrant careful interpretation and point toward promising avenues for future inquiry.',
      'First, because our panel focuses on research-intensive enterprises, caution is warranted when extrapolating to service-oriented SMEs.',
      'Second, although our instrumental-variable estimates mitigate reverse causality, unobservable managerial foresight cannot be ruled out entirely.',
      'Future field experiments could fruitfully randomize synthesis templates at the project-intake stage to isolate behavioral micro-mechanisms.',
      'Finally, extending our protocol to multimodal clinical and qualitative corpora remains an exciting frontier.',
    ],
  },
  {
    category: '8. Responding Diplomatically to Reviewers',
    phrases: [
      'We sincerely thank the Reviewer for this constructive observation, which prompted us to sharpen both our theoretical framing and empirical checks.',
      'We agree that alternative explanations warrant rigorous testing. Accordingly, in Section 3.4 (Table 5), we estimated ',
      'Thank you for highlighting this ambiguity. We have rewritten Paragraphs 2–3 on p. 8 to define the construct boundaries explicitly.',
      'While archival constraints preclude observing individual lab hours directly, we constructed two complementary proxies that corroborate our main result.',
      'Following your helpful suggestion, we now report exact heterogeneity diagnostics (Q, I², τ², and 95% prediction intervals) across all specifications.',
    ],
  },
];

export const KATEX_PALETTE_GROUPS: readonly { group: string; items: readonly { label: string; tex: string }[] }[] = [
  {
    group: 'Greek & Inference',
    items: [
      { label: 'α β γ θ', tex: '\\alpha, \\beta, \\gamma, \\theta' },
      { label: 'ε_it', tex: '\\varepsilon_{it}' },
      { label: 'σ² / τ²', tex: '\\sigma^2 + \\hat{\\tau}^2_{\\text{DL}}' },
      { label: 'β̂ ± 1.96 SE', tex: '\\hat{\\beta} \\pm 1.96 \\cdot \\text{SE}(\\hat{\\beta})' },
      { label: 'Φ(z)', tex: '\\Phi\\left(\\frac{x - \\mu}{\\sigma}\\right)' },
    ],
  },
  {
    group: 'Sums, Integrals & Matrix',
    items: [
      { label: '∑ w_i y_i', tex: '\\frac{\\sum_{i=1}^{k} w_i^* y_i}{\\sum_{i=1}^{k} w_i^*}' },
      { label: '∫ Density', tex: '\\int_{0}^{\\infty} f(x; \\theta)\\,dx = 1' },
      { label: 'E[Y | X]', tex: '\\mathbb{E}[Y_{it} \\mid D_{it}, \\mathbf{X}_{it}]' },
      { label: '2×2 Matrix', tex: '\\boldsymbol{\\Sigma} = \\begin{bmatrix} \\sigma_1^2 & \\rho\\sigma_1\\sigma_2 \\\\ \\rho\\sigma_1\\sigma_2 & \\sigma_2^2 \\end{bmatrix}' },
    ],
  },
  {
    group: 'Econometric Specifications',
    items: [
      { label: 'TWFE DiD', tex: 'Y_{it} = \\alpha_i + \\lambda_t + \\beta D_{it} + \\mathbf{X}^\\prime_{it}\\boldsymbol{\\gamma} + \\varepsilon_{it}' },
      { label: 'Event-Study', tex: 'Y_{it} = \\alpha_i + \\lambda_t + \\sum_{k \\neq -1} \\delta_k \\mathbb{1}[t - E_i = k] + \\varepsilon_{it}' },
      { label: '2SLS IV', tex: 'D_i = \\pi_0 + \\pi_1 Z_i + v_i, \\quad Y_i = \\beta_0 + \\beta_{\\text{2SLS}}\\widehat{D}_i + u_i' },
      { label: 'Hedges’ g', tex: 'g = \\left(1 - \\frac{3}{4(n_1 + n_2 - 2) - 1}\\right)\\frac{\\bar{X}_1 - \\bar{X}_2}{s_p}' },
      { label: 'Logit Odds', tex: '\\ln\\left(\\frac{P_i}{1 - P_i}\\right) = \\beta_0 + \\sum_{j=1}^{p} \\beta_j X_{ij}' },
    ],
  },
];

export interface ResolvedBibEntry {
  citekey: string;
  docId: string | null;
  /** Parsed names when known; formatters use these. `authors` is the fallback text. */
  people?: PersonName[];
  /** True when the citekey is not in the library and nothing is known about it. */
  missing?: boolean;
  authors: string;
  shortAuthor: string;
  year: string;
  title: string;
  venue: string;
  doi: string | null;
  volume?: string;
  issue?: string;
  pages?: string;
}

export const FALLBACK_SCHOLARLY_REFS: Record<string, Omit<ResolvedBibEntry, 'citekey' | 'docId'>> = {
  bloom2013management: {
    authors: 'Bloom, N., Eifert, B., Mahajan, A., McKenzie, D., & Roberts, J.',
    shortAuthor: 'Bloom et al.',
    year: '2013',
    title: 'Does Management Matter? Evidence from India',
    venue: 'Quarterly Journal of Economics',
    volume: '128',
    issue: '1',
    pages: '1–51',
    doi: '10.1093/qje/qjs044',
  },
  angrist2009mostly: {
    authors: 'Angrist, J. D., & Pischke, J.-S.',
    shortAuthor: 'Angrist & Pischke',
    year: '2009',
    title: 'Mostly Harmless Econometrics: An Empiricist’s Companion',
    venue: 'Princeton University Press',
    doi: '10.1515/9781400829828',
  },
  dersimonian1986meta: {
    authors: 'DerSimonian, R., & Laird, N.',
    shortAuthor: 'DerSimonian & Laird',
    year: '1986',
    title: 'Meta-Analysis in Clinical Trials',
    venue: 'Controlled Clinical Trials',
    volume: '7',
    issue: '3',
    pages: '177–188',
    doi: '10.1016/0197-2456(86)90046-2',
  },
};

export function resolveCitekeyEntry(citekey: string, docs: DocRecord[]): ResolvedBibEntry {
  const cleanKey = citekey.replace(/^@/, '').trim();
  return bibliographyEntryForKey(cleanKey, findCitationKey(docs, cleanKey, true));
}

function bibliographyEntryForKey(cleanKey: string, match: CitationKeyMatch<DocRecord>): ResolvedBibEntry {
  const found = match.doc;
  if (found) {
    const people = parseAuthors(found.authors_display);
    return {
      citekey: match.legacyAlias ? cleanKey : citeIdOf(found),
      docId: found.id,
      people,
      authors: found.authors_display,
      shortAuthor: formatInTextAuthors(people) || found.title.split(/\s+/).slice(0, 3).join(' '),
      year: String(found.year ?? 'n.d.'),
      title: found.title,
      venue: found.venue,
      doi: found.doi,
      ...(getBibDetails(found.id) ?? {}),
    };
  }
  const fb = Object.hasOwn(FALLBACK_SCHOLARLY_REFS, cleanKey) && FALLBACK_SCHOLARLY_REFS[cleanKey];
  if (!match.ambiguous && fb) {
    return { citekey: cleanKey, docId: null, ...fb };
  }
  // Unknown key: say so instead of inventing a reference.
  return {
    citekey: cleanKey,
    docId: null,
    missing: true,
    authors: '',
    shortAuthor: `@${cleanKey}?`,
    year: '',
    title: match.ambiguous ? `Multiple papers use this citation key: @${cleanKey}` : `Reference not found in your library: @${cleanKey}`,
    venue: '',
    doi: null,
  };
}

export function extractCitedKeysInOrder(text: string): string[] {
  return [...new Set(writingCitations(text).filter((cite) => cite.supported).map((cite) => cite.key))];
}

/** Source spellings share a reference number when they identify the same paper. */
export function writerReferenceOrder(text: string, docs: DocRecord[], abstract = ''): { entries: ResolvedBibEntry[]; order: Map<string, number> } {
  const lookup = buildCitationKeyLookup(docs, true);
  const byDoc = new Map<string, number>();
  const order = new Map<string, number>();
  const entries: ResolvedBibEntry[] = [];
  // Parse fields separately. An unfinished fence in an abstract cannot swallow the body.
  for (const key of new Set([...extractCitedKeysInOrder(abstract), ...extractCitedKeysInOrder(text)])) {
    const match = lookup(key);
    const docId = match.doc?.id;
    const existingNumber = docId === undefined ? undefined : byDoc.get(docId);
    if (existingNumber !== undefined) {
      order.set(key, existingNumber);
      continue;
    }
    const number = entries.length + 1;
    order.set(key, number);
    if (docId !== undefined) byDoc.set(docId, number);
    entries.push(bibliographyEntryForKey(key, match));
  }
  return { entries, order };
}

export function formatInlineCitationCluster(
  keys: string[],
  style: CitationStyleId,
  docs: DocRecord[],
  keyOrderMap: Map<string, number>,
  numberedEntries?: readonly ResolvedBibEntry[]
): string {
  // Output is HTML: every name, year and key from the library is escaped (records can come from
  // captured web pages).
  const seen = new Set<string>();
  const entries: ResolvedBibEntry[] = [];
  const numbers: (number | '?')[] = [];
  for (const key of keys) {
    const index = keyOrderMap.get(key);
    const entry = (index && numberedEntries?.[index - 1]) || resolveCitekeyEntry(key, docs);
    if (style !== 'biblatex' && entry.docId !== null) {
      if (seen.has(entry.docId)) continue;
      seen.add(entry.docId);
    }
    entries.push(entry);
    numbers.push(index ?? keyOrderMap.get(entry.citekey) ?? '?');
  }
  const esc = (v: string | number) => escapeHtml(String(v));
  switch (style) {
    case 'apa7':
      return `(${entries.map((e) => (e.missing ? esc(e.shortAuthor) : `${esc(e.shortAuthor)}, ${esc(e.year || 'n.d.')}`)).join('; ')})`;
    case 'harvard':
      return `(${entries.map((e) => (e.missing ? esc(e.shortAuthor) : `${esc(e.people?.length ? formatInTextAuthors(e.people, 'and') : e.shortAuthor)} ${esc(e.year || 'n.d.')}`)).join('; ')})`;
    case 'amj':
      return `(${entries.map((e) => `${esc(e.shortAuthor)}, ${esc(e.year)}`).join('; ')})`;
    case 'chicago':
      return `(${entries.map((e) => `${esc(e.shortAuthor)} ${esc(e.year)}`).join('; ')})`;
    case 'ieee':
      return `[${numbers.join(', ')}]`;
    case 'nature':
      return `<sup>${numbers.join(',')}</sup>`;
    case 'biblatex':
      return `<code>\\autocite{${escapeHtml(entries.map((e) => e.citekey).join(','))}}</code>`;
  }
}

export function formatBibliographyEntryHtml(entry: ResolvedBibEntry, idx: number, style: CitationStyleId): string {
  if (entry.missing) {
    const number = style === 'ieee' ? `[${idx}] ` : style === 'nature' ? `${idx}. ` : '';
    return `<span class="aos-ref-missing">${number}${escapeHtml(entry.title)}</span>`;
  }
  const doiLink = escapeHtml(doiUrl(entry.doi));
  const nameStyle = style === 'biblatex' ? 'apa7' : style;
  const who = entry.people && entry.people.length ? formatReferenceAuthors(entry.people, nameStyle) : entry.authors;
  const a = escapeHtml(who);
  const t = escapeHtml(entry.title);
  const v = entry.venue ? `<em>${escapeHtml(entry.venue)}</em>` : '';
  const y = escapeHtml(entry.year || 'n.d.');
  const end = (s: string) => (/[.?!]$/.test(s) ? s : `${s}.`);
  const vol = escapeHtml(entry.volume || '');
  const iss = escapeHtml(entry.issue || '');
  const pg = escapeHtml(entry.pages || '');
  // APA / Harvard / AMJ: "Venue, 12(3), 45–67"
  const apaLoc = `${vol ? `, <em>${vol}</em>` : ''}${iss ? `(${iss})` : ''}${pg ? `, ${pg}` : ''}`;
  const plainLoc = `${vol ? `, ${vol}` : ''}${iss ? `(${iss})` : ''}${pg ? `, ${pg}` : ''}`;
  switch (style) {
    case 'apa7':
      return `${a ? `${end(a)} ` : ''}(${y}). ${end(escapeHtml(toSentenceCase(entry.title)))}${v ? ` ${v}${apaLoc}.` : ''}${doiLink ? ` ${doiLink}` : ''}`;
    case 'amj':
      return `${a ? `${end(a)} ` : ''}${y}. ${end(t)}${v ? ` ${v}${plainLoc}.` : ''}${doiLink ? ` ${doiLink}` : ''}`;
    case 'chicago':
      return `${a ? `${end(a)} ` : ''}${y}. &ldquo;${end(t)}&rdquo;${v ? ` ${v}${vol ? ` ${vol}` : ''}${iss ? ` (${iss})` : ''}${pg ? `: ${pg}` : ''}.` : ''}${doiLink ? ` ${doiLink}.` : ''}`;
    case 'harvard':
      return `${a ? `${a} ` : ''}(${y}) &lsquo;${t}&rsquo;${v ? `, ${v}${plainLoc}` : ''}.${doiLink ? ` doi:${escapeHtml(entry.doi!)}.` : ''}`;
    case 'ieee':
      return `[${idx}] ${a ? `${a}, ` : ''}&ldquo;${t},&rdquo; ${v ? `${v}, ` : ''}${vol ? `vol. ${vol}, ` : ''}${iss ? `no. ${iss}, ` : ''}${pg ? `pp. ${pg}, ` : ''}${y}${entry.doi ? `, doi: ${escapeHtml(entry.doi)}` : ''}.`;
    case 'nature':
      return `${idx}. ${a ? `${a} ` : ''}${end(t)}${v ? ` ${v}` : ''}${vol ? ` <strong>${vol}</strong>` : ''}${pg ? `, ${pg}` : ''} (${y}).${doiLink ? ` ${doiLink}` : ''}`;
    case 'biblatex':
      {
        const type = inferBibType(entry.venue || '', '');
        const venueField = type === 'article' ? 'journaltitle' : type === 'inproceedings' ? 'booktitle' : type === 'book' ? 'publisher' : 'howpublished';
        const author = (entry.people ?? []).map((p) => (p.given ? `${p.family}, ${p.given}` : p.family)).join(' and ') || entry.authors;
        return `<code>@${type}{${escapeHtml(entry.citekey)}, author={${escapeHtml(author)}}, title={${t}}, ${venueField}={${escapeHtml(entry.venue)}}, date={${escapeHtml(entry.year)}}${vol ? `, volume={${vol}}` : ''}${iss ? `, number={${iss}}` : ''}${pg ? `, pages={${pg.replace('–', '--')}}` : ''}${entry.doi ? `, doi={${escapeHtml(entry.doi)}}` : ''}}</code>`;
      }
  }
}

export function safeRenderKatex(tex: string, displayMode: boolean): SafeHtml {
  try {
    // KaTeX escapes the source and, with `trust` off (the default), emits no links or raw HTML.
    return rawHtml(katex.renderToString(tex.trim(), { displayMode, throwOnError: false, output: 'htmlAndMathml' }));
  } catch {
    return safeHtml`<code>${tex}</code>`;
  }
}

export function renderRichScholarlyMarkdown(
  md: string,
  style: CitationStyleId,
  docs: DocRecord[],
  trackedChanges: TrackedChangeItem[],
  abstractText = ''
): { abstractHtml: SafeHtml; bodyHtml: string; referencesHtml: string; orderedEntries: ResolvedBibEntry[] } {
  const { entries: orderedEntries, order: orderMap } = writerReferenceOrder(md, docs, abstractText);
  const numbered = orderedEntries.slice();
  if (style === 'apa7' || style === 'amj' || style === 'chicago' || style === 'harvard') {
    orderedEntries.sort((a, b) => a.authors.localeCompare(b.authors));
  }

  // Assemble trusted pieces once. A second pass over the resulting HTML could mistake
  // an imported author name for a key or decorate part of an HTML attribute as a change.
  const marks = trackedChanges.flatMap((tc) => {
    if (tc.status !== 'pending' || tc.live && tc.kind === 'delete') return [];
    const range = changeRange(tc, md);
    return range ? [{ ...range, tc }] : [];
  }).sort((a, b) => a.start - b.start);
  function formatLineInline(rawLine: string, offset?: number): SafeHtml {
    function prose(text: string, start: number): SafeHtml {
      const output: (string | SafeHtml)[] = [];
      let from = 0;
      if (offset !== undefined && md.slice(start, start + text.length) === text) {
        for (const mark of marks) {
          if (mark.start >= start + text.length) break;
          if (mark.end <= start + from) continue;
          const left = Math.max(from, mark.start - start);
          const end = Math.min(text.length, mark.end - start);
          const { tc } = mark;
          output.push(text.slice(from, left), tc.kind === 'insert'
            ? safeHtml`<span class="aos-ins" title="Inserted by ${tc.author}">${text.slice(left, end)}</span>`
            : safeHtml`<span class="aos-del" title="Marked for deletion by ${tc.author}">${text.slice(left, end)}</span>`);
          from = end;
        }
      }
      output.push(text.slice(from));
      return safeHtml`${output}`;
    }
    const pieces = writingInlineParts(rawLine, offset).map((part) => {
      let value: SafeHtml;
      if (part.citations?.every((cite) => cite.supported)) {
        const keys = part.citations.map((cite) => cite.key);
        // The formatter escapes imported names, dates, keys and title fallbacks.
        value = rawHtml(formatInlineCitationCluster(keys, style, docs, orderMap, numbered));
      } else if (part.kind === 'math') value = safeRenderKatex(part.text, false);
      else if (part.kind === 'code') value = safeHtml`<code>${part.text}</code>`;
      else value = prose(part.text, part.start);
      if (part.bold) return safeHtml`<strong>${value}</strong>`;
      if (part.italic) return safeHtml`<em>${value}</em>`;
      return value;
    });
    return safeHtml`${pieces}`;
  }

  // Handle display math blocks $$...$$
  const outBlocks: string[] = [];
  for (const { raw: line, code, start } of writingLines(md)) {
    if (code === 'fence') continue;
    if (code === 'content') {
      outBlocks.push(safeHtml`<pre><code>${line}</code></pre>`.toString());
      continue;
    }
    const trimmed = line.trim();
    if (!trimmed) continue;
    const offset = start + line.indexOf(trimmed);
    if (trimmed.startsWith('$$') && trimmed.endsWith('$$') && trimmed.length > 4) {
      outBlocks.push(`<div style="margin:12px 0;text-align:center;">${safeRenderKatex(trimmed.slice(2, -2), true)}</div>`);
    } else if (trimmed.startsWith('### ')) {
      outBlocks.push(`<h4 style="margin:14px 0 6px;">${formatLineInline(trimmed.slice(4), offset + 4)}</h4>`);
    } else if (trimmed.startsWith('## ')) {
      outBlocks.push(`<h3 style="margin:16px 0 7px;">${formatLineInline(trimmed.slice(3), offset + 3)}</h3>`);
    } else if (trimmed.startsWith('# ')) {
      outBlocks.push(`<h2 style="margin:18px 0 8px;border-bottom:1px solid rgba(128,128,128,0.25);padding-bottom:3px;">${formatLineInline(trimmed.slice(2), offset + 2)}</h2>`);
    } else if (trimmed.startsWith('> ')) {
      outBlocks.push(`<blockquote style="margin:10px 0;padding:6px 12px;border-left:3px solid var(--q-link);opacity:0.92;">${formatLineInline(trimmed.slice(2), offset + 2)}</blockquote>`);
    } else {
      outBlocks.push(`<p style="margin:0 0 10px;">${formatLineInline(trimmed, offset)}</p>`);
    }
  }

  const referencesHtml =
    orderedEntries.length === 0
      ? '<p class="aos-muted">No @citekey citations detected yet in manuscript body.</p>'
      : orderedEntries
          .map(
            (e, i) =>
              `<div style="margin-bottom:7px;padding-left:22px;text-indent:-22px;font-size:12.5px;">${formatBibliographyEntryHtml(e, i + 1, style)}</div>`
          )
          .join('');

  const abstractHtml = safeHtml`${writingLines(abstractText).map(({ raw, code }, i) => safeHtml`${i > 0 && safeHtml`<br>`}${
    code === 'fence' ? '' : code ? safeHtml`<code>${raw}</code>` : formatLineInline(raw)}`)}`;
  return { abstractHtml, bodyHtml: outBlocks.join('\n'), referencesHtml, orderedEntries };
}

// --- Academic Style, Readability, Passive Voice & Hedging Diagnostics ---
export interface ProseDiagnostics {
  words: number;
  chars: number;
  pagesEst: number;
  sentences: number;
  fleschEase: number;
  fkGrade: number;
  passiveSentences: string[];
  hedgingHits: { term: string; count: number; advice: string }[];
  sentenceWordCounts: number[];
}

function countEnglishSyllables(word: string): number {
  const w = word.toLowerCase().replace(/[^a-z]/g, '');
  if (w.length <= 3) return 1;
  const trimmed = w.replace(/(?:[^laeiouy]es|ed|[^laeiouy]e)$/, '').replace(/^y/, '');
  const matches = trimmed.match(/[aeiouy]{1,2}/g);
  return Math.max(1, matches ? matches.length : 1);
}

const HEDGING_LEXICON: readonly { term: string; re: RegExp; advice: string }[] = [
  { term: 'arguably', re: /\barguably\b/gi, advice: 'State the empirical basis directly instead of "arguably".' },
  { term: 'might possibly', re: /\bmight\s+possibly\b/gi, advice: 'Double hedge—use a single calibrated modal ("may").' },
  { term: 'somewhat', re: /\bsomewhat\b/gi, advice: 'Quantify the effect size rather than "somewhat".' },
  { term: 'it seems that', re: /\bit\s+seems\s+that\b/gi, advice: 'Replace with direct evidence ("Estimates indicate that...").' },
  { term: 'clearly / obviously', re: /\b(?:clearly|obviously)\b/gi, advice: 'Avoid rhetorical boosters; let test statistics speak.' },
  { term: 'very', re: /\bvery\b/gi, advice: 'Replace "very" with precise academic adjectives or magnitudes.' },
  { term: 'virtually', re: /\bvirtually\b/gi, advice: 'Specify exact coverage percentage.' },
];

export function analyzeAcademicProse(markdown: string): ProseDiagnostics {
  const prose = proseWithMathLabels(markdown);
  const stripped = prose
    .replace(/^#+\s+/gm, '')
    .replace(/\[@[A-Za-z0-9_;:\s@-]+\]/g, '');
  const wordTokens = stripped.match(/[A-Za-z0-9'-]+/g) ?? [];
  // One shared counter with the Submission Desk so every surface reports the same word count.
  const words = countWordsShared(markdown);
  const chars = markdown.length;
  const pagesEst = Math.max(1, Math.ceil(words / 250));

  // Headings, list markers and blank lines end a sentence; headings are not prose and are skipped.
  const rawSentences = prose
    .replace(/^#+\s+.*$/gm, '\n')
    .replace(/^\s*(?:[-*+]|\d+\.)\s+/gm, '\n')
    .replace(/\[@[A-Za-z0-9_;:\s@-]+\]/g, '')
    .split(/(?<=[.!?])\s+|\n\s*\n/)
    .map((s) => s.trim())
    .filter((s) => s.length > 6);
  const sentences = Math.max(1, rawSentences.length);
  const syllables = wordTokens.reduce((acc, w) => acc + countEnglishSyllables(w), 0);
  const wps = words / Math.max(1, sentences);
  const spw = syllables / Math.max(1, words);
  const fleschEase = words > 0 ? 206.835 - 1.015 * wps - 84.6 * spw : 0;
  const fkGrade = words > 0 ? Math.max(0, 0.39 * wps + 11.8 * spw - 15.59) : 0;

  const passiveRe = /\b(?:is|are|was|were|been|being|be)\s+(?:\w+ly\s+)?(?:\w+ed|paid|known|shown|found|held|made|given|taken|driven|seen|written)\b/i;
  const passiveSentences = rawSentences.filter((s) => passiveRe.test(s));

  const hedgingHits: { term: string; count: number; advice: string }[] = [];
  for (const h of HEDGING_LEXICON) {
    const matches = stripped.match(h.re);
    if (matches && matches.length > 0) {
      hedgingHits.push({ term: h.term, count: matches.length, advice: h.advice });
    }
  }

  const sentenceWordCounts = rawSentences.slice(0, 36).map((s) => (s.match(/\S+/g) ?? []).length);
  return { words, chars, pagesEst, sentences, fleschEase, fkGrade, passiveSentences, hedgingHits, sentenceWordCounts };
}

export function renderTargetRingSvg(words: number, targetWords: number): string {
  const pct = Math.min(1, words / Math.max(100, targetWords));
  const r = 28;
  const circ = 2 * Math.PI * r;
  const dash = pct * circ;
  return `<svg width="74" height="74" viewBox="0 0 74 74" aria-label="Word Target Ring">
    <circle cx="37" cy="37" r="${r}" fill="none" stroke="rgba(128,128,128,0.22)" stroke-width="6"/>
    <circle cx="37" cy="37" r="${r}" fill="none" stroke="var(--q-link)" stroke-width="6"
      stroke-dasharray="${dash.toFixed(1)} ${circ.toFixed(1)}" stroke-linecap="round" transform="rotate(-90 37 37)"/>
    <text x="37" y="41" text-anchor="middle" font-size="12" font-weight="700" fill="currentColor">${Math.round(pct * 100)}%</text>
  </svg>`;
}

export function renderSentenceSparklineSvg(counts: number[]): string {
  if (counts.length === 0) return '<div class="aos-muted">Write sentences to view rhythm sparkline.</div>';
  const w = 270;
  const h = 48;
  const maxC = Math.max(32, ...counts);
  const barW = Math.max(4, Math.floor((w - 8) / counts.length) - 2);
  const bars = counts
    .map((c, idx) => {
      const bh = Math.max(3, Math.round((c / maxC) * (h - 10)));
      const x = 4 + idx * (barW + 2);
      const y = h - 4 - bh;
      const color = c > 30 ? '#d97706' : c < 12 ? '#0ea5e9' : '#16a34a';
      return `<rect x="${x}" y="${y}" width="${barW}" height="${bh}" rx="1.5" fill="${color}"><title>Sentence ${idx + 1}: ${c} words</title></rect>`;
    })
    .join('');
  return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img" aria-label="Sentence length sparkline">${bars}</svg>`;
}

// --- Multi-Format Exporters (.fodt, .doc/.html, .tex, .typ, .md & R&R Letter) ---
export function buildWriterFodtXml(w: WriterState, docs: DocRecord[]): string {
  const rendered = renderRichScholarlyMarkdown(w.bodyMarkdown, w.citationStyle, docs, w.trackedChanges, w.abstractText);
  const paraBlocks = w.bodyMarkdown
    .split('\n')
    .filter((l) => l.trim().length > 0)
    .map((line) => {
      const t = line.trim();
      if (t.startsWith('# ')) return `<text:h text:style-name="Heading_20_1" text:outline-level="1">${escapeXml(t.slice(2))}</text:h>`;
      if (t.startsWith('## ')) return `<text:h text:style-name="Heading_20_2" text:outline-level="2">${escapeXml(t.slice(3))}</text:h>`;
      return `<text:p text:style-name="Text_20_body">${escapeXml(t)}</text:p>`;
    })
    .join('\n      ');

  const bibParas = rendered.orderedEntries
    .map((e) => `<text:p text:style-name="Text_20_body">${escapeXml(`${e.authors} (${e.year}). ${e.title}. ${e.venue}.`)}</text:p>`)
    .join('\n      ');

  return `<?xml version="1.0" encoding="UTF-8"?>
<office:document
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  xmlns:dc="http://purl.org/dc/elements/1.1/"
  office:version="1.3"
  office:mimetype="application/vnd.oasis.opendocument.text">
  <office:meta>
    <dc:title>${escapeXml(w.title)}</dc:title>
    <dc:creator>${escapeXml(w.authors)}</dc:creator>
  </office:meta>
  <office:styles>
    <style:style style:name="Title" style:family="paragraph">
      <style:text-properties fo:font-size="18pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_1" style:family="paragraph">
      <style:text-properties fo:font-size="14pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Heading_20_2" style:family="paragraph">
      <style:text-properties fo:font-size="12pt" fo:font-weight="bold"/>
    </style:style>
    <style:style style:name="Text_20_body" style:family="paragraph">
      <style:paragraph-properties fo:line-height="180%" fo:margin-bottom="0.12in"/>
      <style:text-properties fo:font-family="Liberation Serif" fo:font-size="12pt"/>
    </style:style>
  </office:styles>
  <office:body>
    <office:text>
      <text:p text:style-name="Title">${escapeXml(w.title)}</text:p>
      <text:p text:style-name="Text_20_body">${escapeXml(w.authors)} — ${escapeXml(w.affiliation)}</text:p>
      <text:h text:style-name="Heading_20_2" text:outline-level="2">Abstract</text:h>
      <text:p text:style-name="Text_20_body">${escapeXml(w.abstractText)}</text:p>
      <text:p text:style-name="Text_20_body">Keywords: ${escapeXml(w.keywords)}</text:p>
      ${paraBlocks}
      <text:h text:style-name="Heading_20_1" text:outline-level="1">References</text:h>
      ${bibParas}
    </office:text>
  </office:body>
</office:document>`;
}

export function buildWriterLatex(w: WriterState, docs: DocRecord[]): string {
  const tpl = WRITER_TEMPLATES.find((t) => t.id === w.templateId) ?? WRITER_TEMPLATES[0];
  const keys = [...new Set([...extractCitedKeysInOrder(w.abstractText), ...extractCitedKeysInOrder(w.bodyMarkdown)])];
  const lookup = buildCitationKeyLookup(docs, true);
  const byKey = new Map(keys.map((key) => {
    const entry = bibliographyEntryForKey(key, lookup(key));
    if (!WRITER_KEY.test(entry.citekey)) entry.citekey = key;
    return [key, entry] as const;
  }));
  // Preserve explicit historical aliases, but emit only one item for case variants.
  const entries = [...new Map([...byKey.values()].map((entry) => [entry.citekey, entry])).values()];
  // Replace only source citation clusters. Names inside code, addresses and escaped
  // mentions must remain ordinary text when the author exports to LaTeX.
  function markCitations(text: string): string {
    let marked = '';
    let cursor = 0;
    for (const group of writingCitationGroups(text)) {
      if (!group.citations?.every((cite) => cite.supported)) continue;
      const names = [...new Set(group.citations.map((cite) => byKey.get(cite.key)!.citekey))];
      marked += text.slice(cursor, group.start) + `\\cite{${names.join(',')}}`;
      cursor = group.end;
    }
    return marked + text.slice(cursor);
  }
  const texBody = markCitations(w.bodyMarkdown)
    .replace(/^# (.+)$/gm, '\\section{$1}')
    .replace(/^## (.+)$/gm, '\\subsection{$1}')
    .replace(/^### (.+)$/gm, '\\subsubsection{$1}')
    .replace(/\*\*([^*]+)\*\*/g, '\\textbf{$1}')
    .replace(/\*([^*]+)\*/g, '\\emph{$1}');

  const bibItems = entries
    .map((e) => `\\bibitem{${e.citekey}} ${e.authors} (${e.year}). ${e.title}. \\emph{${e.venue}}.`)
    .join('\n');

  return `${tpl.latexClass}
\\usepackage{amsmath,amssymb,booktabs}
\\title{${w.title}}
\\author{${w.authors} \\\\ \\small ${w.affiliation}}
\\date{\\today}
\\begin{document}
\\maketitle
\\begin{abstract}
${markCitations(w.abstractText)}
\\end{abstract}
\\noindent\\textbf{Keywords:} ${w.keywords}

${texBody}

\\begin{thebibliography}{99}
${bibItems}
\\end{thebibliography}
\\end{document}
`;
}

export function buildWriterTypst(w: WriterState, docs: DocRecord[]): string {
  const { entries } = writerReferenceOrder(w.bodyMarkdown, docs, w.abstractText);
  const typBody = w.bodyMarkdown
    .replace(/^# (.+)$/gm, '= $1')
    .replace(/^## (.+)$/gm, '== $1')
    .replace(/^### (.+)$/gm, '=== $1')
    .replace(/\$\$([\s\S]*?)\$\$/g, '$ $1 $')
    .replace(/\*\*([^*]+)\*\*/g, '*$1*');

  const refs = entries.map((e) => `- *[@${e.citekey}]* ${e.authors} (${e.year}). "${e.title}." _${e.venue}_.`).join('\n');
  return `#set page(paper: "us-letter", margin: 1in)
#set text(font: "Linux Libertine", size: 11pt)
#set par(justify: true, leading: 0.78em)

#align(center)[
  #text(17pt, weight: "bold")[${w.title}] \\
  #v(0.4em)
  ${w.authors} \\
  _${w.affiliation}_
]

*Abstract:* ${w.abstractText}

*Keywords:* ${w.keywords}

${typBody}

= References
${refs}
`;
}

export function buildRrResponseExports(w: WriterState, format: 'md' | 'html' | 'tex' | 'fodt'): string {
  if (format === 'md') {
    const items = w.rrRows
      .map(
        (r) =>
          `### [${r.code}] ${r.reviewer} (${r.priority} — ${r.status})\n> **Reviewer Comment:** ${r.comment}\n\n**Author Response:** ${r.response}\n\n*Revised Manuscript Excerpt (${r.manuscriptLocation}):*\n> "${r.revisedExcerpt}"\n`
      )
      .join('\n---\n\n');
    return `# Point-by-Point Response to Reviewers\n**Manuscript ID:** ${w.rrManuscriptId}  \n**Journal:** ${w.rrJournalName}  \n**Editor:** ${w.rrEditorName} (${w.rrRound})\n\n${w.rrIntroNote}\n\n---\n\n${items}`;
  }
  if (format === 'tex') {
    const items = w.rrRows
      .map(
        (r) =>
          `\\subsection*{[${r.code}] ${r.reviewer} (${r.priority} --- ${r.status})}\n\\begin{quote}\\itshape ${r.comment}\\end{quote}\n\\textbf{Response:} ${r.response}\n\n\\noindent\\textbf{Revised Text (${r.manuscriptLocation}):} \\emph{\`\`${r.revisedExcerpt}''}\n`
      )
      .join('\n\\bigskip\n');
    return `\\documentclass[11pt]{article}\n\\usepackage[margin=1in]{geometry}\n\\begin{document}\n\\section*{Response to Reviewers: ${w.rrManuscriptId}}\n\\textbf{Journal:} ${w.rrJournalName} \\quad \\textbf{Editor:} ${w.rrEditorName}\n\n\\medskip\n${w.rrIntroNote}\n\n${items}\n\\end{document}\n`;
  }
  if (format === 'fodt') {
    const paras = w.rrRows
      .map(
        (r) =>
          `<text:h text:style-name="Heading_20_2" text:outline-level="2">[${escapeXml(r.code)}] ${escapeXml(r.reviewer)} (${escapeXml(r.status)})</text:h>
      <text:p text:style-name="Text_20_body">Comment: ${escapeXml(r.comment)}</text:p>
      <text:p text:style-name="Text_20_body">Author Response: ${escapeXml(r.response)}</text:p>
      <text:p text:style-name="Text_20_body">Revised Excerpt (${escapeXml(r.manuscriptLocation)}): "${escapeXml(r.revisedExcerpt)}"</text:p>`
      )
      .join('\n      ');
    return `<?xml version="1.0" encoding="UTF-8"?>
<office:document xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" office:version="1.3" office:mimetype="application/vnd.oasis.opendocument.text">
  <office:body><office:text>
    <text:h text:outline-level="1">Response to Reviewers — ${escapeXml(w.rrManuscriptId)}</text:h>
    <text:p>${escapeXml(w.rrJournalName)} • ${escapeXml(w.rrEditorName)}</text:p>
    <text:p>${escapeXml(w.rrIntroNote)}</text:p>
    ${paras}
  </office:text></office:body>
</office:document>`;
  }
  const rowsHtml = w.rrRows
    .map(
      (r) => `<div style="border:1px solid #cbd5e1;border-radius:6px;padding:12px 15px;margin-bottom:14px;">
        <div style="font-weight:700;color:#1e3a8a;margin-bottom:6px;">[${escapeHtml(r.code)}] ${escapeHtml(r.reviewer)} • ${escapeHtml(r.priority)} • Status: ${escapeHtml(r.status)}</div>
        <blockquote style="margin:6px 0;padding:8px 12px;background:#f8fafc;border-left:3px solid #64748b;"><strong>Comment:</strong> ${escapeHtml(r.comment)}</blockquote>
        <p style="margin:8px 0;"><strong>Author Response:</strong> ${escapeHtml(r.response)}</p>
        <div style="background:#f0fdf4;padding:8px 12px;border-left:3px solid #16a34a;font-size:13px;"><strong>Revised Excerpt (${escapeHtml(r.manuscriptLocation)}):</strong> &ldquo;${escapeHtml(r.revisedExcerpt)}&rdquo;</div>
      </div>`
    )
    .join('');
  return `<!DOCTYPE html><html><head><meta charset="utf-8"><title>R&R ${escapeHtml(w.rrManuscriptId)}</title></head><body style="font-family:Georgia,serif;max-width:860px;margin:32px auto;line-height:1.6;color:#111827;">
    <h1>Point-by-Point Response to Reviewers (${escapeHtml(w.rrManuscriptId)})</h1>
    <p><strong>${escapeHtml(w.rrJournalName)}</strong> — ${escapeHtml(w.rrEditorName)} (${escapeHtml(w.rrRound)})</p>
    <p>${escapeHtml(w.rrIntroNote)}</p><hr/>${rowsHtml}</body></html>`;
}
