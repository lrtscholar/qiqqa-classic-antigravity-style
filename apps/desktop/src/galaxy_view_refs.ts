// Citation Galaxy: the "Fetch reference lists" control and the related-work search, which uses
// OpenAlex references and citations for seeds with a DOI and a Crossref keyword search otherwise.

import type { DocRecord } from './bridge';
import { fetchReferenceLists, referenceCoverage, snowballViaOpenAlex } from './citation_refs';
import { chaseSnowballAndCrossrefWorks, type DiscoveredSnowballWork } from './galaxy_engine';

export function appendReferenceListsButton(bar: HTMLElement, docs: DocRecord[], toast: (m: string) => void, rerender: () => void): void {
  const cov = referenceCoverage(docs);
  const btn = document.createElement('button');
  btn.className = 's3g-btn';
  btn.id = 's3g-fetch-refs';
  btn.textContent = `Reference lists ${cov.withRefs}/${cov.withDoi}`;
  btn.title =
    cov.withDoi === 0
      ? 'No paper here has a DOI yet. Use Find in a record’s Properties to look DOIs up.'
      : `Fetch the reference lists of the ${cov.withDoi} papers with a DOI from OpenAlex, so citation links and coupling come from real bibliographies. ${cov.withRefs} already fetched.`;
  btn.disabled = cov.withDoi === 0;
  btn.addEventListener('click', async () => {
    btn.disabled = true;
    btn.textContent = 'Fetching reference lists…';
    const rep = await fetchReferenceLists(docs, true);
    const after = referenceCoverage(docs);
    toast(
      rep.error
        ? `OpenAlex could not be reached (${rep.error}). ${after.withRefs} of ${after.withDoi} papers have reference lists.`
        : rep.asked === 0
          ? `All ${after.withRefs} reference lists are already here.`
          : `Fetched ${rep.found} reference list${rep.found === 1 ? '' : 's'}${rep.unknown ? `; OpenAlex does not know ${rep.unknown} DOI${rep.unknown === 1 ? '' : 's'}` : ''}. Citation links now follow the papers’ bibliographies.` +
            (rep.notSaved ? ' They could not be saved on this computer, so they last only until you reload.' : '')
    );
    rerender();
  });
  bar.querySelector('.s3g-pill-group')?.after(btn);
}

export async function findRelatedWork(seeds: DocRecord[], library: DocRecord[]): Promise<{ works: DiscoveredSnowballWork[]; message: string }> {
  if (seeds.some((s) => s.doi)) {
    const r = await snowballViaOpenAlex(seeds, library);
    if (r.hits.length) {
      const works = r.hits.slice(0, 40).map<DiscoveredSnowballWork>((h) => ({
        id: `oa-${h.openAlexId}`,
        title: h.work.title,
        authors_display: h.work.authors.join('; '),
        year: h.work.year,
        venue: h.work.venue,
        doi: h.work.doi || null,
        abstract_text: h.work.abstract,
        source: 'OpenAlex references and citations',
        seedOverlapCount: h.citedBySeeds + h.citesSeeds,
      }));
      const noDoi = seeds.length - r.seedsUsed;
      return {
        works,
        message: `Found ${works.length} works the ${r.seedsUsed} seed paper${r.seedsUsed === 1 ? '' : 's'} cite or are cited by (OpenAlex)${noDoi ? `; ${noDoi} seed${noDoi === 1 ? ' has' : 's have'} no known DOI` : ''}.${r.partial ? ` Only part of the picture: OpenAlex failed for the ${r.partial}.` : ''}`,
      };
    }
    if (r.error && seeds.every((s) => s.doi)) return { works: [], message: `No results: ${r.error}.` };
  }
  const found = await chaseSnowballAndCrossrefWorks(seeds, library);
  return {
    works: found.works,
    message: found.error
      ? `No results: ${found.error}`
      : `Crossref keyword search returned ${found.works.length} work${found.works.length === 1 ? '' : 's'} not yet in your library for "${found.query}" (suggestions, not citations).`,
  };
}
