// The one way to build a https://doi.org/ link from a stored DOI.

/**
 * Returns `https://doi.org/<doi>` with each path segment percent-encoded, so a DOI holding
 * `?`, `#`, spaces or quotes cannot change the URL. A leading doi.org prefix is dropped first.
 * Empty input gives ''.
 */
export function doiUrl(doi: string | null | undefined): string {
  const bare = String(doi ?? '')
    .trim()
    .replace(/^(?:https?:\/\/)?(?:dx\.)?doi\.org\//i, '')
    .replace(/^doi:\s*/i, '');
  if (!bare) return '';
  return `https://doi.org/${bare.split('/').map(encodeURIComponent).join('/')}`;
}
