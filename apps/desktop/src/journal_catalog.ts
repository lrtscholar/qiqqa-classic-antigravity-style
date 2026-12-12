// Journal Watch catalogue: research fields, ABDC/Nature/Science flagship journals, pool types and journal lookup.

export type JournalRankTier = 'ABDC A*' | 'ABDC A' | 'Nature/Science';

export type ResearchFieldId =
  | 'nature_science'
  | 'abdc_mgmt'
  | 'abdc_fin'
  | 'abdc_acct'
  | 'abdc_econ'
  | 'abdc_mktg'
  | 'abdc_is'
  | 'abdc_ops'
  | 'abdc_obhr'
  | 'abdc_ent_ib'
  // Legacy field aliases preserved for backward compatibility
  | 'cs_ai'
  | 'med_bio'
  | 'psych_edu'
  | 'econ_fin'
  | 'phys_chem'
  | 'soc_law'
  | 'info_bib';

export interface ResearchFieldDef {
  id: ResearchFieldId;
  label: string;
  shortLabel: string;
  forCode: string;
  description: string;
}

export interface PresetJournalDef {
  id: string;
  fieldId: ResearchFieldId;
  title: string;
  shortTitle: string;
  issn: string;
  publisher: string;
  rank: JournalRankTier;
}

export interface JournalWorkItemDto {
  doi: string;
  title: string;
  authors: string[];
  authors_display: string;
  year: number | null;
  published_date: string;
  venue: string;
  issns: string[];
  volume?: string | null;
  issue?: string | null;
  pages?: string | null;
  abstract_text: string;
  url: string;
  work_type: string;
  cited_by_count: number;
  citekey: string;
  bibtex: string;
  rank?: JournalRankTier;
  fieldId?: ResearchFieldId;
  downloadedAtMs?: number;
  syncSource?: 'seed-pool' | 'crossref-live' | 'rust-live' | 'openalex-live';
  /** Open-access copy reported by OpenAlex, when there is one. */
  oa_url?: string;
}

export interface SavedJournalAlert {
  id: string;
  label: string;
  kind: 'journal' | 'keyword' | 'view';
  issns: string[];
  query?: string;
  /** For kind 'view': the whole filter state, restored when the preset is opened. */
  view?: SavedPoolView;
  createdAtMs: number;
}

/** Every filter a saved view restores. */
export interface SavedPoolView {
  fieldId: string;
  issn: string;
  query: string;
  /** Preserve a preset and the user's query as two independent Boolean expressions. */
  withinQuery?: string;
  withinIssns?: string[];
  rankFilter: PoolRankFilter;
  statusFilter: PoolStatusFilter;
  yearMinFilter: number;
  minCitationsFilter: number;
  sortBy: PoolSortMode;
}

export type PoolSortMode = 'published' | 'is-referenced-by-count' | 'rank' | 'relevance';
export type PoolRankFilter = 'ALL' | 'ABDC A*' | 'ABDC A' | 'Nature/Science';
export type PoolStatusFilter = 'all' | 'unread' | 'starred' | 'in_library' | 'watched_authors';

export interface JournalAlertsPersistedState {
  /** Identifies a committed write across windows. */
  revision?: string;
  /** Explicit search changes invalidate older, device-local typing. */
  queryVersion?: string;
  withinQuery?: string;
  withinIssns?: string[];
  activeFieldId: ResearchFieldId | 'ALL_FIELDS' | 'saved_alerts';
  selectedJournalIssn: string;
  activeAlertId: string;
  rankFilter: PoolRankFilter;
  statusFilter: PoolStatusFilter;
  yearMinFilter: number; // 0 = all, 2025, 2026
  minCitationsFilter: number; // 0, 15, 40, 100
  searchQuery: string;
  sortBy: PoolSortMode;
  subView: 'stream' | 'directory' | 'digest' | 'feeds';
  subscribedFieldIds: ResearchFieldId[];
  savedAlerts: SavedJournalAlert[];
  watchedAuthors: string[];
  readDois: string[];
  starredDois: string[];
  dismissedDois: string[];
  localPool: JournalWorkItemDto[];
  lastPoolSyncMs: number;
  lastSyncAddedCount: number;
  lastSyncSource: 'seed-pool' | 'crossref-live' | 'rust-live' | 'openalex-live';
  cachedFeeds: Record<
    string,
    {
      fetchedAtMs: number;
      source: 'live-rust' | 'live-crossref' | 'offline-seed';
      items: JournalWorkItemDto[];
    }
  >;
}

