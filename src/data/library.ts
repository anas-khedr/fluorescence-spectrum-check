// Emission records: one measured spectrum each, instrument-corrected counts on a uniform
// wavelength grid, with the conditions its source states and the page it came from. Anything
// the source does not state is listed in `missing` rather than left blank.
// The repository ships no records; supply your own (docs/DATA.md).


import { bundle } from './bundle';

export type LibrarySpectrum = {
    id: string;
    name: string;
    compound: string;
    solvent: string | null;
    category: string;
    categoryLabel: string;
    excitation: number | null;
    start: number;
    step: number;
    values: number[];
    count: number;
    peak: number;
    dataset: string;
    unit: 'counts' | 'relative';
    cas: string | null;
    instrument: string | null;
    bandpass: string | null;
    interval: string | null;
    integration: string | null;
    date: string | null;
    qy: string | null;
    missing: string[];
    resampled: boolean;
    page: string;
    dataFile: string;
};

// Empty in a fresh clone: nothing third-party ships here. See docs/DATA.md.
export const library: LibrarySpectrum[] = bundle.emission;

export const categories = [...new Set(library.map((entry) => entry.categoryLabel))].sort();
