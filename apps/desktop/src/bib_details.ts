/** Volume, issue and pages the user entered in a reference's details. The app shell registers the lookup. */
export interface BibDetails {
  volume: string;
  issue: string;
  pages: string;
}

let lookup: (docId: string) => BibDetails | null = () => null;

export function setBibDetailsLookup(fn: (docId: string) => BibDetails | null): void {
  lookup = fn;
}

export function getBibDetails(docId: string): BibDetails | null {
  return lookup(docId);
}
