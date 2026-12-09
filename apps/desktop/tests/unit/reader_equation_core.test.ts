import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cleanModelLatex, latexDraftFromText } from '../../src/reader_equation_core';

test('latexDraftFromText converts symbols, scripts and drops the equation number', () => {
  assert.equal(latexDraftFromText('y = α + β x² + ε   (4)'), 'y = \\alpha + \\beta x^{2} + \\varepsilon');
  assert.equal(latexDraftFromText('x₁₂ ≤ √(n)'), 'x_{12} \\le \\sqrt{n}');
  assert.equal(latexDraftFromText('log p − log q'), '\\log p - \\log q');
  assert.equal(latexDraftFromText('∑ wᵢ = 1'), '\\sum w_{i} = 1');
});

test('cleanModelLatex removes fences around model output', () => {
  assert.equal(cleanModelLatex('$$\\frac{a}{b}$$'), '\\frac{a}{b}');
  assert.equal(cleanModelLatex('```latex\nE=mc^2\n```'), 'E=mc^2');
  assert.equal(cleanModelLatex('\\[ x \\]'), 'x');
});
