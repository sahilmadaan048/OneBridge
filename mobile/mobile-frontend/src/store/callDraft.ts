import { Participant } from '../types';

/**
 * Tiny in-memory hand-off for the bridge-call being assembled. The contact
 * picker / room builder write the participant list here, then the live call
 * screen reads it on mount. Avoids threading large objects through router
 * params. Cleared when a call starts fresh.
 */
let draft: Participant[] = [];

export const callDraft = {
  set(participants: Participant[]) {
    draft = participants;
  },
  add(participant: Participant) {
    if (draft.some((p) => p.id === participant.id)) return;
    draft = [...draft, participant];
  },
  remove(id: string) {
    draft = draft.filter((p) => p.id !== id);
  },
  updateLang(id: string, lang: string) {
    draft = draft.map((p) => (p.id === id ? { ...p, lang } : p));
  },
  get(): Participant[] {
    return draft;
  },
  clear() {
    draft = [];
  },
};
