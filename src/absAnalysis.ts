// Absorption-side analysis: peak, band width, resolved bands, baseline drift and
// five fixed absorption checks. Plain arithmetic on the molar absorptivity grid
// the PhotochemCAD files provide. No instrument model beyond what the file holds.

import type { AbsorptionRecord } from './data/absorption';
import type { LibrarySpectrum } from './data/library';
import { analyze, stokesOf } from './analysis';

export type AbsBand = { wavelength: number; epsilon: number; rel: number };

export type AbsCheck = { id: string; title: string; clear: boolean; severity: 'warning' | 'note'; detail: string };

export type AbsMetrics = {
    peakWavelength: number;
    peakEpsilon: number;
    fwhm: number | null;
    fwhmLeft: number | null;
    fwhmRight: number | null;
    bands: AbsBand[];
    drift: number;
    driftRel: number;
    quietLevel: number;
    tailEpsilon: number;
    rangeStart: number;
    rangeEnd: number;
    step: number;
    pointCount: number;
    emissionPeak: number | null;
    stokesNm: number | null;
    stokesCm: number | null;
    differs: string[];
    peakUncertainty: number;
    fwhmUncertainty: number | null;
    stokesUncertainty: number | null;
    notes: string[];
};

export type AbsAnalysis = { metrics: AbsMetrics; checks: AbsCheck[]; flagged: number; notes: number };

export const normName = (value: string): string => value.toLowerCase().replace(/[^a-z0-9]/g, '');

export const findEmissionTwin = (record: AbsorptionRecord, library: LibrarySpectrum[]): LibrarySpectrum | null => {
    const key = normName(record.name);
    const byCompound = library.find((entry) => normName(entry.compound) === key);
    if (byCompound) return byCompound;
    return library.find((entry) => normName(entry.name) === key || normName(entry.name).startsWith(key)) ?? null;
};

export const scientific = (value: number): string => {
    if (!Number.isFinite(value)) return '—';
    if (value === 0) return '0';
    const sign = value < 0 ? '−' : '';
    const abs = Math.abs(value);
    const exponent = Math.floor(Math.log10(abs));
    const mantissa = abs / 10 ** exponent;
    const superscript = String(exponent).split('').map((digit) => (digit === '-' ? '⁻' : '⁰¹²³⁴⁵⁶⁷⁸⁹'[Number(digit)])).join('');
    return `${sign}${mantissa.toFixed(mantissa < 9.995 ? 2 : 1)} × 10${superscript}`;
};

const smooth = (values: number[], window: number): number[] => {
    const half = Math.floor(window / 2);
    return values.map((_, index) => {
        let sum = 0;
        let count = 0;
        for (let offset = -half; offset <= half; offset += 1) {
            const at = index + offset;
            if (at >= 0 && at < values.length) {
                sum += values[at];
                count += 1;
            }
        }
        return sum / count;
    });
};

const parabolicPeak = (values: number[], index: number): number => {
    if (index <= 0 || index >= values.length - 1) return 0;
    const left = values[index - 1];
    const centre = values[index];
    const right = values[index + 1];
    const denominator = left - 2 * centre + right;
    if (!(Math.abs(denominator) > 0)) return 0;
    return Math.max(-0.5, Math.min(0.5, (0.5 * (left - right)) / denominator));
};

const mean = (values: number[]): number => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

const peakOf = (values: number[], start: number, step: number): { index: number; wavelength: number; epsilon: number } => {
    let index = 0;
    for (let i = 1; i < values.length; i += 1) if (values[i] > values[index]) index = i;
    return { index, wavelength: start + index * step, epsilon: values[index] };
};

export const recordPeak = (record: AbsorptionRecord) => peakOf(record.values, record.start, record.step);

// The emission peak is measured the same way the emission readout measures it, so the
// absorption card, the compound header, the report and the list all print one number.
export const emissionPeakOf = (twin: LibrarySpectrum): { wavelength: number; uncertainty: number | null } => {
    const measured = analyze({ start: twin.start, step: twin.step, values: twin.values }, twin.excitation ?? null, twin.bandpass ?? null);
    if ('error' in measured) {
        return { wavelength: peakOf(twin.values, twin.start, twin.step).wavelength, uncertainty: null };
    }
    return { wavelength: measured.metrics.lambdaMax, uncertainty: measured.metrics.lambdaMaxUncertainty };
};

