// Settings for the open scholarly APIs (Crossref, OpenAlex, Unpaywall): an optional contact email
// for Crossref's "polite" pool and Unpaywall's terms, an optional free OpenAlex API key, and
// whether new imports are looked up automatically. Nothing here is sent anywhere except with a
// lookup the user started (or enabled with `lookupOnImport`).

import { asRecord, loadLocalJson, saveLocalJson } from './local_store';

export const SCHOLARLY_API_SETTINGS_KEY = 'folio_scholarly_api_v1';

export interface ScholarlyApiSettings {
  /** Sent as `mailto=` to Crossref and as `email=` to Unpaywall. Empty: not sent. */
  contactEmail: string;
  /** Free OpenAlex key (openalex.org/settings/api); raises the daily limit. Empty: keyless. */
  openAlexApiKey: string;
  /** Look up Crossref and OpenAlex details right after a PDF is imported. Off by default. */
  lookupOnImport: boolean;
}

export function defaultScholarlyApiSettings(): ScholarlyApiSettings {
  return { contactEmail: '', openAlexApiKey: '', lookupOnImport: false };
}

export function isPlausibleEmail(s: string): boolean {
  return /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(s.trim());
}

/** Shape check: unknown fields are dropped and bad values fall back to the defaults. */
export function validateScholarlyApiSettings(v: unknown): ScholarlyApiSettings | null {
  const r = asRecord(v);
  if (!r) return null;
  const d = defaultScholarlyApiSettings();
  const email = typeof r.contactEmail === 'string' ? r.contactEmail.trim() : '';
  const key = typeof r.openAlexApiKey === 'string' ? r.openAlexApiKey.trim() : '';
  return {
    contactEmail: isPlausibleEmail(email) ? email : d.contactEmail,
    openAlexApiKey: /^[A-Za-z0-9_-]{8,128}$/.test(key) ? key : d.openAlexApiKey,
    lookupOnImport: typeof r.lookupOnImport === 'boolean' ? r.lookupOnImport : d.lookupOnImport,
  };
}

export function loadScholarlyApiSettings(): ScholarlyApiSettings {
  return loadLocalJson(SCHOLARLY_API_SETTINGS_KEY, 'the scholarly lookup settings', validateScholarlyApiSettings, defaultScholarlyApiSettings);
}

export function saveScholarlyApiSettings(s: ScholarlyApiSettings): boolean {
  return saveLocalJson(SCHOLARLY_API_SETTINGS_KEY, s, 'the scholarly lookup settings');
}

/**
 * Adds the polite-pool parameters a host expects: `mailto` for Crossref, `api_key` for OpenAlex.
 * Other hosts get the URL back unchanged, so the email never reaches anyone else.
 */
export function withPoliteParams(url: string, s: ScholarlyApiSettings): string {
  let u: URL;
  try {
    u = new URL(url);
  } catch {
    // Not an absolute URL, so not one of the API hosts: send it unchanged, and the fetch itself
    // reports the error. The contact email is never added to anything it cannot parse.
    return url;
  }
  if (u.hostname === 'api.crossref.org' && s.contactEmail && !u.searchParams.has('mailto')) {
    u.searchParams.set('mailto', s.contactEmail);
  } else if (u.hostname === 'api.openalex.org' && s.openAlexApiKey && !u.searchParams.has('api_key')) {
    u.searchParams.set('api_key', s.openAlexApiKey);
  } else {
    return url;
  }
  return u.toString();
}
