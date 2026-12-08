// Anki's "type in the answer": compares what the learner typed with the expected answer, character
// by character (longest common subsequence), like Anki's typed-answer diff. Pure, unit-tested.

export interface TypedDiffPart {
  kind: 'ok' | 'wrong' | 'missing';
  text: string;
}

/** Plain text of a card back: first non-empty line, Markdown, HTML, cloze and math markers removed. */
export function expectedAnswerText(back: string): string {
  const line =
    back
      .replace(/<[^>]+>/g, ' ')
      .split(/\r?\n/)
      .map((l) => l.trim())
      .find((l) => l.length > 0) ?? '';
  return line
    .replace(/\{\{c\d+::([^}:]+)(?:::[^}]*)?\}\}/g, '$1')
    .replace(/\*\*([^*]+)\*\*/g, '$1')
    .replace(/\*([^*]+)\*/g, '$1')
    .replace(/`([^`]+)`/g, '$1')
    .replace(/^#+\s+/, '')
    .replace(/^[-*]\s+/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

const norm = (s: string) => s.normalize('NFC').replace(/\s+/g, ' ').trim();

export function typedAnswerIsCorrect(typed: string, expected: string): boolean {
  return norm(typed).toLowerCase() === norm(expected).toLowerCase();
}

/**
 * Parts of the comparison: `ok` characters match, `wrong` ones were typed but are not in the
 * answer, `missing` ones are in the answer but were not typed. Case-insensitive.
 */
export function diffTypedAnswer(typed: string, expected: string): TypedDiffPart[] {
  const a = norm(typed);
  const b = norm(expected);
  const al = a.toLowerCase();
  const bl = b.toLowerCase();
  const n = a.length;
  const m = b.length;
  const dp: number[][] = Array.from({ length: n + 1 }, () => new Array<number>(m + 1).fill(0));
  for (let i = n - 1; i >= 0; i--) {
    for (let j = m - 1; j >= 0; j--) {
      dp[i][j] = al[i] === bl[j] ? dp[i + 1][j + 1] + 1 : Math.max(dp[i + 1][j], dp[i][j + 1]);
    }
  }
  const parts: TypedDiffPart[] = [];
  const push = (kind: TypedDiffPart['kind'], ch: string) => {
    const last = parts[parts.length - 1];
    if (last && last.kind === kind) last.text += ch;
    else parts.push({ kind, text: ch });
  };
  let i = 0;
  let j = 0;
  while (i < n && j < m) {
    if (al[i] === bl[j]) {
      push('ok', b[j]);
      i++;
      j++;
    } else if (dp[i + 1][j] >= dp[i][j + 1]) {
      push('wrong', a[i++]);
    } else {
      push('missing', b[j++]);
    }
  }
  while (i < n) push('wrong', a[i++]);
  while (j < m) push('missing', b[j++]);
  return parts;
}
