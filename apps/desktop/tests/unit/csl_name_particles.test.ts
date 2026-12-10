import assert from 'node:assert/strict';
import { test } from 'node:test';
import { creatorsOf, splitNameParticles, withNameParticles, type CslItem } from '../../src/csl_item.ts';

test('leading lowercase particles of a family name become the non-dropping particle', () => {
  assert.deepEqual(splitNameParticles({ family: 'van der Berg', given: 'Anna' }), {
    family: 'Berg',
    given: 'Anna',
    'non-dropping-particle': 'van der',
  });
  for (const [whole, particle, rest] of [
    ['de Gaulle', 'de', 'Gaulle'],
    ['von Neumann', 'von', 'Neumann'],
    ['da Silva', 'da', 'Silva'],
    ['di Maggio', 'di', 'Maggio'],
    ['le Carré', 'le', 'Carré'],
    ['la Fontaine', 'la', 'Fontaine'],
    ['du Bois', 'du', 'Bois'],
    ['van Gogh', 'van', 'Gogh'],
    ['ten Brink', 'ten', 'Brink'],
    ['ter Horst', 'ter', 'Horst'],
  ]) {
    const n = splitNameParticles({ family: whole, given: 'X' });
    assert.equal(n['non-dropping-particle'], particle, whole);
    assert.equal(n.family, rest, whole);
  }
});

test('trailing particles of a given name become the dropping particle', () => {
  assert.deepEqual(splitNameParticles({ family: 'Beethoven', given: 'Ludwig van' }), {
    family: 'Beethoven',
    given: 'Ludwig',
    'dropping-particle': 'van',
  });
});

test('capitalised, apostrophe, particle-only and structured names stay as entered', () => {
  for (const n of [
    { family: 'Van Gogh', given: 'Vincent' },
    { family: 'De Gaulle', given: 'Charles' },
    { family: "d'Alembert", given: 'Jean' },
    { family: 'van', given: 'X' },
    { family: 'bell hooks' },
    { family: 'Smith', given: 'Jane' },
    { literal: 'van der Valk Group' },
    { family: 'van Dijk', given: 'Jan', 'parse-names': false },
    { family: 'Gaulle', given: 'Charles', 'non-dropping-particle': 'de' },
  ]) {
    assert.deepEqual(splitNameParticles(n), n);
  }
});

test('items get particles split in every name role, other fields untouched', () => {
  const item = {
    id: 'x',
    type: 'book',
    title: 'van der Berg on particles',
    author: [{ family: 'van der Berg', given: 'Anna' }],
    editor: [{ family: 'de Gaulle', given: 'Charles' }],
  };
  const out = withNameParticles(item);
  assert.equal(out.title, item.title);
  assert.deepEqual(out.author, [{ family: 'Berg', given: 'Anna', 'non-dropping-particle': 'van der' }]);
  assert.deepEqual(out.editor, [{ family: 'Gaulle', given: 'Charles', 'non-dropping-particle': 'de' }]);
  // The input is not changed.
  assert.equal(item.author[0].family, 'van der Berg');
});

test('structured particles from imported CSL-JSON are kept when read into creators', () => {
  const item = {
    type: 'book',
    author: [
      { family: 'Berg', given: 'Anna', 'non-dropping-particle': 'van der' },
      { family: 'Beethoven', given: 'Ludwig', 'dropping-particle': 'van' },
    ],
  } as unknown as CslItem;
  const names = creatorsOf(item).map((c) => [c.family, c.given]);
  assert.deepEqual(names, [
    ['van der Berg', 'Anna'],
    ['Beethoven', 'Ludwig van'],
  ]);
});