export const RESEARCH_FIELDS: ResearchFieldDef[] = [
  {
    id: 'nature_science',
    label: 'Nature & Science Multidisciplinary Flagships',
    shortLabel: 'Nature & Science',
    forCode: 'Multidisciplinary',
    description: 'Nature, Science, Science Advances, Nature Human Behaviour, Nature Machine Intelligence',
  },
  {
    id: 'abdc_mgmt',
    label: 'Management & Strategy (ABDC A* & A)',
    shortLabel: 'Management & Strategy',
    forCode: 'FoR 3507',
    description: 'AMJ, AMR, ASQ, Strategic Management Journal, Management Science, Organization Science, JoM, JMS, LRP, BJM',
  },
  {
    id: 'abdc_fin',
    label: 'Finance & Banking (ABDC A* & A)',
    shortLabel: 'Finance',
    forCode: 'FoR 3502',
    description: 'Journal of Finance, JFE, Review of Financial Studies, JFQA, Review of Finance, JBF, JCF, Financial Management',
  },
  {
    id: 'abdc_acct',
    label: 'Accounting, Governance & Auditing (ABDC A* & A)',
    shortLabel: 'Accounting',
    forCode: 'FoR 3501',
    description: 'The Accounting Review, JAR, JAE, Contemporary Accounting Research, RAST, AOS, Auditing, JBFA',
  },
  {
    id: 'abdc_econ',
    label: 'Economics & Econometrics (ABDC A* & A)',
    shortLabel: 'Economics',
    forCode: 'FoR 3801',
    description: 'AER, QJE, JPE, Econometrica, REStud, REStat, Journal of Econometrics, JEP, Economic Journal',
  },
  {
    id: 'abdc_mktg',
    label: 'Marketing & Consumer Research (ABDC A* & A)',
    shortLabel: 'Marketing',
    forCode: 'FoR 3506',
    description: 'Journal of Marketing, JMR, Marketing Science, JCR, JAMS, IJRM, Journal of Retailing, JBR',
  },
  {
    id: 'abdc_is',
    label: 'Information Systems & Analytics (ABDC A* & A)',
    shortLabel: 'Info Systems (IS)',
    forCode: 'FoR 4609',
    description: 'MIS Quarterly, ISR, JMIS, JAIS, EJIS, ISJ, JSIS, Decision Support Systems, Information & Management',
  },
  {
    id: 'abdc_ops',
    label: 'Operations, Supply Chain & Decision Sciences (ABDC A* & A)',
    shortLabel: 'Operations & OR',
    forCode: 'FoR 3509',
    description: 'Operations Research, JOM, M&SOM, POM, EJOR, Supply Chain Management',
  },
  {
    id: 'abdc_obhr',
    label: 'OB, HR, Leadership & Applied Psychology (ABDC A* & A)',
    shortLabel: 'OB / HR / Psych',
    forCode: 'FoR 3505',
    description: 'Journal of Applied Psychology, Personnel Psychology, OBHDP, Leadership Quarterly, Human Relations, HRM, JOB',
  },
  {
    id: 'abdc_ent_ib',
    label: 'Entrepreneurship, Innovation & Intl Business (ABDC A* & A)',
    shortLabel: 'Entrep & IB',
    forCode: 'FoR 3507',
    description: 'JIBS, Journal of Business Venturing, ETP, Research Policy, Strategic Entrepreneurship Journal, JWB, SBE',
  },
];

// ABDC tiers follow the ABDC Journal Quality List 2022. ABDC published the 2025 list in March 2026
// (announcement: https://abdc.edu.au/2026/03/ ; review report dated 26 March 2026:
// https://abdc.edu.au/wp-content/uploads/2026/03/JQL-Review-2025-report-26.03.26.pdf). The UI says so and links there.
export const ABDC_EDITION_NOTE =
  'ABDC tiers from the 2022 Journal Quality List. ABDC released a 2025 list in March 2026 that changed some tiers; check the official list before relying on one.';
