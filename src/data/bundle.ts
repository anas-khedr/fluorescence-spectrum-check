// The spectral library is not part of this repository.
//
// The app starts with an empty library. It fills it from the module at
// src/data/local/library.ts, which you create from your own data with
// `npm run library -- --from <file.json>` (see docs/DATA.md). Nothing
// third-party is shipped here, and src/data/local/library.ts is git-ignored
// so a local copy cannot be committed by accident.
//
// The glob below matches nothing in a fresh clone, which Vite resolves to an
// empty object at build time, so the app builds and runs without any data.

import type { AbsorptionRecord } from './absorption';
import type { LibrarySpectrum } from './library';
import type { CompoundProfile } from './profiles';
import type { ForensicNote } from './forensic';

export type LibraryBundle = {
    absorption: AbsorptionRecord[];
    emission: LibrarySpectrum[];
    profiles: Record<string, CompoundProfile>;
    forensic: Record<string, ForensicNote>;
};

const EMPTY: LibraryBundle = { absorption: [], emission: [], profiles: {}, forensic: {} };

const supplied = import.meta.glob<{ default: Partial<LibraryBundle> }>('./local/library.ts', { eager: true });

const first = Object.values(supplied)[0]?.default;

export const bundle: LibraryBundle = first
    ? {
          absorption: first.absorption ?? EMPTY.absorption,
          emission: first.emission ?? EMPTY.emission,
          profiles: first.profiles ?? EMPTY.profiles,
          forensic: first.forensic ?? EMPTY.forensic,
      }
    : EMPTY;
