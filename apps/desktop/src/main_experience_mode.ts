// Novice/Expert experience mode: whether the person has chosen one, and saving Configuration once they have.
import { persistQiqqaConfig, QCONFIG_KEY, state } from './app_state';
import { readLocal } from './local_store';
import { createDefaultQiqqaConfigState } from './qiqqa_configuration';

export function hasChosenExperienceMode(): boolean {
  return readLocal(QCONFIG_KEY) !== null;
}

export function persistQiqqaConfigIfChosen() {
  // Save every change once the person has picked a mode (or changed any Configuration option).
  const strip = (c: typeof state.qConfig) => JSON.stringify({ ...c, darkMode: false });
  if (hasChosenExperienceMode() || strip(state.qConfig) !== strip(createDefaultQiqqaConfigState())) persistQiqqaConfig();
}
