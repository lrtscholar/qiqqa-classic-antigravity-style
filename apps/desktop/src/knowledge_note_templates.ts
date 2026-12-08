// Vault note templates (literature, permanent, meeting and more).

import type { DocRecord } from './bridge';
import type { VaultNote } from './knowledge_types';
import { todayIsoDate, uid } from './knowledge_util';

// --- Note Templates ---

export function buildObsidianNoteFromTemplate(
  templateKind: 'zettel' | 'lit' | 'moc' | 'protocol' | 'daily',
  docs: DocRecord[],
  dateOverride?: string
): VaultNote {
  const nowIso = new Date().toISOString();
  const dateStr = dateOverride || todayIsoDate();

  if (templateKind === 'daily') {
    const activePapers = docs
      .slice(0, 5)
      .map((d) => `- [[@${d.citekey || d.id.slice(0, 8)}]] — *${d.title}* (${d.reading_stage})`)
      .join('\n');
    return {
      id: `note-daily-${dateStr}`,
      title: `Lab Log ${dateStr}`,
      folder: '40 Daily Lab Logs',
      pinned: false,
      frontmatter: {
        tags: ['daily-log', 'lab-notebook'],
        aliases: [`${dateStr} Lab Log`],
        status: 'log',
        citekey: '',
      },
      body: `# Daily Research Lab Log — ${dateStr}

> [!tip] Research Agenda (${dateStr})
> Capture hypotheses, empirical observations, and synthesis connections.

## 1. Active Reading & Paper Backlinks
${activePapers || '- Open a paper in Library to link `@citekey` reading progress automatically.'}

## 2. Lab Bench & Writing Tasks
- [ ] Formulate 1 permanent atomic claim in \`20 Permanent Zettels\`
- [ ] Review due FSRS-6 flashcards in Anki Studio

## 3. Vault Activity Snapshot
\`\`\`dataview
LIST
FROM ""
WHERE status != "log"
SORT updatedAt DESC
LIMIT 5
\`\`\`
`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'moc') {
    return {
      id: uid('moc'),
      title: `MOC — New Research Topic (${dateStr})`,
      folder: '30 MOCs & Outlines',
      pinned: false,
      frontmatter: {
        tags: ['moc', 'synthesis'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Map of Content — Topic Synthesis\n\n> [!note] Scope & Core Question\n> Define the structural boundary of this research cluster.\n\n## Core Claims\n- [[Zettel 20a — Identification vs Estimation]]\n\n## Live Topic Table\n\`\`\`dataview\nTABLE status, folder, citekey\nFROM ""\nSORT updatedAt DESC\nLIMIT 10\n\`\`\`\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'protocol') {
    return {
      id: uid('proto'),
      title: `Protocol — Empirical Specification (${dateStr})`,
      folder: '20 Permanent Zettels',
      pinned: false,
      frontmatter: {
        tags: ['protocol', 'methodology', 'reproducibility'],
        aliases: [],
        status: 'budding',
        citekey: '',
      },
      body: `# Empirical Specification & Identification Protocol\n\n> [!claim] Target Estimand\n> $$\\theta_0 = \\mathbb{E}[Y(1) - Y(0)]$$\n\n> [!warning] Threats to Validity\n> - Selection on unobservables\n> - Small-cluster finite-sample bias\n\n## Pre-Analysis Checklist\n- [ ] Verify covariate balance table\n- [ ] Lock random seed and archive hash\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  if (templateKind === 'lit') {
    return {
      id: uid('lit'),
      title: `LitNote — New Paper Synthesis (${dateStr})`,
      folder: '10 Literature Notes',
      pinned: false,
      frontmatter: {
        tags: ['literature-note'],
        aliases: [],
        status: 'literature',
        citekey: '',
      },
      body: `# Literature Note\n\n> [!evidence] Central Empirical Result\n> Summarize primary quantitative finding with page anchor.\n\n## Methodological Critique\n- Strengths:\n- Limitations:\n`,
      createdAt: nowIso,
      updatedAt: nowIso,
    };
  }

  return {
    id: uid('zettel'),
    title: `Zettel — Atomic Claim (${new Date().toTimeString().slice(0, 5)})`,
    folder: '20 Permanent Zettels',
    pinned: false,
    frontmatter: {
      tags: ['zettel', 'claim'],
      aliases: [],
      status: 'seedling',
      citekey: '',
    },
    body: `# State One Self-Contained Scholarly Claim\n\n> [!claim] Core Proposition\n> Articulate the mechanism in your own words so it stands independently.\n\nSupporting equation or formal relation:\n$$y_i = \\alpha + \\beta x_i + \\varepsilon_i$$\n\nConnected notes: [[MOC — Scholarly Synthesis & Causal Inference]]\n`,
    createdAt: nowIso,
    updatedAt: nowIso,
  };
}
