import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatInTextAuthors, formatReferenceAuthors, inferBibType, initials, parseAuthors } from '../../src/citation_format';

const ye = parseAuthors('Ye, Jarrett; Su, Jingyong; Cao, Yilong');
const vds = parseAuthors('van de Schoot, Rens; de Bruin, Jonathan; Schram, Raoul');

test('parses semicolon, "and" and natural-order author lists', () => {
  assert.deepEqual(ye[0], { family: 'Ye', given: 'Jarrett' });
  assert.equal(vds[0].family, 'van de Schoot');
  assert.deepEqual(parseAuthors('Wesley M. Cohen and Daniel A. Levinthal')[1], { family: 'Levinthal', given: 'Daniel A.' });
  assert.deepEqual(parseAuthors('Ludwig van Beethoven')[0], { family: 'van Beethoven', given: 'Ludwig' });
  assert.deepEqual(parseAuthors('Tufte, Edward R.'), [{ family: 'Tufte', given: 'Edward R.' }]);
  assert.deepEqual(parseAuthors(''), []);
});

test('initials handle middle names and hyphens', () => {
  assert.equal(initials('Edward R.'), 'E. R.');
  assert.equal(initials('Jean-Paul'), 'J.-P.');
});

test('APA 7 reference authors use initials, commas and an ampersand', () => {
  assert.equal(formatReferenceAuthors(ye, 'apa7'), 'Ye, J., Su, J., & Cao, Y.');
  assert.equal(formatReferenceAuthors(parseAuthors('Tufte, Edward R.'), 'apa7'), 'Tufte, E. R.');
  const many = parseAuthors(Array.from({ length: 22 }, (_, i) => `Author${i}, A`).join('; '));
  const s = formatReferenceAuthors(many, 'apa7');
  assert.ok(s.includes('Author18, A., …, Author21, A.'), s);
  assert.ok(!s.includes('Author19,'), 'APA 7 lists the first 19, then the last author');
});

test('other styles follow their own author rules', () => {
  assert.equal(formatReferenceAuthors(ye, 'ieee'), 'J. Ye, J. Su, and Y. Cao');
  assert.equal(formatReferenceAuthors(ye, 'chicago'), 'Ye, Jarrett, Jingyong Su, and Yilong Cao');
  assert.equal(formatReferenceAuthors(ye, 'nature'), 'Ye, J., Su, J. & Cao, Y.');
  assert.equal(formatReferenceAuthors(ye, 'harvard'), 'Ye, J., Su, J. and Cao, Y.');
});

test('in-text authors: one, two, then et al.', () => {
  assert.equal(formatInTextAuthors(ye.slice(0, 1)), 'Ye');
  assert.equal(formatInTextAuthors(ye.slice(0, 2)), 'Ye & Su');
  assert.equal(formatInTextAuthors(ye.slice(0, 2), 'and'), 'Ye and Su');
  assert.equal(formatInTextAuthors(vds), 'van de Schoot et al.');
});

test('BibTeX entry types follow the venue', () => {
  assert.equal(inferBibType('Proceedings of the 28th ACM SIGKDD Conference on Knowledge Discovery and Data Mining', 'pdf'), 'inproceedings');
  assert.equal(inferBibType('arXiv preprint arXiv:2504.10258', 'pdf'), 'misc');
  assert.equal(inferBibType('Self-published (2nd ed.)', 'vanilla'), 'book');
  assert.equal(inferBibType('Nature Human Behaviour', 'pdf'), 'article');
});

test('journals named "Proceedings …" are articles, not conference papers', () => {
  assert.equal(inferBibType('Proceedings of the National Academy of Sciences', 'pdf'), 'article');
  assert.equal(inferBibType('Proceedings of the Royal Society B: Biological Sciences', 'pdf'), 'article');
  assert.equal(inferBibType('Proceedings of the IEEE', 'pdf'), 'article');
  assert.equal(inferBibType('Proceedings of the Annual Meeting of the ACL', 'pdf'), 'inproceedings');
});

test('APA-style author lists with initials are parsed into people', () => {
  assert.deepEqual(parseAuthors('Cohen, W. M., & Levinthal, D. A.'), [
    { family: 'Cohen', given: 'W. M.' },
    { family: 'Levinthal', given: 'D. A.' },
  ]);
  assert.deepEqual(parseAuthors('Ye, Jarrett; Su, Jingyong'), [
    { family: 'Ye', given: 'Jarrett' },
    { family: 'Su', given: 'Jingyong' },
  ]);
});

test('APA titles are put in sentence case without breaking acronyms', async () => {
  const { toSentenceCase } = await import('../../src/citation_format');
  assert.equal(
    toSentenceCase('An Open Source Machine Learning Framework for Efficient and Transparent Systematic Reviews'),
    'An open source machine learning framework for efficient and transparent systematic reviews'
  );
  assert.equal(
    toSentenceCase('XY-Cut++: Advanced Layout Ordering via Hierarchical Mask Mechanism on a Novel Benchmark'),
    'XY-Cut++: Advanced layout ordering via hierarchical mask mechanism on a novel benchmark'
  );
  assert.equal(toSentenceCase('Learning from ASReview Data'), 'Learning from ASReview data');
});
