// One record per compound: the absorption and emission spectra the library holds
// for it, each with its own provenance (dataset, version, mirror, page, file).

import { library, type LibrarySpectrum } from './library';
import { absorptionLibrary, type AbsorptionRecord } from './absorption';

export type PartSource = {
    dataset: string;
    version: string;
    mirror: string;
    page: string;
    file: string | null;
};

export type Compound = {
    key: string;
    id: string;
    name: string;
    category: string;
    cas: string | null;
    emission: LibrarySpectrum | null;
    absorption: AbsorptionRecord | null;
    emissionSource: PartSource | null;
    absorptionSource: PartSource | null;
};

const norm = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

// The two datasets label the same families differently. One canonical label per
// family keeps the category filter from listing the same shelf twice.
const CANON: Record<string, string> = {
    acridine: 'Acridines',
    acridines: 'Acridines',
    aromatichydrocarbons: 'Aromatic hydrocarbons',
    arylmethinedyes: 'Arylmethine dyes',
    arylmethaneddyes: 'Arylmethane dyes',
    chlorinsbacteriochlorins: 'Chlorins and bacteriochlorins',
    chlorinsandbacteriochlorins: 'Chlorins and bacteriochlorins',
    cyaninedyes: 'Cyanine dyes',
    miscellaneousdyes: 'Other dyes',
    otherdyes: 'Other dyes',
    oligopyrrolesporphyrinschlorinsbilins: 'Oligopyrroles',
    polycyclicaromatichydrocarbons: 'Polycyclic aromatic hydrocarbons',
    polyenespolyynes: 'Polyenes and polyynes',
    polyenesandpolyynes: 'Polyenes and polyynes',
    redoxactivechromophores: 'Redox-active chromophores',
};

const canon = (label: string): string => CANON[norm(label)] ?? label;

// Provenance is whatever the supplied record says about itself. Nothing here names a
// database: this repository ships no data, so a hardcoded source label would be a claim
// about someone else's records.
const hostOf = (page: string): string => {
    if (!page) return '';
    try {
        return new URL(page).host;
    } catch {
        return page;
    }
};

const emissionSourceOf = (entry: LibrarySpectrum): PartSource => ({
    dataset: entry.dataset || 'supplied',
    version: entry.dataset ? '' : 'supplied by the user',
    mirror: hostOf(entry.page),
    page: entry.page,
    file: entry.dataFile ?? null,
});

const absorptionSourceOf = (record: AbsorptionRecord): PartSource => ({
    dataset: record.dataset || 'supplied',
    version: record.derived ?? (record.dataset ? '' : 'supplied by the user'),
    mirror: hostOf(record.page),
    page: record.page,
    file: null,
});

const build = (): Compound[] => {
    const byKey = new Map<string, Compound>();
    const byBase = new Map<string, Compound[]>();

    for (const record of absorptionLibrary) {
        const base = norm(record.name);
        if (!base) continue;
        const group = byBase.get(base) ?? [];
        // Two records can normalise to the same base (ZnTMP and ZnTMP.+ do), so the
        // key only takes the plain form when the base is unique.
        const key = group.length === 0 ? base : `${base}-${record.id.toLowerCase()}`;
        const compound: Compound = {
            key,
            id: `a-${record.id}`,
            name: record.name,
            category: canon(record.category),
            cas: null,
            emission: null,
            absorption: record,
            emissionSource: null,
            absorptionSource: absorptionSourceOf(record),
        };
        group.push(compound);
        byBase.set(base, group);
        byKey.set(key, compound);
    }

    for (const entry of library) {
        const base = norm(entry.compound || entry.name);
        const group = byBase.get(base) ?? [];
        const exact = group.find((item) => item.name.trim().toLowerCase() === (entry.compound || entry.name).trim().toLowerCase());
        const target = group.length === 1 ? group[0] : exact;
        if (target && !target.emission) {
            target.emission = entry;
            target.emissionSource = emissionSourceOf(entry);
            target.category = canon(entry.categoryLabel);
            if (entry.cas && !target.cas) target.cas = entry.cas;
            continue;
        }
        const key = byKey.has(base) ? `${base}-e${entry.id.toLowerCase()}` : base;
        const compound: Compound = {
            key,
            id: `e-${entry.id}`,
            name: entry.compound || entry.name,
            category: canon(entry.categoryLabel),
            cas: entry.cas,
            emission: entry,
            absorption: null,
            emissionSource: emissionSourceOf(entry),
            absorptionSource: null,
        };
        byKey.set(key, compound);
        byBase.set(key, [compound]);
    }

    return [...byKey.values()].sort((a, b) => a.name.localeCompare(b.name, 'en', { sensitivity: 'base' }));
};

export const compounds: Compound[] = build();

export const compoundCategories: string[] = [...new Set(compounds.map((entry) => entry.category))].sort((a, b) => a.localeCompare(b, 'en'));

// Legacy saved absorption records carry only the source record id; the key is how
// the merged library finds that compound again.
export const compoundKeyForAbsorptionId = (id: string | null | undefined): string | null =>
    (id ? compounds.find((entry) => entry.absorption?.id === id)?.key ?? null : null);

export const findCompound = (key: string | null): Compound | null =>
    (key ? compounds.find((entry) => entry.key === key) ?? null : null);

export const bothParts = (): number => compounds.filter((entry) => entry.emission && entry.absorption).length;
export const absorptionOnly = (): number => compounds.filter((entry) => entry.absorption && !entry.emission).length;
export const emissionOnly = (): number => compounds.filter((entry) => entry.emission && !entry.absorption).length;
