// The processing steps the user chooses, kept apart from the measurement itself so the
// raw trace always survives and every number can name the settings that produced it.

import type { Spectrum } from './analysis';

export type Anchor = { from: number; to: number };

export type ProcessingSettings = {
    smoothOn: boolean;
    smoothWindow: number;
    smoothOrder: number;
    baselineOn: boolean;
    baselineOrder: number;
    anchorLeft: Anchor | null;
    anchorRight: Anchor | null;
    normalise: 'none' | 'max';
    prominence: number;
};

export type DetectedPeak = { wavelength: number; intensity: number; prominence: number };

export type ProcessedResult = {
    spectrum: Spectrum;
    baseline: number[];
    peaks: DetectedPeak[];
    description: string;
    notes: string[];
};

const odd = (value: number): number => (value % 2 === 0 ? value + 1 : value);

export const defaultSettings = (raw: Spectrum): ProcessingSettings => {
    const first = raw.start;
    const last = raw.start + raw.step * (raw.values.length - 1);
    const span = last - first;
    return {
        smoothOn: true,
        smoothWindow: raw.values.length > 200 ? 7 : 5,
        smoothOrder: 2,
        baselineOn: false,
        baselineOrder: 2,
        anchorLeft: { from: Number((first + span * 0.02).toFixed(1)), to: Number((first + span * 0.1).toFixed(1)) },
        anchorRight: { from: Number((last - span * 0.1).toFixed(1)), to: Number((last - span * 0.02).toFixed(1)) },
        normalise: 'none',
        prominence: 5,
    };
};

// Savitzky-Golay coefficients for any odd window and any order, solved once per pair.
const coefficientCache = new Map<string, number[]>();