const halfWidth = (
    values: number[],
    start: number,
    step: number,
    peakIndex: number,
): { fwhm: number | null; left: number | null; right: number | null } => {
    const top = values[peakIndex];
    if (!(top > 0)) return { fwhm: null, left: null, right: null };
    const half = top / 2;
    let left: number | null = null;
    let right: number | null = null;
    for (let i = peakIndex; i > 0; i -= 1) {
        if (values[i - 1] <= half) {
            const span = values[i] - values[i - 1] || 1;
            left = start + (i - (values[i] - half) / span) * step;
            break;
        }
    }
    for (let i = peakIndex; i < values.length - 1; i += 1) {
        if (values[i + 1] <= half) {
            const span = values[i] - values[i + 1] || 1;
            right = start + (i + (values[i] - half) / span) * step;
            break;
        }
    }
    const fwhm = left !== null && right !== null ? Number((right - left).toFixed(1)) : null;
    return { fwhm, left: left === null ? null : Number(left.toFixed(1)), right: right === null ? null : Number(right.toFixed(1)) };
};

// Local maxima that carry a real share of the main band. Absorption spectra of
// porphyrins and dyes routinely hold a second, weaker band, so the bar is low
// but the valley between two bands has to be a real dip, not a ripple.
const secondaryBands = (
    values: number[],
    start: number,
    step: number,
    peakIndex: number,
    peakEpsilon: number,
): AbsBand[] => {
    const found: AbsBand[] = [];
    const minRel = 0.03;
    for (let i = 2; i < values.length - 2; i += 1) {
        const isLocalMax = values[i] > values[i - 1] && values[i] >= values[i + 1]
            && values[i] >= values[i - 2] && values[i] >= values[i + 2];
        if (!isLocalMax) continue;
        const rel = values[i] / (peakEpsilon || 1);
        if (rel < minRel) continue;
        const from = Math.min(i, peakIndex);
        const to = Math.max(i, peakIndex);
        let valley = Infinity;
        for (let j = from; j <= to; j += 1) valley = Math.min(valley, values[j]);
        const smaller = Math.min(values[i], values[peakIndex]);
        if (!(valley < smaller * 0.85)) continue;
        found.push({ wavelength: Number((start + i * step).toFixed(1)), epsilon: values[i], rel });
    }
    found.sort((a, b) => b.epsilon - a.epsilon);
    // One band per region: neighbouring points on a broad shoulder are not separate bands.
    const merged: AbsBand[] = [];
    for (const band of found) {
        if (merged.every((kept) => Math.abs(kept.wavelength - band.wavelength) > 12)) merged.push(band);
    }
    return merged.slice(0, 3);
};

