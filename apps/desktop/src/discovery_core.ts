import catalog from './discovery_catalog.json' with { type: 'json' };
import guide from './discovery_guide.json' with { type: 'json' };
import type { DiscoveryMode, Fieldbook, FindingKind } from './discovery_records';

export const modes = {
  field: ['Disciplines', 'What would I never think to look for?'],
  concept: ['Concepts', 'What can the same word mean in different fields?'],
  procedure: ['Procedures', 'How does another field decide what counts as evidence?'],
  assumption: ['Assumptions', 'What might we be taking for granted?'],
  analogy: ['Analogies', 'Who studies a similar problem in different language?'],
  transfer: ['Transfers', 'What might change if we borrow this perspective?'],
} as const;
export type Mode = keyof typeof modes;
export const kinds: Record<FindingKind, string> = {
  concept: 'Concept', procedure: 'Procedure', comparison: 'Shared word', assumption: 'Assumption',
  analogy: 'Analogy', transfer: 'Transfer',
};

type Sense = typeof guide.words[number]['senses'][number];
export type Citation = Sense['source'];
export interface Card {
  id: string;
  term: string;
  kind: 'concept' | 'procedure' | 'comparison';
  fieldId: number;
  tradition: string;
  meaning: string;
  distinction: string;
  assumption: string;
  example: string;
  transfer: string;
  limit: string;
  keywords: string[];
  sources: Citation[];
  senses?: Sense[];
}

// Each question is an editorial prompt, never attributed to the cited author.
const premises: Record<string, string> = {
  'arts-spolia': 'Can we explain the reuse of a fragment by its practical function alone?',
  'arts-pentimento': 'Does the final surface disclose which alternatives were abandoned?',
  'arts-anacrusis': 'Is the first marked beat the beginning of the action?',
  'arts-diegetic-sound': 'Does the observer hear only what the participants can hear?',
  'lens-homoplasy': 'Do organizations with a shared feature share its origin?',
  'lens-lead-time': 'If we start the clock earlier, has the outcome improved?',
  'lens-isomerism': 'Does an inventory tell us how its parts are connected?',
  'lens-metamerism': 'Will an observed match survive a change in viewing conditions?',
  'lens-exergy': 'Is every unit of stored energy equally available to do work?',
  'lens-disconformity': 'Does a continuous record imply continuous activity?',
  'lens-polytypism': 'Do identical components guarantee an identical structure?',
  'lens-sediment-hysteresis': 'Should the same input produce the same output on the way up and down?',
  'lens-malmquist': 'Is an observable population a miniature of the whole?',
  'lens-hall': 'Is enough capacity in total enough for everyone?',
  'lens-happened-before': 'If one event is earlier, could it have influenced the other?',
  'lens-repeatability': 'Does agreement at one site imply agreement across sites?',
  'lens-swing-weighting': 'Can we rank priorities without knowing the range of possible improvements?',
  'practice-parallel-segmentation': 'Can we tell that something is missing before agreeing on the units?',
  'practice-original-order': 'Is a cleaner filing system always more informative?',
  'practice-condition-reports': 'Does discovering a change tell us who caused it?',
  'practice-harris-matrix': 'Can every pair of events be placed in a definite order?',
  'practice-crossdating': 'Is each record a self-contained clock?',
  'practice-triangle-test': 'Does noticing a difference imply a preference?',
  'practice-sound-correspondences': 'Does resemblance imply common ancestry?',
  'practice-playback-speed': 'Can pace be judged without an independent reference?',
};

export const cards: Card[] = [
  ...guide.cards as Card[],
  ...guide.words.map((w): Card => ({
    ...w, id: 'word-' + w.word.toLowerCase(), term: w.word, kind: 'comparison',
    tradition: w.senses.map(s => s.tradition).join(' · '), fieldId: w.senses[2].fieldId,
    meaning: w.senses.map(s => `${s.tradition} — ${s.meaning}\nUnit: ${s.unit}\nEvidence: ${s.evidence}`).join('\n\n'),
    distinction: w.example, assumption: w.senses.map(s => `${s.tradition} — ${s.assumption}`).join('\n'),
    sources: w.senses.map(s => s.source),
  })),
];
export function premise(card: Card) {
  return premises[card.id] || `When people say “${card.term.toLowerCase()}”, are they even describing the same unit?`;
}
export const getCard = (id: string) => cards.find(c => c.id === id)!;

