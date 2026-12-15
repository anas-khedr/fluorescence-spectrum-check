// Per-compound notes shown beside a spectrum. Two sources, merged: the Wikipedia
// descriptions shipped in wikipedia-profiles.ts (CC BY-SA 4.0) and any descriptions you
// supply in src/data/local/library.ts, which win on a key collision.
// The repository ships no spectra; see docs/DATA.md.

import { bundle } from './bundle';
import { wikipediaProfiles, type CompoundProfile } from './wikipedia-profiles';

export type { CompoundProfile };

export const profiles: Record<string, CompoundProfile> = { ...wikipediaProfiles, ...bundle.profiles };
