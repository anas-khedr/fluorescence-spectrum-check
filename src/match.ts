import type { Spectrum } from './analysis';
import { library, type LibrarySpectrum } from './data/library';

export type Match = {
    id: string;
    compound: string;
    categoryLabel: string;
    solvent: string | null;
    score: number;
    peakDiff: number | null;
    peak: number;
    from: number;
    to: number;
    points: number;
};

const end = (spectrum: Spectrum): number => spectrum.start + spectrum.step * (spectrum.values.length - 1);

export const peakOf = (spectrum: Spectrum): { wavelength: number; value: number } => {
    let best = -Infinity;
    let index = 0;
    for (let i = 0; i < spectrum.values.length; i += 1) {
        if (spectrum.values[i] > best) { best = spectrum.values[i]; index = i; }
    }
    return { wavelength: spectrum.start + spectrum.step * index, value: best };
};

const sample = (spectrum: Spectrum, wavelength: number): number => {
    const position = (wavelength - spectrum.start) / spectrum.step;
    const low = Math.floor(position);
    if (low < 0 || low >= spectrum.values.length - 1) return Number.NaN;
    const fraction = position - low;
    return spectrum.values[low] * (1 - fraction) + spectrum.values[low + 1] * fraction;
};

/**
 * Cosine similarity of two peak-normalised traces on a shared 1 nm grid.
 * Only the wavelength range both spectra cover is used, and each trace is
 * divided by its own maximum inside that range, so a dim scan and a bright
 * one are compared by shape rather than by absolute intensity.
 */
export const compare = (query: Spectrum, candidate: Spectrum): { score: number; from: number; to: number; points: number; peakDiff: number | null } => {
    // Union grid: where a trace has no measured points its intensity counts as zero,
    // so two bands at different wavelengths cannot score high by overlapping on a tail.
    const from = Math.min(query.start, candidate.start);
    const to = Math.max(end(query), end(candidate));
    const overlap = Math.min(end(query), end(candidate)) - Math.max(query.start, candidate.start);
    if (!(to > from) || overlap < 30) return { score: 0, from, to, points: 0, peakDiff: null };
    const a: number[] = [];
    const b: number[] = [];
    let aMax = -Infinity;
    let bMax = -Infinity;
    for (let wavelength = from; wavelength <= to; wavelength += 1) {
        const av = sample(query, wavelength);
        const bv = sample(candidate, wavelength);
        a.push(Number.isNaN(av) ? 0 : av);
        b.push(Number.isNaN(bv) ? 0 : bv);
        if (!Number.isNaN(av) && av > aMax) aMax = av;
        if (!Number.isNaN(bv) && bv > bMax) bMax = bv;
    }
    if (a.length < 20 || !(aMax > 0) || !(bMax > 0)) return { score: 0, from, to, points: a.length, peakDiff: null };
    let dot = 0; let na = 0; let nb = 0;
    for (let i = 0; i < a.length; i += 1) {
        const x = a[i] / aMax;
        const y = b[i] / bMax;
        dot += x * y; na += x * x; nb += y * y;
    }
    if (!(na > 0) || !(nb > 0)) return { score: 0, from, to, points: a.length, peakDiff: null };
    const score = dot / Math.sqrt(na * nb);
    return { score, from, to, points: a.length, peakDiff: null };
};

export const rankLibrary = (query: Spectrum, excludeId: string | null, limit = 5): Match[] => {
    const queryPeak = peakOf(query);
    const scored = library
        .filter((entry) => entry.id !== excludeId)
        .map((entry: LibrarySpectrum) => {
            const spectrum: Spectrum = { start: entry.start, step: entry.step, values: entry.values };
            const result = compare(query, spectrum);
            const candidatePeak = peakOf(spectrum);
            return {
                id: entry.id,
                compound: entry.compound,
                categoryLabel: entry.categoryLabel,
                solvent: entry.solvent,
                score: result.score,
                peakDiff: candidatePeak.wavelength - queryPeak.wavelength,
                peak: candidatePeak.wavelength,
                from: result.from,
                to: result.to,
                points: result.points,
            } as Match;
        })
        .filter((match) => match.points >= 20 && match.score > 0)
        .sort((x, y) => y.score - x.score);
    return scored.slice(0, limit);
};