// A relation connects different native terms. The link and the limit are our
// interpretation. A keyword hit alone is insufficient grounds for a pairing.
function link(a: string, b: string, relation: string, common: string, limit: string, terms: string) {
  return { a: getCard(a), b: getCard(b), relation, common, limit, terms };
}
export const links = [
  link('lens-disconformity', 'practice-parallel-segmentation', 'Recognizing an absence',
    'Sediment can disappear between parallel layers. A passage can vanish between matching passages. In each case, apparent continuity can conceal a gap.',
    'A second manuscript may preserve the missing text. Erosion can destroy the only local record.', 'missing data silence omissions hidden work records incomplete gaps'),
  link('lens-happened-before', 'practice-harris-matrix', 'Ordering events without a shared clock',
    'A message and a cut through a deposit each constrain which event can precede another. Neither supplies a complete timeline.',
    'A cut is a surviving physical trace. A message is a route for influence, even when we lack a later trace.', 'chronology dependencies causal order simultaneous influence coordination sequence'),
  link('lens-malmquist', 'word-attention', 'Selection before judgment',
    'A detection threshold and a meeting agenda both shape what can enter a comparison before anyone evaluates the cases.',
    'People can lobby to change an agenda. Distant stars cannot lobby the observer.', 'visibility screening gatekeeping observation bias survivor sample exclusion'),
  link('lens-polytypism', 'practice-original-order', 'The arrangement carries information',
    'A change in stacking sequence changes a crystal structure. Rearranging the same files can erase evidence of how work was organized.',
    'Files can belong to several overlapping classifications. The stacking sequence is physical.', 'modularity components order routines reorganization classification sequence'),
  link('practice-crossdating', 'practice-playback-speed', 'Recovering an unreliable clock',
    'Tree rings and recorded sound can both be dated or paced using a reference that the recorder did not intend as a clock.',
    'Matching growth patterns needs a shared disturbance. A known tone instead supplies a frequency standard.', 'calibration drift synchronization timing independent reference'),
  link('lens-sediment-hysteresis', 'word-memory', 'Same conditions, different histories',
    'Two equal flow rates can carry different loads. A material can recover an earlier shape when heated. A present reading can leave its path ambiguous.',
    'Sediment supply can run down. Shape recovery depends on a material transformation. The mechanisms differ.', 'path dependence history persistence lag inertia reversal change'),
  link('lens-hall', 'word-slack', 'Resources that cannot reach the bottleneck',
    'A spare resource may be unavailable to the subset that needs it. An idle constraint on one activity may say little about another constraint.',
    'A one-to-one match is discrete. Many budgets can be divided, shared or converted.', 'resource allocation shortage capacity matching constraints flexibility access competition'),
  link('lens-repeatability', 'practice-condition-reports', 'When observers change',
    'Interpreting a difference requires knowing what was held constant as the observer, setting or custody changed.',
    'Conservators expect objects to change over time. A measurement comparison tries to hold the measured quantity steady.', 'measurement variation handoff consistency standards accountability reliability'),
  link('lens-swing-weighting', 'practice-triangle-test', 'Separating detection from valuation',
    'A perceptible difference and the value assigned to an improvement answer separate questions. Each depends on the contrast offered.',
    'Correct discrimination can be scored against a key. The value of an improvement depends on a person’s priorities.', 'preference comparison evaluation perception choice tradeoffs quality'),
  link('practice-sound-correspondences', 'word-fit', 'Looking past a striking resemblance',
    'A single similar word cannot establish descent. A single good prediction cannot diagnose the pattern of model errors. Look for systematic relations across cases.',
    'A regression diagnostic does not identify historical transmission.', 'similarity shared origin diffusion imitation inheritance pattern exceptions residuals'),
  link('lens-homoplasy', 'practice-sound-correspondences', 'Resemblance without descent',
    'Similar traits can arise separately. Linguists also test whether resemblance reflects ancestry by looking beyond a single similar word.',
    'Words can be exchanged deliberately. The history of borrowing can cut across a family tree.', 'origins convergence imitation diffusion inheritance selection independent invention'),
  link('arts-anacrusis', 'lens-lead-time', 'Where the clock starts',
    'A pickup precedes the first accented beat. An earlier detection changes the observed interval even if the endpoint stays put. The marked start and the process start may differ.',
    'A musical accent organizes perception. It cannot tell us whether the timing of detection affected an outcome.', 'timing start evaluation improvement duration lead time performance'),
  link('lens-isomerism', 'lens-polytypism', 'Composition versus arrangement',
    'An inventory leaves open how atoms connect. Even when layers keep their internal structure, their stacking order can vary.',
    'Changing bonds is a different operation from rearranging layers. Counting parts cannot identify which changed.', 'networks connectivity organization modularity ordering'),
  link('lens-metamerism', 'word-fit', 'When a match stops matching',
    'Materials that look alike can separate under different light. A model that looks convincing in aggregate can leave systematic residuals when inspected by condition.',
    'Illumination has a physical spectrum. A model diagnostic depends on the investigator’s assumptions.', 'context generalization robustness hidden differences conditions measurement'),
  link('lens-exergy', 'word-slack', 'What portion is usable here?',
    'The work obtainable from a system depends on its surroundings. The room left under one constraint is defined relative to a particular plan and bound.',
    'A team can negotiate a different bound. An energy balance cannot be renegotiated.', 'resource potential usable capacity environment limits'),
  link('arts-spolia', 'word-memory', 'Reusing a carrier of the past',
    'A reused architectural fragment and a repeatedly presented cultural object can connect present activity to a past people wish to keep visible.',
    'A builder can reuse stone for convenience. Its presence cannot establish a commemorative purpose.', 'meaning identity reuse continuity legacy legitimacy symbols'),
  link('arts-pentimento', 'practice-condition-reports', 'Whose change is visible?',
    'A painter’s revision and a later change in an object can both leave marks. Layers and successive descriptions offer different ways of locating a change in time.',
    'A change between inspections cannot on its own establish authorship or intent.', 'alternatives traces history hidden process documentation attribution'),
  link('arts-diegetic-sound', 'word-attention', 'Who has access to a cue?',
    'A viewer may hear something a character cannot. An observer of a firm can also see information that never entered a decision forum.',
    'Film sound is designed for an audience. Organizations have many contested audiences and no single director of attention.', 'information asymmetry knowledge observation availability signal agenda'),
  link('word-control', 'practice-triangle-test', 'Keeping alternative explanations apart',
    'An experimental comparison and a coded tasting both try to isolate a difference by keeping extraneous cues from doing the work.',
    'An ability to pick out a sample says little about why people value it or how to direct their behavior.', 'confounding causation test discrimination judgment'),
  link('word-scale', 'lens-malmquist', 'What disappears from view?',
    'A map represents a region at a chosen ratio. An observing threshold also affects the detail we can recover about faraway objects.',
    'Cartographers can deliberately generalize a map. A detection threshold operates even when nobody chooses to simplify.', 'aggregation granularity abstraction resolution bias'),
];
export type Link = typeof links[number];

