// Absorption records: one measured spectrum each, molar absorptivity (M^-1 cm^-1) on a
// uniform wavelength grid, with the conditions its source states and the page it came from.
// The repository ships no records; supply your own (docs/DATA.md).


import { bundle } from './bundle';

export type AbsorptionRecord = {
    id: string;
    name: string;
    category: string;
    slug: string;
    solvent: string | null;
    instrument: string | null;
    date: string | null;
    by: string | null;
    lambdaMax: number | null;
    epsilon: number | null;
    qy: number | null;
    emSolvent: string | null;
    start: number;
    step: number;
    values: number[];
    page: string;
    // Name of the dataset this record came from, if the supplier wants it shown.
    dataset?: string | null;
    derived?: string;
};

// Empty in a fresh clone: nothing third-party ships here. See docs/DATA.md.
export const absorptionLibrary: AbsorptionRecord[] = bundle.absorption;