export const ABDC_2025_ANNOUNCEMENT_URL =
  'https://abdc.edu.au/wp-content/uploads/2026/03/JQL-Review-2025-report-26.03.26.pdf';
export const FLAGSHIP_JOURNALS: PresetJournalDef[] = [
  // 1. Nature & Science Multidisciplinary
  { id: 'nature', fieldId: 'nature_science', title: 'Nature', shortTitle: 'Nature', issn: '0028-0836', publisher: 'Springer Nature', rank: 'Nature/Science' },
  { id: 'science', fieldId: 'nature_science', title: 'Science', shortTitle: 'Science', issn: '0036-8075', publisher: 'AAAS', rank: 'Nature/Science' },
  { id: 'sci-adv', fieldId: 'nature_science', title: 'Science Advances', shortTitle: 'Sci. Adv.', issn: '2375-2548', publisher: 'AAAS', rank: 'Nature/Science' },
  { id: 'nat-hum-beh', fieldId: 'nature_science', title: 'Nature Human Behaviour', shortTitle: 'Nat. Hum. Behav.', issn: '2397-3374', publisher: 'Springer Nature', rank: 'Nature/Science' },
  { id: 'nat-mi', fieldId: 'nature_science', title: 'Nature Machine Intelligence', shortTitle: 'Nat. Mach. Intell.', issn: '2522-5839', publisher: 'Springer Nature', rank: 'Nature/Science' },
  { id: 'nat-clim', fieldId: 'nature_science', title: 'Nature Climate Change', shortTitle: 'Nat. Clim. Chang.', issn: '1758-678X', publisher: 'Springer Nature', rank: 'Nature/Science' },

  // 2. Management & Strategy (ABDC A* & A)
  { id: 'amj', fieldId: 'abdc_mgmt', title: 'Academy of Management Journal', shortTitle: 'AMJ', issn: '0001-4273', publisher: 'AOM', rank: 'ABDC A*' },
  { id: 'amr', fieldId: 'abdc_mgmt', title: 'Academy of Management Review', shortTitle: 'AMR', issn: '0363-7425', publisher: 'AOM', rank: 'ABDC A*' },
  { id: 'asq', fieldId: 'abdc_mgmt', title: 'Administrative Science Quarterly', shortTitle: 'ASQ', issn: '0001-8392', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'smj', fieldId: 'abdc_mgmt', title: 'Strategic Management Journal', shortTitle: 'SMJ', issn: '0143-2095', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'mgmt-sci', fieldId: 'abdc_mgmt', title: 'Management Science', shortTitle: 'Manage. Sci.', issn: '0025-1909', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'org-sci', fieldId: 'abdc_mgmt', title: 'Organization Science', shortTitle: 'Organ. Sci.', issn: '1047-7039', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'jom', fieldId: 'abdc_mgmt', title: 'Journal of Management', shortTitle: 'J. Manage.', issn: '0149-2063', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'jms', fieldId: 'abdc_mgmt', title: 'Journal of Management Studies', shortTitle: 'JMS', issn: '0022-2380', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'lrp', fieldId: 'abdc_mgmt', title: 'Long Range Planning', shortTitle: 'Long Range Plan.', issn: '0024-6301', publisher: 'Elsevier', rank: 'ABDC A' },
  { id: 'amp', fieldId: 'abdc_mgmt', title: 'Academy of Management Perspectives', shortTitle: 'AMP', issn: '1558-9080', publisher: 'AOM', rank: 'ABDC A' },
  { id: 'bjm', fieldId: 'abdc_mgmt', title: 'British Journal of Management', shortTitle: 'Br. J. Manage.', issn: '1045-3172', publisher: 'Wiley', rank: 'ABDC A' },

  // 3. Finance & Banking (ABDC A* & A)
  { id: 'jfin', fieldId: 'abdc_fin', title: 'The Journal of Finance', shortTitle: 'J. Finance', issn: '0022-1082', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'jfe', fieldId: 'abdc_fin', title: 'Journal of Financial Economics', shortTitle: 'JFE', issn: '0304-405X', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'rfs', fieldId: 'abdc_fin', title: 'Review of Financial Studies', shortTitle: 'Rev. Financ. Stud.', issn: '0893-9454', publisher: 'Oxford', rank: 'ABDC A*' },
  { id: 'jfqa', fieldId: 'abdc_fin', title: 'Journal of Financial and Quantitative Analysis', shortTitle: 'JFQA', issn: '0022-1090', publisher: 'Cambridge', rank: 'ABDC A*' },
  { id: 'rof', fieldId: 'abdc_fin', title: 'Review of Finance', shortTitle: 'Rev. Finance', issn: '1572-3097', publisher: 'Oxford', rank: 'ABDC A*' },
  { id: 'jbf', fieldId: 'abdc_fin', title: 'Journal of Banking & Finance', shortTitle: 'J. Bank. Financ.', issn: '0378-4266', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'jcf', fieldId: 'abdc_fin', title: 'Journal of Corporate Finance', shortTitle: 'J. Corp. Financ.', issn: '0929-1199', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'fin-mgmt', fieldId: 'abdc_fin', title: 'Financial Management', shortTitle: 'Financ. Manage.', issn: '0046-3892', publisher: 'Wiley', rank: 'ABDC A' },

  // 4. Accounting (ABDC A* & A)
  { id: 'tar', fieldId: 'abdc_acct', title: 'The Accounting Review', shortTitle: 'Account. Rev.', issn: '0001-4826', publisher: 'AAA', rank: 'ABDC A*' },
  { id: 'jar', fieldId: 'abdc_acct', title: 'Journal of Accounting Research', shortTitle: 'JAR', issn: '0021-8456', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'jae', fieldId: 'abdc_acct', title: 'Journal of Accounting and Economics', shortTitle: 'JAE', issn: '0165-4101', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'car', fieldId: 'abdc_acct', title: 'Contemporary Accounting Research', shortTitle: 'Contemp. Account. Res.', issn: '0823-9150', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'rast', fieldId: 'abdc_acct', title: 'Review of Accounting Studies', shortTitle: 'Rev. Account. Stud.', issn: '1380-6653', publisher: 'Springer', rank: 'ABDC A*' },
  { id: 'aos', fieldId: 'abdc_acct', title: 'Accounting, Organizations and Society', shortTitle: 'Account. Organ. Soc.', issn: '0361-3682', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'auditing', fieldId: 'abdc_acct', title: 'Auditing: A Journal of Practice & Theory', shortTitle: 'Auditing', issn: '0278-0380', publisher: 'AAA', rank: 'ABDC A' },
  { id: 'jbfa', fieldId: 'abdc_acct', title: 'Journal of Business Finance & Accounting', shortTitle: 'JBFA', issn: '0306-686X', publisher: 'Wiley', rank: 'ABDC A' },

  // 5. Economics & Econometrics (ABDC A* & A)
  { id: 'aer', fieldId: 'abdc_econ', title: 'American Economic Review', shortTitle: 'AER', issn: '0002-8282', publisher: 'AEA', rank: 'ABDC A*' },
  { id: 'qje', fieldId: 'abdc_econ', title: 'The Quarterly Journal of Economics', shortTitle: 'QJE', issn: '0033-5533', publisher: 'Oxford', rank: 'ABDC A*' },
  { id: 'jpe', fieldId: 'abdc_econ', title: 'Journal of Political Economy', shortTitle: 'JPE', issn: '0022-3808', publisher: 'Chicago', rank: 'ABDC A*' },
  { id: 'ecta', fieldId: 'abdc_econ', title: 'Econometrica', shortTitle: 'Econometrica', issn: '0012-9682', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'restud', fieldId: 'abdc_econ', title: 'Review of Economic Studies', shortTitle: 'REStud', issn: '0034-6527', publisher: 'Oxford', rank: 'ABDC A*' },
  { id: 'restat', fieldId: 'abdc_econ', title: 'The Review of Economics and Statistics', shortTitle: 'REStat', issn: '0034-6535', publisher: 'MIT Press', rank: 'ABDC A*' },
  { id: 'jecon', fieldId: 'abdc_econ', title: 'Journal of Econometrics', shortTitle: 'J. Econom.', issn: '0304-4076', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'jep', fieldId: 'abdc_econ', title: 'Journal of Economic Perspectives', shortTitle: 'JEP', issn: '0895-3309', publisher: 'AEA', rank: 'ABDC A*' },
  { id: 'ej', fieldId: 'abdc_econ', title: 'The Economic Journal', shortTitle: 'Econ. J.', issn: '0013-0133', publisher: 'Oxford', rank: 'ABDC A*' },

  // 6. Marketing & Consumer Research (ABDC A* & A)
  { id: 'jm', fieldId: 'abdc_mktg', title: 'Journal of Marketing', shortTitle: 'J. Mark.', issn: '0022-2429', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'jmr', fieldId: 'abdc_mktg', title: 'Journal of Marketing Research', shortTitle: 'JMR', issn: '0022-2437', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'mktg-sci', fieldId: 'abdc_mktg', title: 'Marketing Science', shortTitle: 'Mark. Sci.', issn: '0732-2399', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'jcr', fieldId: 'abdc_mktg', title: 'Journal of Consumer Research', shortTitle: 'JCR', issn: '0093-5301', publisher: 'Oxford', rank: 'ABDC A*' },
  { id: 'jams', fieldId: 'abdc_mktg', title: 'Journal of the Academy of Marketing Science', shortTitle: 'JAMS', issn: '0092-0703', publisher: 'Springer', rank: 'ABDC A*' },
  { id: 'ijrm', fieldId: 'abdc_mktg', title: 'International Journal of Research in Marketing', shortTitle: 'IJRM', issn: '0167-8116', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'jret', fieldId: 'abdc_mktg', title: 'Journal of Retailing', shortTitle: 'J. Retail.', issn: '0022-4359', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'jbr', fieldId: 'abdc_mktg', title: 'Journal of Business Research', shortTitle: 'J. Bus. Res.', issn: '0148-2963', publisher: 'Elsevier', rank: 'ABDC A' },

  // 7. Information Systems & Analytics (ABDC A* & A)
  { id: 'misq', fieldId: 'abdc_is', title: 'MIS Quarterly', shortTitle: 'MIS Q.', issn: '0276-7783', publisher: 'MISRC', rank: 'ABDC A*' },
  { id: 'isr', fieldId: 'abdc_is', title: 'Information Systems Research', shortTitle: 'Inf. Syst. Res.', issn: '1047-7047', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'jmis', fieldId: 'abdc_is', title: 'Journal of Management Information Systems', shortTitle: 'JMIS', issn: '0742-1222', publisher: 'Taylor & Francis', rank: 'ABDC A*' },
  { id: 'jais', fieldId: 'abdc_is', title: 'Journal of the Association for Information Systems', shortTitle: 'JAIS', issn: '1536-9323', publisher: 'AIS', rank: 'ABDC A*' },
  { id: 'ejis', fieldId: 'abdc_is', title: 'European Journal of Information Systems', shortTitle: 'EJIS', issn: '0960-085X', publisher: 'Taylor & Francis', rank: 'ABDC A*' },
  { id: 'isj', fieldId: 'abdc_is', title: 'Information Systems Journal', shortTitle: 'Inf. Syst. J.', issn: '1350-1917', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'dss', fieldId: 'abdc_is', title: 'Decision Support Systems', shortTitle: 'Decis. Support Syst.', issn: '0167-9236', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'inf-mgmt', fieldId: 'abdc_is', title: 'Information & Management', shortTitle: 'Inf. Manage.', issn: '0378-7206', publisher: 'Elsevier', rank: 'ABDC A*' },

  // 8. Operations, Supply Chain & Decision Sciences (ABDC A* & A)
  { id: 'ops-res', fieldId: 'abdc_ops', title: 'Operations Research', shortTitle: 'Oper. Res.', issn: '0030-364X', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'jom-ops', fieldId: 'abdc_ops', title: 'Journal of Operations Management', shortTitle: 'J. Oper. Manage.', issn: '0272-6963', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'msom', fieldId: 'abdc_ops', title: 'Manufacturing & Service Operations Management', shortTitle: 'M&SOM', issn: '1523-4614', publisher: 'INFORMS', rank: 'ABDC A*' },
  { id: 'pom', fieldId: 'abdc_ops', title: 'Production and Operations Management', shortTitle: 'Prod. Oper. Manag.', issn: '1059-1478', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'ejor', fieldId: 'abdc_ops', title: 'European Journal of Operational Research', shortTitle: 'EJOR', issn: '0377-2217', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'scm-ij', fieldId: 'abdc_ops', title: 'Supply Chain Management: An International Journal', shortTitle: 'Supply Chain Manag.', issn: '1359-8546', publisher: 'Emerald', rank: 'ABDC A' },

  // 9. OB, HR, Leadership & Applied Psychology (ABDC A* & A)
  { id: 'jap', fieldId: 'abdc_obhr', title: 'Journal of Applied Psychology', shortTitle: 'J. Appl. Psychol.', issn: '0021-9010', publisher: 'APA', rank: 'ABDC A*' },
  { id: 'ppsych', fieldId: 'abdc_obhr', title: 'Personnel Psychology', shortTitle: 'Pers. Psychol.', issn: '0031-5826', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'obhdp', fieldId: 'abdc_obhr', title: 'Organizational Behavior and Human Decision Processes', shortTitle: 'OBHDP', issn: '0749-5978', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'lq', fieldId: 'abdc_obhr', title: 'The Leadership Quarterly', shortTitle: 'Leadersh. Q.', issn: '1048-9843', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'hum-rel', fieldId: 'abdc_obhr', title: 'Human Relations', shortTitle: 'Hum. Relat.', issn: '0018-7267', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'hrm', fieldId: 'abdc_obhr', title: 'Human Resource Management', shortTitle: 'Hum. Resour. Manage.', issn: '0090-4848', publisher: 'Wiley', rank: 'ABDC A*' },
  { id: 'job', fieldId: 'abdc_obhr', title: 'Journal of Organizational Behavior', shortTitle: 'J. Organ. Behav.', issn: '0894-3796', publisher: 'Wiley', rank: 'ABDC A*' },

  // 10. Entrepreneurship, Innovation & International Business (ABDC A* & A)
  { id: 'jibs', fieldId: 'abdc_ent_ib', title: 'Journal of International Business Studies', shortTitle: 'JIBS', issn: '0047-2506', publisher: 'Springer', rank: 'ABDC A*' },
  { id: 'jbv', fieldId: 'abdc_ent_ib', title: 'Journal of Business Venturing', shortTitle: 'J. Bus. Venturing', issn: '0883-9026', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'etp', fieldId: 'abdc_ent_ib', title: 'Entrepreneurship Theory and Practice', shortTitle: 'Entrep. Theory Pract.', issn: '1042-2587', publisher: 'SAGE', rank: 'ABDC A*' },
  { id: 'res-pol', fieldId: 'abdc_ent_ib', title: 'Research Policy', shortTitle: 'Res. Policy', issn: '0048-7333', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'sej', fieldId: 'abdc_ent_ib', title: 'Strategic Entrepreneurship Journal', shortTitle: 'Strateg. Entrep. J.', issn: '1932-4391', publisher: 'Wiley', rank: 'ABDC A' },
  { id: 'jwb', fieldId: 'abdc_ent_ib', title: 'Journal of World Business', shortTitle: 'J. World Bus.', issn: '1090-9516', publisher: 'Elsevier', rank: 'ABDC A*' },
  { id: 'sbe', fieldId: 'abdc_ent_ib', title: 'Small Business Economics', shortTitle: 'Small Bus. Econ.', issn: '0921-898X', publisher: 'Springer', rank: 'ABDC A' },
];

const JOURNAL_BY_ISSN = new Map<string, PresetJournalDef>();
const JOURNAL_BY_TITLE_LOWER = new Map<string, PresetJournalDef>();
for (const j of FLAGSHIP_JOURNALS) {
  JOURNAL_BY_ISSN.set(j.issn.toUpperCase(), j);
  JOURNAL_BY_TITLE_LOWER.set(j.title.toLowerCase(), j);
  JOURNAL_BY_TITLE_LOWER.set(j.shortTitle.toLowerCase(), j);
}

export function lookupCatalogJournal(issns: string[], venue?: string): PresetJournalDef | undefined {
  for (const raw of issns) {
    const hit = JOURNAL_BY_ISSN.get(raw.trim().toUpperCase());
    if (hit) return hit;
  }
  if (venue) {
    const v = venue.trim().toLowerCase();
    const direct = JOURNAL_BY_TITLE_LOWER.get(v);
    if (direct) return direct;
    for (const j of FLAGSHIP_JOURNALS) {
      if (v.includes(j.title.toLowerCase()) || j.title.toLowerCase().includes(v)) return j;
    }
  }
  return undefined;
}