export const fold = (text: string) => text.toLowerCase().normalize('NFKD').replace(/\p{M}/gu, '')
  .replace(/[’']/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
export const tokens = (text: string) => [...new Set(fold(text).split(' ').filter(Boolean))];
export const matches = (text: string, terms: string[]) => terms.every(t => text.includes(t));
export const fields = Array.from(new Map(catalog.map(s => [s.fieldId, { id: s.fieldId, name: s.field, domain: s.domain }])).values());
export const fieldName = (id: number) => fields.find(f => f.id === id)?.name || 'Across fields';
export const fieldIds = (c: Card) => c.senses?.map(s => s.fieldId) ?? [c.fieldId];
export const subfields = catalog;
export const topics = catalog.flatMap(s => s.topics.map(label => {
  const split = label.indexOf(' ');
  return { id: label.slice(0, split), name: label.slice(split + 1), subfield: s.id, fieldId: s.fieldId,
    index: fold(`${label} ${s.name} ${s.field}`) };
}));

export function suggestions(fieldId: number, subfield: string, query: string) {
  const terms = tokens(query);
  return topics.filter(t => (!fieldId || fieldId === t.fieldId) && (!subfield || subfield === t.subfield) && matches(t.index, terms));
}

interface TransferNote {
  rank: number;
  verdict: string;
  tension: string;
  judgment: string;
  query: string;
  source: Citation;
}

// An editorial ranking by clarity of mechanism, source support and fit.
// Each source documents the management conversation, not the proposed analogy.
export const transferNotes: Record<string, TransferNote> = {
  'lens-malmquist': {
    rank: 1, verdict: 'Shared problem · strong fit',
    tension: 'Learning from other firms can favor visible survivors. Denrell already explains why failure is undersampled. Astronomy separates what becomes observable from what exists. The two accounts agree on selection, although the filters differ.',
    judgment: 'Highest value for diagnosis. Distinguish a firm that failed before observation from one still operating below a reporting threshold. Each leaves a different gap in a peer comparison. People also promote their successes.',
    query: 'organizational learning failure undersampling visibility thresholds',
    source: { title: 'Denrell · Vicarious Learning, Undersampling of Failure, and the Myths of Management',
      locator: 'Abstract', url: 'https://ideas.repec.org/a/inm/ororsc/v14y2003i3p227-243.html' },
  },
  'lens-hall': {
    rank: 2, verdict: 'Different levels · conditional fit',
    tension: 'The slack review finds frequent reliance on firm-level indicators. A matching problem asks which subset can reach which resources. A surplus at firm level can coexist with a shortage for a team. The apparent disagreement disappears when the unit is stated.',
    judgment: 'The precise condition makes this useful. Six open shifts and six available people can conceal two shifts for which only one person qualifies. Training, negotiation and divisible work can change the set of feasible assignments.',
    query: 'resource redeployability organizational slack skill bottlenecks',
    source: { title: 'An integrative review and research agenda on organizational slack',
      locator: 'Introduction, limits of organizational-level metrics', url: 'https://link.springer.com/article/10.1007/s11301-025-00502-y' },
  },
  'lens-disconformity': {
    rank: 3, verdict: 'Different causes · useful distinction',
    tension: 'A study of a firm’s bulletins describes identity sustained through repeated omissions. Stratigraphy offers another distinction. A trace may never have formed, or a later event may have removed it. Both paths can leave a tidy sequence.',
    judgment: 'Especially useful for reading archives. Before inferring a deliberate silence, ask which documents were produced, which survived and which were selected for display. A missing stratum cannot establish anyone’s intention.',
    query: 'organizational identity structural omission archives selective retention',
    source: { title: 'Remembering to Forget in a Firm’s Rhetorical History',
      locator: 'Repository abstract, internal bulletins and structural omission', url: 'https://dash.harvard.edu/entities/publication/73120378-a5b9-6bd4-e053-0100007fdf3b' },
  },
  'word-memory': {
    rank: 4, verdict: 'Competing goals · explicit borrowing',
    tension: 'Organizational memory can preserve experience for later use. Kluge and Gronau draw on cognitive research to argue that removing retrieval cues can help retire routines. The practical prescriptions conflict when the same cue sustains expertise and an unwanted habit.',
    judgment: 'The borrowing is already documented. Separate preserving a record from making an old response easy to trigger. After a team removes a default from a form, the record may still be valuable. A material’s response to heat cannot explain a team’s reasons.',
    query: 'intentional forgetting retrieval cues organizational routines',
    source: { title: 'Kluge & Gronau · Intentional Forgetting in Organizations',
      locator: 'Abstract, retrieval cues and new routines', url: 'https://pmc.ncbi.nlm.nih.gov/articles/PMC5799275/' },
  },
  'word-slack': {
    rank: 5, verdict: 'Reject the tidal analogy',
    tension: 'Operations research confronts a real disagreement about whether spare resources are a useful buffer or wasteful spending. Holding desired output and reserves fixed helps isolate avoidable cost. Tidal slack describes a current near rest, with no such budget.',
    judgment: 'Keep the contrast in definitions and reject the proposed mechanism. A quiet work queue just before demand reverses supplies no evidence that resources can be reassigned. Check what is available to whom and for how long.',
    query: 'organizational slack useful wasteful spare capacity innovation buffers',
    source: { title: 'Distinguishing Useful and Wasteful Slack',
      locator: 'Abstract and section 1, cost comparison', url: 'https://pubsonline.informs.org/doi/10.1287/opre.2022.2415' },
  },
};

export function guideItems(mode: Mode, query: string, fieldId = 0) {
  const terms = tokens(query);
  const pool = mode === 'analogy' ? links.map(l => ({ card: l.a, pair: l as Link | undefined }))
    : cards.filter(c => mode === 'procedure' ? c.kind === 'procedure' : mode === 'concept' ? c.kind !== 'procedure' : true)
      .map(card => ({ card, pair: undefined as Link | undefined }));
  const index = (c: Card) => [c.term, c.tradition, ...fieldIds(c).map(fieldName), c.meaning, c.assumption, premise(c),
    c.distinction, c.transfer, ...c.keywords].join(' ');
  const items = pool.filter(({ card, pair }) => {
    if (fieldId && !fieldIds(card).includes(fieldId) && !(pair && fieldIds(pair.b).includes(fieldId))) return false;
    return matches(fold([index(card), transferNotes[card.id]?.tension, pair && [pair.relation, pair.terms, pair.common, index(pair.b)].join(' ')].join(' ')), terms);
  });
  if (mode === 'transfer') items.sort((a, b) => (transferNotes[a.card.id]?.rank || 99) - (transferNotes[b.card.id]?.rank || 99));
  if (mode === 'concept') items.sort((a, b) => Number(!!b.card.senses) - Number(!!a.card.senses));
  return items;
}

export function coverage(book: Fieldbook) {
  const fields = new Set(book.visits.map(v => v.fieldId).filter(Boolean));
  const saved = new Set<string>();
  for (const entry of book.entries) {
    if (entry.fieldId) fields.add(entry.fieldId);
    const card = getCard(entry.guideId);
    if (!card) continue;
    const pair = entry.kind === 'analogy' && links.find(l => l.a.id === card.id);
    for (const item of pair ? [card, pair.b] : [card]) {
      saved.add(item.id);
      if (!entry.fieldId) for (const id of fieldIds(item)) fields.add(id);
    }
  }
  return { fields, saved };
}

// Exhaust unseen cards before repeats. Prefer a field outside the project's
// saved history and outside the social sciences when the remaining pool allows.
export function surprise(book: Fieldbook, seen: Set<string>, current: string, random = Math.random) {
  const { fields: known, saved } = coverage(book);
  const fresh = cards.filter(c => !seen.has(c.id) && c.id !== current);
  const pool = fresh.length ? fresh : cards.filter(c => c.id !== current);
  const weight = (c: Card) => Number(!saved.has(c.id)) * 4 + Number(!known.has(c.fieldId)) * 2 +
    Number(fields.find(f => f.id === c.fieldId)?.domain !== 'Social Sciences');
  const best = Math.max(...pool.map(weight));
  const choices = pool.filter(c => weight(c) === best);
  return choices[Math.floor(random() * choices.length)];
}

export function labsQuestion(mode: DiscoveryMode, query: string) {
  const request: Record<DiscoveryMode, string> = {
    field: 'Which specialized distinctions do practitioners use, why did they arise and what can a newcomer overlook?',
    concept: 'Which technical meanings, units, mechanisms and methods of measurement differ across fields?',
    comparison: 'Which traditions give the same term different meanings and units of analysis?',
    procedure: 'How do practitioners evaluate competing explanations, handle exceptions and decide when evidence is sufficient?',
    assumption: 'Which assumptions about agency, causation, stability or measurement are contested, and on what evidence?',
    analogy: 'Which unrelated fields study the same relationship or constraint under different names, and where does the comparison break?',
    transfer: 'Which management studies already use this distinction or mechanism under other names? Separate direct borrowing from possible resemblance.',
  };
  return `${query.trim()}\n${request[mode]} Cite original disciplinary sources and precise passages. Separate established meaning, interpretation and tentative transfer. Stay with intellectual discovery.`;
}