export const analyzeAbsorption = (record: AbsorptionRecord, twin: LibrarySpectrum | null): AbsAnalysis => {
    const { values, start, step } = record;
    const n = values.length;
    const window = n > 120 ? 5 : 3;
    const smoothed = smooth(values, window);
    const peak = peakOf(smoothed, start, step);
    const offset = parabolicPeak(smoothed, peak.index);
    peak.wavelength = peak.wavelength + offset * step;
    const peakEpsilon = peakOf(values, start, step).epsilon;
    const { fwhm, left, right } = halfWidth(smoothed, start, step, peak.index);
    const bands = secondaryBands(smoothed, start, step, peak.index, peak.epsilon);

    // The baseline is judged on the quiet stretches: points well below the band,
    // clear of the half-width window and clear of any second band. A straight line
    // through them is the level the band is sitting on, and its slope is what
    // scattering or an unmatched blank looks like.
    const quiet: number[] = [];
    for (let i = 0; i < n; i += 1) {
        const wavelength = start + i * step;
        if (smoothed[i] >= peak.epsilon * 0.06) continue;
        if (left !== null && right !== null && wavelength > left - (fwhm ?? 0) * 0.15 && wavelength < right + (fwhm ?? 0) * 0.15) continue;
        if (bands.some((band) => Math.abs(band.wavelength - wavelength) < 20)) continue;
        quiet.push(i);
    }
    const fit = (() => {
        if (quiet.length < 4) return null;
        const meanX = quiet.reduce((sum, index) => sum + index, 0) / quiet.length;
        const meanY = quiet.reduce((sum, index) => sum + smoothed[index], 0) / quiet.length;
        let num = 0;
        let den = 0;
        for (const index of quiet) {
            num += (index - meanX) * (smoothed[index] - meanY);
            den += (index - meanX) ** 2;
        }
        const slope = den === 0 ? 0 : num / den;
        return { intercept: meanY - slope * meanX, slope };
    })();
    const quietSpan = quiet.length > 1 ? (quiet[quiet.length - 1] - quiet[0]) * step : 0;
    const drift = fit ? Math.abs(fit.slope) * quietSpan : 0;
    const driftRel = drift / (peak.epsilon || 1);
    const tailEpsilon = mean(smoothed.slice(-Math.max(3, Math.round(n * 0.05))));
    const quietLevel = quiet.length ? mean(quiet.map((index) => smoothed[index])) : 0;

    const rangeStart = start;
    const rangeEnd = start + (n - 1) * step;
    const edgeMargin = Math.max(2, (rangeEnd - rangeStart) * 0.03);
    const nearEdge = peak.wavelength - rangeStart <= edgeMargin || rangeEnd - peak.wavelength <= edgeMargin;
    const cutOff = fwhm === null;

    // Flat top: several points sitting at the same maximum is what a clipped
    // peak leaves behind once it is drawn into a file.
    let plateauRun = 0;
    let current = 0;
    for (const value of values) {
        if (value === peakEpsilon) {
            current += 1;
            plateauRun = Math.max(plateauRun, current);
        } else current = 0;
    }

    const twinPeak = twin ? emissionPeakOf(twin) : null;
    const emissionPeak = twinPeak ? Number(twinPeak.wavelength.toFixed(1)) : null;
    // Same helper the header and the report use, on the same rounded peaks.
    const stokes = twinPeak ? stokesOf(peak.wavelength, twinPeak.wavelength) : null;
    const stokesNm = stokes ? stokes.nm : null;
    const stokesCm = stokes ? stokes.cm : null;

    const differs: string[] = [];
    if (twin) {
        const pair = (a: string | null, b: string | null): boolean => Boolean(a && b && a.trim().toLowerCase() !== b.trim().toLowerCase());
        if (pair(record.solvent, twin.solvent)) differs.push('solvent');
        if (pair(record.instrument, twin.instrument)) differs.push('instrument');
        if (pair(record.date, twin.date)) differs.push('date');
    }

    const checks: AbsCheck[] = [];

    const clipped = plateauRun >= 3;
    checks.push({
        id: 'abs-saturation',
        title: 'Peak clipped or saturated',
        clear: !clipped,
        severity: 'warning',
        detail: clipped
            ? `${plateauRun} points in a row sit at the same maximum value. A flat top is what a detector or a digitiser leaves behind when it runs out of range, and it makes the peak height and width too small. The file holds molar absorptivity rather than raw absorbance, so the detector's own ceiling cannot be read from it; the flat top is the visible sign.`
            : 'The top of the band is rounded rather than flat, so nothing in this file looks clipped. The file holds molar absorptivity, not raw absorbance, so a ceiling in the original instrument would not show here as a number.'
    });

    checks.push({
        id: 'abs-edge',
        title: 'Peak at the edge of the scan range',
        clear: !(nearEdge || cutOff),
        severity: 'warning',
        detail: nearEdge
            ? `The maximum sits at ${peak.wavelength.toFixed(1)} nm, within ${edgeMargin.toFixed(0)} nm of the ${peak.wavelength - rangeStart <= edgeMargin ? 'start' : 'end'} of the recorded range (${rangeStart}–${rangeEnd} nm). Part of the band lies outside the file.`
            : cutOff
                ? `The band does not fall back to half its height on ${left === null ? 'the short-wavelength side' : 'the long-wavelength side'} inside the recorded range (${rangeStart}–${rangeEnd} nm), so the width cannot be completed.`
                : `The maximum sits ${(peak.wavelength - rangeStart).toFixed(0)} nm from the start and ${(rangeEnd - peak.wavelength).toFixed(0)} nm from the end of the range, and the band falls back to half height on both sides inside the file.`
    });

    const levelRel = quietLevel / (peak.epsilon || 1);
    const sloped = fit !== null && (levelRel > 0.03 || driftRel > 0.04);
    checks.push({
        id: 'abs-baseline',
        title: 'Scattering or sloping baseline',
        clear: !sloped,
        severity: 'warning',
        detail: fit === null
            ? 'There is no quiet stretch in this file clear of the bands to judge a baseline from, so nothing here says whether the sample scattered or the blank was matched. That is not a pass; it is a check that cannot be made on this scan.'
            : sloped
                ? `The quiet parts of the scan do not sit at zero: they level out around ${scientific(quietLevel)} M⁻¹ cm⁻¹ (${(levelRel * 100).toFixed(1)}% of the peak) and move by ${scientific(drift)} M⁻¹ cm⁻¹ across the ${quietSpan.toFixed(0)} nm they cover (${(driftRel * 100).toFixed(1)}% of the peak). A level that sits above zero, or a rise toward the blue, is what scattering from a turbid sample or an unmatched blank looks like. The tail of a stronger band just outside the scan looks the same, so check the blank and the sample before reading this as a fault.`
                : `The quiet parts of the scan sit at ${scientific(quietLevel)} M⁻¹ cm⁻¹ (${(levelRel * 100).toFixed(1)}% of the peak) and move by ${scientific(drift)} M⁻¹ cm⁻¹ across the ${quietSpan.toFixed(0)} nm they cover (${(driftRel * 100).toFixed(1)}% of the peak). Low and flat enough to leave the band alone.`
    });

    const multi = bands.length > 0;
    checks.push({
        id: 'abs-bands',
        title: 'More than one band',
        clear: !multi,
        severity: 'note',
        detail: multi
            ? `A second band stands at ${bands.map((band) => `${band.wavelength.toFixed(0)} nm (${Math.round(band.rel * 100)}% of the peak)`).join(', ')}. That is normal for many dyes and porphyrins, and it means the width above describes the strongest band only.`
            : 'One maximum stands above the rest. No other band reaches 3% of the peak height with a real dip between them.'
    });

    const weak = peakEpsilon < 1000;
    const exampleA = (peakEpsilon * 1e-5).toFixed(3);
    checks.push({
        id: 'abs-weak',
        title: 'Very low absorbance at the peak',
        clear: !weak,
        severity: 'warning',
        detail: weak
            ? `The peak molar absorptivity is only ${scientific(peakEpsilon)} M⁻¹ cm⁻¹. A 10 µM solution in a 1 cm cell would read an absorbance of about ${exampleA}, which is at or below the noise of most instruments. Weak bands are usually symmetry-forbidden or belong to a trace species.`
            : `The peak molar absorptivity is ${scientific(peakEpsilon)} M⁻¹ cm⁻¹, so a 10 µM solution in a 1 cm cell would read an absorbance of about ${exampleA}. Comfortably above the noise floor.`
    });

    const notes: string[] = [
        `Peak position comes from a parabola through the maximum and its two neighbours on the smoothed curve, so it is not snapped to the ${step} nm grid; the step alone limits it to ±${(step / 2).toFixed(2)} nm.`,
        'These files record no bandpass or slit width, so the width is left as measured and no slit correction is offered.',
        'Molar absorptivity is the value the source publishes, carried to the nearest whole unit here; it is not re-derived from an absorbance and a concentration.',
    ];
    if (stokesNm !== null && twin) {
        notes.push(`The Stokes shift is the difference of two separately measured peaks, so it carries both steps (±${(step / 2).toFixed(2)} nm here, ±${(twin.step / 2).toFixed(2)} nm on the emission side).`);
    }

    return {
        metrics: {
            peakWavelength: Number(peak.wavelength.toFixed(1)),
            peakEpsilon,
            fwhm,
            fwhmLeft: left,
            fwhmRight: right,
            bands,
            drift,
            driftRel,
            quietLevel,
            tailEpsilon,
            rangeStart,
            rangeEnd,
            step,
            pointCount: n,
            emissionPeak,
            stokesNm,
            stokesCm,
            differs,
            peakUncertainty: step / 2,
            fwhmUncertainty: fwhm === null ? null : step,
            stokesUncertainty: stokesNm === null || !twinPeak || !twin ? null
                : Math.sqrt((step / 2) ** 2 + (twinPeak.uncertainty ?? twin.step / 2) ** 2),
            notes,
        },
        checks,
        flagged: checks.filter((check) => !check.clear && check.severity === 'warning').length,
        notes: checks.filter((check) => !check.clear && check.severity === 'note').length,
    };
};