export const savgol = (window: number, order: number): number[] => {
    const size = odd(Math.max(3, window));
    const key = `${size}:${order}`;
    const cached = coefficientCache.get(key);
    if (cached) return cached;
    const half = (size - 1) / 2;
    const rows = size;
    const cols = Math.min(order + 1, size);
    // Normal equations for the polynomial fit at the centre point.
    const ata: number[][] = Array.from({ length: cols }, () => new Array(cols).fill(0));
    for (let row = 0; row < rows; row += 1) {
        const x = row - half;
        const powers = Array.from({ length: cols }, (_, index) => x ** index);
        for (let i = 0; i < cols; i += 1) {
            for (let j = 0; j < cols; j += 1) ata[i][j] += powers[i] * powers[j];
        }
    }
    // The smoothing weights are the row of the pseudo-inverse that gives the fitted value
    // at the centre point, so the right-hand side is the unit vector for the constant term.
    // (Solving against the column sums instead yields all-ones weights: a boxcar that also
    // multiplies the intensity by the window size.)
    const atb: number[] = new Array(cols).fill(0);
    atb[0] = 1;
    // Gaussian elimination with partial pivoting.
    const matrix = ata.map((line, index) => [...line, atb[index]]);
    for (let column = 0; column < cols; column += 1) {
        let pivot = column;
        for (let row = column + 1; row < cols; row += 1) if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
        if (Math.abs(matrix[pivot][column]) < 1e-12) continue;
        [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
        const lead = matrix[column][column];
        for (let j = column; j <= cols; j += 1) matrix[column][j] /= lead;
        for (let row = 0; row < cols; row += 1) {
            if (row === column) continue;
            const factor = matrix[row][column];
            if (!factor) continue;
            for (let j = column; j <= cols; j += 1) matrix[row][j] -= factor * matrix[column][j];
        }
    }
    const solution = matrix.map((line) => line[cols]);
    const coefficients = Array.from({ length: size }, (_, index) => {
        const x = index - half;
        return solution.reduce((sum, value, power) => sum + value * x ** power, 0);
    });
    coefficientCache.set(key, coefficients);
    return coefficients;
};

export const smoothTrace = (values: number[], window: number, order: number): number[] => {
    const size = odd(Math.max(3, window));
    if (values.length < size) return [...values];
    const coefficients = savgol(size, order);
    const half = (size - 1) / 2;
    const out = new Array(values.length).fill(0);
    for (let index = 0; index < values.length; index += 1) {
        let sum = 0;
        for (let offset = -half; offset <= half; offset += 1) {
            const at = Math.min(values.length - 1, Math.max(0, index + offset));
            sum += values[at] * coefficients[offset + half];
        }
        out[index] = sum;
    }
    return out;
};

const polyfit = (xs: number[], ys: number[], order: number): number[] => {
    const cols = order + 1;
    const ata: number[][] = Array.from({ length: cols }, () => new Array(cols).fill(0));
    const atb: number[] = new Array(cols).fill(0);
    for (let index = 0; index < xs.length; index += 1) {
        const powers = Array.from({ length: cols }, (_, power) => xs[index] ** power);
        for (let i = 0; i < cols; i += 1) {
            atb[i] += powers[i] * ys[index];
            for (let j = 0; j < cols; j += 1) ata[i][j] += powers[i] * powers[j];
        }
    }
    const matrix = ata.map((line, index) => [...line, atb[index]]);
    for (let column = 0; column < cols; column += 1) {
        let pivot = column;
        for (let row = column + 1; row < cols; row += 1) if (Math.abs(matrix[row][column]) > Math.abs(matrix[pivot][column])) pivot = row;
        if (Math.abs(matrix[pivot][column]) < 1e-14) return new Array(cols).fill(0);
        [matrix[column], matrix[pivot]] = [matrix[pivot], matrix[column]];
        const lead = matrix[column][column];
        for (let j = column; j <= cols; j += 1) matrix[column][j] /= lead;
        for (let row = 0; row < cols; row += 1) {
            if (row === column) continue;
            const factor = matrix[row][column];
            if (!factor) continue;
            for (let j = column; j <= cols; j += 1) matrix[row][j] -= factor * matrix[column][j];
        }
    }
    return matrix.map((line) => line[cols]);
};

const evaluate = (coefficients: number[], x: number): number =>
    coefficients.reduce((sum, value, power) => sum + value * x ** power, 0);

const peaksOf = (wavelengths: number[], values: number[], prominencePercent: number): DetectedPeak[] => {
    const top = Math.max(...values);
    const bottom = Math.min(...values);
    const span = top - bottom || 1;
    const threshold = (prominencePercent / 100) * span;
    const found: DetectedPeak[] = [];
    for (let index = 1; index < values.length - 1; index += 1) {
        if (!(values[index] >= values[index - 1] && values[index] >= values[index + 1])) continue;
        if (values[index] === values[index - 1] && values[index] === values[index + 1]) continue;
        let left = index;
        while (left > 0 && values[left - 1] <= values[index]) left -= 1;
        let right = index;
        while (right < values.length - 1 && values[right + 1] <= values[index]) right += 1;
        const leftMin = Math.min(...values.slice(left, index + 1));
        const rightMin = Math.min(...values.slice(index, right + 1));
        const base = Math.max(leftMin, rightMin);
        const prominence = values[index] - base;
        if (prominence >= threshold) found.push({ wavelength: wavelengths[index], intensity: values[index], prominence });
    }
    return found.sort((a, b) => b.intensity - a.intensity).slice(0, 8);
};

export const describeProcessing = (settings: ProcessingSettings, raw: Spectrum): string => {
    const parts: string[] = [];
    if (settings.smoothOn) {
        parts.push(`${odd(settings.smoothWindow)}-point Savitzky-Golay smoothing, order ${settings.smoothOrder}`);
    } else {
        parts.push('no smoothing');
    }
    if (settings.baselineOn) {
        const anchors: string[] = [];
        if (settings.anchorLeft) anchors.push(`${settings.anchorLeft.from}–${settings.anchorLeft.to} nm`);
        if (settings.anchorRight) anchors.push(`${settings.anchorRight.from}–${settings.anchorRight.to} nm`);
        parts.push(`order-${settings.baselineOrder} polynomial baseline through ${anchors.length ? anchors.join(' and ') : 'the whole scan'}`);
    } else {
        parts.push('baseline left as exported');
    }
    if (settings.normalise === 'max') parts.push('intensity normalised to the maximum');
    parts.push(`peaks listed above ${settings.prominence}% of the intensity range`);
    const first = raw.start;
    const last = raw.start + raw.step * (raw.values.length - 1);
    return `${parts.join('; ')}. Trace ${first} to ${last} nm in ${raw.values.length} points, ${raw.step} nm apart.`;
};

export const processSpectrum = (raw: Spectrum, settings: ProcessingSettings): ProcessedResult => {
    const wavelengths = raw.values.map((_, index) => raw.start + index * raw.step);
    const notes: string[] = [];
    let values = [...raw.values];

    let baseline = new Array(values.length).fill(0);
    if (settings.baselineOn) {
        const xs: number[] = [];
        const ys: number[] = [];
        for (let index = 0; index < wavelengths.length; index += 1) {
            const x = wavelengths[index];
            const inLeft = settings.anchorLeft ? x >= settings.anchorLeft.from && x <= settings.anchorLeft.to : false;
            const inRight = settings.anchorRight ? x >= settings.anchorRight.from && x <= settings.anchorRight.to : false;
            const noAnchors = !settings.anchorLeft && !settings.anchorRight;
            if (inLeft || inRight || noAnchors) {
                xs.push(x);
                ys.push(raw.values[index]);
            }
        }
        if (xs.length >= settings.baselineOrder + 2) {
            const coefficients = polyfit(xs, ys, Math.min(settings.baselineOrder, 5));
            baseline = wavelengths.map((x) => evaluate(coefficients, x));
            values = values.map((value, index) => value - baseline[index]);
        } else {
            notes.push('The anchor regions hold too few points for that polynomial order, so no baseline was subtracted.');
        }
    }

    if (settings.smoothOn) values = smoothTrace(values, settings.smoothWindow, settings.smoothOrder);

    if (settings.normalise === 'max') {
        const top = Math.max(...values);
        if (top > 0) {
            values = values.map((value) => value / top);
            notes.push('Intensities are normalised to the maximum, so the area is in relative units.');
        } else {
            notes.push('The trace never rises above zero, so normalising it would divide by nothing.');
        }
    }

    const peaks = peaksOf(wavelengths, values, settings.prominence);
    if (peaks.length > 1) notes.push(`${peaks.length} peaks stand above the prominence threshold; the readout measures the tallest.`);

    return {
        spectrum: { start: raw.start, step: raw.step, values },
        baseline,
        peaks,
        description: describeProcessing(settings, raw),
        notes,
    };
};
