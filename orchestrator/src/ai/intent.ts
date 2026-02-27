// Phase 1 — Intent detection

import type { Intent } from "./types.js";

const INTENT_PATTERNS: Record<Intent, RegExp[]> = {
  booking: [
    /r[ée]serv/i, /rendez[- ]?vous/i, /rdv/i, /dispo/i, /quand/i, /cr[ée]neau/i,
  ],
  pricing: [
    /prix/i, /tarif/i, /combien/i, /co[uû]t/i, /devis/i, /budget/i,
  ],
  faq: [
    /arrhes/i, /annul/i, /aftercare/i, /retouche/i, /soin/i, /cicatris/i,
    /hygi[eè]ne/i, /premi[eè]re fois/i,
  ],
  human_handoff: [
    /parler [àa]/i, /humain/i, /vrai personne/i, /agent/i, /artiste/i,
    /robot/i, /quelqu'un/i,
  ],
  general: [],
};

export function detectIntent(message: string): Intent {
  for (const [intent, patterns] of Object.entries(INTENT_PATTERNS)) {
    if (intent === "general") continue;
    for (const pattern of patterns) {
      if (pattern.test(message)) {
        return intent as Intent;
      }
    }
  }
  return "general";
}
