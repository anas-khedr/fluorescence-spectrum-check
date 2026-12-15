import type { Metrics, Spectrum } from './analysis';
import type { AbsorptionRecord } from './data/absorption';
import type { LibrarySpectrum } from './data/library';

export type Decision = { status: 'accepted' | 'edited' | 'rejected'; note?: string };

type Base = {
    id: string;
    savedAt: string;
    name: string;
    note: string;
};

export type SavedEmissionPart = {
    spectrum: Spectrum;
    metrics: Metrics;
    entry: LibrarySpectrum | null;
};

// One saved record per compound, holding whichever parts the library had for it.
export type SavedCompound = Base & {
    kind: 'compound';
    compoundKey: string | null;
    emission: SavedEmissionPart | null;
    absorption: AbsorptionRecord | null;
    decisions: Record<string, Decision>;
    absDecisions: Record<string, Decision>;
};

type LegacyEmission = Base & {
    kind?: 'emission';
    sourceId: string | null;
    sourceName: string;
    excitation: string;
    spectrum: Spectrum;
    metrics: Metrics;
    decisions: Record<string, Decision>;
};

type LegacyAbsorption = Base & {
    kind: 'absorption';
    record: AbsorptionRecord;
    decisions: Record<string, Decision>;
};

export type SavedMeasurement = SavedCompound | LegacyEmission | LegacyAbsorption;

export const isCompound = (item: SavedMeasurement): item is SavedCompound => item.kind === 'compound';

const KEY = 'fluor-history-v1';
const LIMIT = 40;

const migrate = (
    item: SavedMeasurement,
    findEntry: (id: string | null) => LibrarySpectrum | null,
    findKey: (absorptionId: string | null | undefined) => string | null,
): SavedCompound | null => {
    if (isCompound(item)) {
        // A record migrated before the merged library existed has no key; take it from
        // the absorption record it kept so Open can find the compound again.
        if (!item.compoundKey && item.absorption) {
            const key = findKey(item.absorption.id);
            return key ? { ...item, compoundKey: key } : item;
        }
        return item;
    }
    if ((item as LegacyAbsorption).record) {
        const legacy = item as LegacyAbsorption;
        return {
            kind: 'compound',
            id: legacy.id,
            savedAt: legacy.savedAt,
            name: legacy.name,
            note: legacy.note,
            compoundKey: findKey(legacy.record.id),
            emission: null,
            absorption: legacy.record,
            decisions: {},
            absDecisions: legacy.decisions ?? {},
        };
    }
    const legacy = item as LegacyEmission;
    if (!legacy.spectrum || !legacy.metrics) return null;
    return {
        kind: 'compound',
        id: legacy.id,
        savedAt: legacy.savedAt,
        name: legacy.name,
        note: legacy.note,
        compoundKey: null,
        emission: { spectrum: legacy.spectrum, metrics: legacy.metrics, entry: findEntry(legacy.sourceId) },
        absorption: null,
        decisions: legacy.decisions ?? {},
        absDecisions: {},
    };
};

export const loadHistory = (
    findEntry: (id: string | null) => LibrarySpectrum | null,
    findKey: (absorptionId: string | null | undefined) => string | null = () => null,
): SavedCompound[] => {
    try {
        const raw = window.localStorage.getItem(KEY);
        if (!raw) return [];
        const parsed = JSON.parse(raw);
        if (!Array.isArray(parsed)) return [];
        return parsed
            .map((item) => (item && typeof item === 'object' ? migrate(item as SavedMeasurement, findEntry, findKey) : null))
            .filter((item): item is SavedCompound => Boolean(item && (item.emission || item.absorption)));
    } catch {
        return [];
    }
};

export const persistHistory = (items: SavedCompound[]): boolean => {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(items.slice(0, LIMIT)));
        return true;
    } catch {
        return false;
    }
};

export const newId = (): string => `m${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

export const whenSaved = (iso: string): string => {
    const date = new Date(iso);
    if (Number.isNaN(date.getTime())) return '';
    return date.toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};
