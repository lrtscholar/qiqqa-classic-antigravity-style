// Pure helpers for Equation Crop (unit-tested): turns text-layer or OCR text of a formula into a
// LaTeX draft the user then checks, and cleans LaTeX returned by a local formula model.

const SYMBOLS: Record<string, string> = {
  α: '\\alpha', β: '\\beta', γ: '\\gamma', δ: '\\delta', ε: '\\varepsilon', ζ: '\\zeta', η: '\\eta', θ: '\\theta',
  ι: '\\iota', κ: '\\kappa', λ: '\\lambda', μ: '\\mu', ν: '\\nu', ξ: '\\xi', π: '\\pi', ρ: '\\rho', σ: '\\sigma',
  τ: '\\tau', υ: '\\upsilon', φ: '\\phi', χ: '\\chi', ψ: '\\psi', ω: '\\omega', Γ: '\\Gamma', Δ: '\\Delta',
  Θ: '\\Theta', Λ: '\\Lambda', Ξ: '\\Xi', Π: '\\Pi', Σ: '\\Sigma', Φ: '\\Phi', Ψ: '\\Psi', Ω: '\\Omega',
  '≤': '\\le', '≥': '\\ge', '≠': '\\neq', '≈': '\\approx', '∼': '\\sim', '≡': '\\equiv', '×': '\\times',
  '·': '\\cdot', '÷': '\\div', '±': '\\pm', '∓': '\\mp', '∞': '\\infty', '∂': '\\partial', '∇': '\\nabla',
  '∑': '\\sum', '∏': '\\prod', '∫': '\\int', '√': '\\sqrt', '∈': '\\in', '∉': '\\notin', '⊂': '\\subset',
  '⊆': '\\subseteq', '∪': '\\cup', '∩': '\\cap', '→': '\\to', '←': '\\leftarrow', '⇒': '\\Rightarrow',
  '⇔': '\\Leftrightarrow', '∀': '\\forall', '∃': '\\exists', '−': '-', '′': "'", '…': '\\ldots',
};

const SUPER: Record<string, string> = { '⁰': '0', '¹': '1', '²': '2', '³': '3', '⁴': '4', '⁵': '5', '⁶': '6', '⁷': '7', '⁸': '8', '⁹': '9', '⁺': '+', '⁻': '-', 'ⁿ': 'n', 'ᵢ': 'i' };
const SUB: Record<string, string> = { '₀': '0', '₁': '1', '₂': '2', '₃': '3', '₄': '4', '₅': '5', '₆': '6', '₇': '7', '₈': '8', '₉': '9', '₊': '+', '₋': '-', 'ᵢ': 'i', 'ⱼ': 'j', 'ₜ': 't', 'ₙ': 'n' };

/** Best-effort LaTeX draft from plain formula text (Unicode symbols, super/subscripts, equation numbers). */
export function latexDraftFromText(raw: string): string {
  let s = raw.replace(/\s+/g, ' ').trim();
  // Drop a trailing equation number such as "(4)".
  s = s.replace(/\s*\(\s*\d{1,3}[a-z]?\s*\)\s*$/, '');
  s = s.replace(/[⁰¹²³⁴⁵⁶⁷⁸⁹⁺⁻ⁿ]+/g, (m) => `^{${[...m].map((c) => SUPER[c] ?? c).join('')}}`);
  s = s.replace(/[₀₁₂₃₄₅₆₇₈₉₊₋ᵢⱼₜₙ]+/g, (m) => `_{${[...m].map((c) => SUB[c] ?? c).join('')}}`);
  s = s.replace(/√\s*\(([^()]*)\)/g, '\\sqrt{$1}');
  s = [...s].map((c) => (SYMBOLS[c] ? `${SYMBOLS[c]} ` : c)).join('');
  // Common function names typed as plain text.
  s = s.replace(/\b(log|ln|exp|sin|cos|tan|max|min|lim|arg)\b(?!\{)/g, '\\$1');
  s = s.replace(/\\\\(log|ln|exp|sin|cos|tan|max|min|lim|arg)/g, '\\$1');
  return s.replace(/\s+/g, ' ').replace(/ ([_^])/g, '$1').trim();
}

/** Strips Markdown math fences and code fences a formula model may wrap around its LaTeX. */
export function cleanModelLatex(text: string): string {
  let s = text.trim();
  s = s.replace(/^```(?:latex|tex)?\s*/i, '').replace(/```$/, '').trim();
  s = s.replace(/^\$\$([\s\S]*)\$\$$/, '$1').replace(/^\\\[([\s\S]*)\\\]$/, '$1').replace(/^\$([\s\S]*)\$$/, '$1');
  return s.trim();
}
