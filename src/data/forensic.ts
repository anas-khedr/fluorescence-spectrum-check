// Notes on use in latent fingerprint work. Each note names the source it came from and links
// to it; nothing is inferred from a neighbouring dye.
// The repository ships no notes; supply your own (docs/DATA.md).


import { bundle } from './bundle';

export type ForensicNote = { text: string; source: string; url: string };

// Empty in a fresh clone: nothing third-party ships here. See docs/DATA.md.
export const forensicNotes: Record<string, ForensicNote> = bundle.forensic;
