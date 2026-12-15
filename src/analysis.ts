// Spectrum analysis for the prototype: peak position, width, area, centroid and
// five rule-based checks. Plain arithmetic, no instrument assumptions beyond the data.

export type Spectrum = { start: number; step: number; values: number[] };

export type Finding = {
    id: string;
    title: string;
    severity: 'warning' | 'note';
    detail: string;
    reading: string;
};

export type Check = {
    id: string;
    title: string;
    clear: boolean;
    detail: string;
};

export type Metrics = {
    lambdaMax: number;
    intensityAtMax: number;
    fwhm: number | null;
    fwhmLeft: number | null;
    fwhmRight: number | null;
    area: number;
    centroid: number;
    stokesShiftNm: number | null;
    stokesShiftCm: number | null;
    areaReliable: boolean;
    centroidReliable: boolean;
    baselineUncertain: boolean;
    rangeStart: number;
    rangeEnd: number;
    pointCount: number;
    step: number;
    // Accuracy: what limits each number, from the file itself.
    lambdaMaxUncertainty: number;
    fwhmUncertainty: number | null;
    areaUncertainty: number | null;
    centroidUncertainty: number | null;
    slitCorrectedFwhm: number | null;
    bandpassNm: number | null;
    baselineTilt: number;
    peakShift: number;
    areaWindowStart: number | null;
    areaWindowEnd: number | null;
    notes: string[];
};

export type Analysis = {
    metrics: Metrics;
    findings: Finding[];
    checks: Check[];
    curve: { wavelength: number; intensity: number }[];
    smoothed: number[];
    halfMax: number | null;
    baseline: { start: number; end: number; peak: number; span: number };
    snr: number;
    noise: number;
};

const median = (values: number[]): number => {
    if (!values.length) return 0;
    const sorted = [...values].sort((a, b) => a - b);
    const middle = Math.floor(sorted.length / 2);
    return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
};

const mean = (values: number[]): number => (values.length ? values.reduce((sum, value) => sum + value, 0) / values.length : 0);

// Savitzky-Golay (quadratic, 5 or 7 points). Symmetric and height-preserving,
// unlike a boxcar, which flattens a peak and can slide its centre.
const SAVGOL: Record<number, number[]> = {
    5: [-3, 12, 17, 12, -3].map((c) => c / 35),
    7: [-2, 3, 6, 7, 6, 3, -2].map((c) => c / 21),
};

const smooth = (values: number[], window: number): number[] => {
    const coefficients = SAVGOL[window] ?? SAVGOL[5];
    const half = Math.floor(coefficients.length / 2);
    return values.map((_, index) => {
        if (index < half || index > values.length - 1 - half) return values[index];
        let sum = 0;
        for (let offset = -half; offset <= half; offset += 1) sum += values[index + offset] * coefficients[offset + half];
        return sum;
    });
};

// Sub-sample peak position from a parabola through the maximum and its neighbours.
const parabolicPeak = (values: number[], index: number): { offset: number; height: number } => {
    if (index <= 0 || index >= values.length - 1) return { offset: 0, height: values[index] ?? 0 };
    const left = values[index - 1];
    const centre = values[index];
    const right = values[index + 1];
    const denominator = left - 2 * centre + right;
    if (!(Math.abs(denominator) > 0)) return { offset: 0, height: centre };
    const offset = (0.5 * (left - right)) / denominator;
    const height = centre - 0.25 * (left - right) * offset;
    return { offset: Math.max(-0.5, Math.min(0.5, offset)), height };
};

const lineFit = (xs: number[], ys: number[]): { intercept: number; slope: number } => {
    const n = xs.length;
    if (n < 2) return { intercept: ys[0] ?? 0, slope: 0 };
    const meanX = xs.reduce((sum, x) => sum + x, 0) / n;
    const meanY = ys.reduce((sum, y) => sum + y, 0) / n;
    let num = 0;
    let den = 0;
    for (let i = 0; i < n; i += 1) {
        num += (xs[i] - meanX) * (ys[i] - meanY);
        den += (xs[i] - meanX) ** 2;
    }
    const slope = den === 0 ? 0 : num / den;
    return { intercept: meanY - slope * meanX, slope };
};

export const wavelengthAt = (spectrum: Spectrum, index: number): number => spectrum.start + index * spectrum.step;

// One place for the Stokes shift so every surface prints the same nm and cm-1: both
// peaks are rounded to the tenth the screens show before the subtraction, so a reader
// can check the arithmetic from the two numbers on the page.
export const stokesOf = (absorptionPeak: number, emissionPeak: number): { nm: number; cm: number } | null => {
    const a = Number(absorptionPeak.toFixed(1));
    const e = Number(emissionPeak.toFixed(1));
    if (!Number.isFinite(a) || !Number.isFinite(e) || e <= a) return null;
    return { nm: Number((e - a).toFixed(1)), cm: Math.round((1e7 / a - 1e7 / e) * 10) / 10 };
};

export function analyze(
    spectrum: Spectrum,
    excitation?: number | null,
    spectrumBandpass?: string | null,
    options?: { smooth?: boolean },
): Analysis | { error: string } {
    const { values, step, start } = spectrum;
    const n = values.length;
    if (n < 12) return { error: 'That spectrum has fewer than 12 points. A scan needs at least a dozen wavelength and intensity pairs.' };
    if (!values.every((value) => Number.isFinite(value))) return { error: 'Some intensities are not numbers. Check the file for text or empty cells in the second column.' };
    if (step <= 0) return { error: 'The wavelength column does not increase. Put wavelength in the first column, smallest first.' };

    // The caller may have smoothed already with its own window and order, in which
    // case smoothing again here would hide the setting the user chose.
    const window = n > 200 ? 7 : 5;
    const smoothed = options && options.smooth === false ? [...values] : smooth(values, window);

    let peakIndex = 0;
    for (let i = 1; i < n; i += 1) if (smoothed[i] > smoothed[peakIndex]) peakIndex = i;
    const refined = parabolicPeak(smoothed, peakIndex);
    let rawIndex = 0;
    for (let i = 1; i < n; i += 1) if (values[i] > values[rawIndex]) rawIndex = i;
    const peakPosition = wavelengthAt(spectrum, peakIndex) + refined.offset * step;
    // How far the smoothing moved the maximum. Should stay at or below one step.
    const peakShift = Math.abs(peakPosition - wavelengthAt(spectrum, rawIndex));

    // Baseline: the median level of the quiet stretches on each side of the band,
    // joined by a straight line. Medians on both sides keep one noisy end from
    // tilting the whole fit, which is what a least-squares fit through the feet does.
    const guard = Math.max(3, Math.round(n * 0.08));
    const lowCut = smoothed[peakIndex] * 0.05;
    const leftIdx: number[] = [];
    const rightIdx: number[] = [];
    for (let i = 0; i < n; i += 1) {
        if (Math.abs(i - peakIndex) < guard) continue;
        if (smoothed[i] > lowCut) continue;
        (i < peakIndex ? leftIdx : rightIdx).push(i);
    }
    const leftLevel = leftIdx.length ? median(leftIdx.map((index) => smoothed[index])) : null;
    const rightLevel = rightIdx.length ? median(rightIdx.map((index) => smoothed[index])) : null;
    const lowest = Math.min(...smoothed);
    const useLine = leftLevel !== null && rightLevel !== null && leftIdx.length >= 3 && rightIdx.length >= 3;
    const leftX = leftIdx.length ? mean(leftIdx) : 0;
    const rightX = rightIdx.length ? mean(rightIdx) : n - 1;
    const baselineSlope = useLine ? (rightLevel! - leftLevel!) / (rightX - leftX || 1) : 0;
    const baselineAt = (index: number) => {
        if (useLine) return leftLevel! + baselineSlope * (index - leftX);
        if (leftLevel !== null && rightLevel === null) return leftLevel;
        if (rightLevel !== null && leftLevel === null) return rightLevel;
        if (leftLevel !== null && rightLevel !== null) return (leftLevel + rightLevel) / 2;
        return lowest;
    };
    const baselineUncertain = !useLine && lowest > smoothed[peakIndex] * 0.05;

    const peakHeight = smoothed[peakIndex] - baselineAt(peakIndex);
    if (!(peakHeight > 0)) return { error: 'No peak stands above the baseline in this scan. Check that the intensity column holds the emission signal.' };

    const halfMax = baselineAt(peakIndex) + peakHeight / 2;
    const crossing = (direction: -1 | 1): number | null => {
        let index = peakIndex;
        while (index + direction >= 0 && index + direction < n) {
            const next = index + direction;
            const a = smoothed[index];
            const b = smoothed[next];
            if (a >= halfMax && b < halfMax) {
                const fraction = (a - halfMax) / (a - b || 1);
                return wavelengthAt(spectrum, index) + direction * fraction * step;
            }
            index = next;
        }
        return null;
    };
    const fwhmLeft = crossing(-1);
    const fwhmRight = crossing(1);
    const fwhm = fwhmLeft !== null && fwhmRight !== null ? fwhmRight - fwhmLeft : null;

    // Integration restricted to the band: between the half-maximum crossings, so a
    // second band, a lamp line or a sloping end of the scan does not land in the area.
    const areaFrom = fwhmLeft ?? wavelengthAt(spectrum, 0);
    const areaTo = fwhmRight ?? wavelengthAt(spectrum, n - 1);
    let area = 0;
    let moment = 0;
    for (let i = 1; i < n; i += 1) {
        const w0 = wavelengthAt(spectrum, i - 1);
        const w1 = wavelengthAt(spectrum, i);
        const mid = (w0 + w1) / 2;
        if (mid < areaFrom || mid > areaTo) continue;
        const y0 = values[i - 1] - baselineAt(i - 1);
        const y1 = values[i] - baselineAt(i);
        const slice = ((y0 + y1) / 2) * (w1 - w0);
        area += slice;
        moment += slice * mid;
    }
    const centroid = area !== 0 ? moment / area : peakPosition;

    // Noise from the residual where the signal is quiet.
    const residuals = values.map((value, index) => value - smoothed[index]);
    const quiet: number[] = [];
    const guardLeft = fwhmLeft !== null ? fwhmLeft - (fwhm ?? 0) * 0.2 : null;
    const guardRight = fwhmRight !== null ? fwhmRight + (fwhm ?? 0) * 0.2 : null;
    for (let i = 0; i < n; i += 1) {
        const wl = wavelengthAt(spectrum, i);
        const insidePeak = guardLeft !== null && guardRight !== null && wl > guardLeft && wl < guardRight;
        if (!insidePeak) quiet.push(residuals[i]);
    }
    const residualMedian = median(quiet);
    const noise = 1.4826 * median(quiet.map((value) => Math.abs(value - residualMedian))) || 0;
    const snr = noise > 0 ? peakHeight / noise : Infinity;

    const lambdaMax = peakPosition;
    const range = wavelengthAt(spectrum, n - 1) - start;
    const intensityAtMax = values[peakIndex];
    const stokesShiftNm = excitation && excitation > 0 ? lambdaMax - excitation : null;
    const stokesShiftCm = excitation && excitation > 0 && lambdaMax > 0
        ? 1e7 / excitation - 1e7 / lambdaMax
        : null;

    // What limits each number, taken from the file rather than guessed:
    // the sampling step, the bandpass the source records, and how still the
    // baseline sits. Nothing here assumes the band is a Gaussian except the
    // slit correction, which is labelled as an approximation.
    const bandpassNm = (() => {
        const parsed = Number(String(spectrumBandpass ?? '').replace(/[^0-9.]/g, ''));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    })();
    const lambdaMaxUncertainty = Math.sqrt((step / 2) ** 2 + ((bandpassNm ?? 0) / 2) ** 2);
    const fwhmUncertainty = fwhm === null ? null : step;
    const slitCorrectedFwhm = fwhm !== null && bandpassNm !== null && bandpassNm > 0 && fwhm > bandpassNm
        ? Math.sqrt(fwhm ** 2 - bandpassNm ** 2)
        : null;
    const baselineTilt = useLine ? Math.abs((rightLevel ?? 0) - (leftLevel ?? 0)) / peakHeight : 0;
    const levelNoise = (() => {
        const quietValues = [...leftIdx, ...rightIdx].map((index) => smoothed[index]);
        if (quietValues.length < 4) return 0;
        const centre = median(quietValues);
        return 1.4826 * median(quietValues.map((value) => Math.abs(value - centre)));
    })();
    const areaWindowStart = fwhm === null ? null : fwhmLeft;
    const areaWindowEnd = fwhm === null ? null : fwhmRight;
    const areaUncertainty = area === 0 ? null : Math.abs(levelNoise * (areaTo - areaFrom));
    const centroidUncertainty = area === 0 ? null : step / 2;

    // Flat top: several points recorded at exactly the highest value, the mark of a ceiling.
    const rawMax = Math.max(...values);
    let plateau = 0;
    let plateauRun = 0;
    let currentRun = 0;
    for (const value of values) {
        if (Math.abs(value - rawMax) <= Math.abs(rawMax) * 1e-9) {
            plateau += 1;
            currentRun += 1;
            plateauRun = Math.max(plateauRun, currentRun);
        } else currentRun = 0;
    }

    const baselineSpan = Math.abs(baselineAt(n - 1) - baselineAt(0));
    const baselineRatio = baselineSpan / peakHeight;

    // Secondary bands: local maxima that carry at least a tenth of the main peak height.
    const secondary: { wavelength: number; height: number; prominence: number }[] = [];
    for (let i = 2; i < n - 2; i += 1) {
        if (!(smoothed[i] > smoothed[i - 1] && smoothed[i] >= smoothed[i + 1])) continue;
        if (Math.abs(i - peakIndex) <= Math.max(3, Math.round((fwhm ?? step * 8) / step / 2))) continue;
        const from = Math.min(i, peakIndex);
        const to = Math.max(i, peakIndex);
        let valley = Infinity;
        for (let j = from; j <= to; j += 1) valley = Math.min(valley, smoothed[j]);
        const height = smoothed[i] - baselineAt(i);
        if (height >= peakHeight * 0.1) {
            secondary.push({ wavelength: wavelengthAt(spectrum, i), height, prominence: smoothed[i] - valley });
        }
    }
    secondary.sort((a, b) => b.height - a.height);

    const edgeMargin = Math.max(2, range * 0.03);
    const nearStart = lambdaMax - start <= edgeMargin;
    const nearEnd = wavelengthAt(spectrum, n - 1) - lambdaMax <= edgeMargin;
    // A band that is still high at either end of the scan runs off the file.
    const runsOffStart = smoothed[0] - baselineAt(0) > peakHeight * 0.1;
    const runsOffEnd = smoothed[n - 1] - baselineAt(n - 1) > peakHeight * 0.1;

    const findings: Finding[] = [];
    const checks: Check[] = [];

    const saturationFlag = plateauRun >= 3;
    checks.push({
        id: 'saturation',
        title: 'Peak clipped or near saturation',
        clear: !saturationFlag,
        detail: saturationFlag
            ? `${plateauRun} points in a row are recorded at exactly the maximum value. The detector or the digitiser may have run out of range, which flattens the top and makes the peak height and width too small.`
            : 'No run of points sits at exactly the maximum, so the peak is probably not clipped.'
    });
    if (saturationFlag) {
        findings.push({
            id: 'saturation',
            title: 'Peak may be clipped',
            severity: 'warning',
            detail: `${plateauRun} points in a row are recorded at the same height at ${lambdaMax.toFixed(1)} nm. A clipped peak understates the height and narrows the measured width.`,
            reading: 'Re-run the scan with a shorter integration time or a wider slit, then check whether the peak keeps the same shape.',
        });
    }

    const baselineFlag = baselineRatio > 0.03;
    const baselineCaveat = baselineUncertain
        ? ' The quiet parts of this scan were too few to fit a baseline, so a flat baseline at the lowest point is used instead, and area and centroid are marked as not usable.'
        : '';
    checks.push({
        id: 'baseline',
        title: 'Baseline not flat',
        clear: !baselineFlag,
        detail: baselineFlag
            ? `The baseline drifts by ${Math.round(baselineSpan).toLocaleString('en-US')} counts across the scan, ${(baselineRatio * 100).toFixed(1)}% of the peak height. A drift that size pulls the width, area and centroid.${baselineCaveat}`
            : `The baseline moves by ${Math.round(baselineSpan).toLocaleString('en-US')} counts across the scan, ${(baselineRatio * 100).toFixed(1)}% of the peak height. Flat enough to leave the measurements alone.${baselineCaveat}`,
    });
    if (baselineFlag) {
        findings.push({
            id: 'baseline',
            title: 'Baseline is not flat',
            severity: 'warning',
            detail: `The baseline rises or falls by ${(baselineRatio * 100).toFixed(1)}% of the peak height between the two ends of the scan. Area and centroid are computed after subtracting it, so they depend on that fit.`,
            reading: 'Run a blank under the same conditions and subtract it, or shorten the scan to the region where the baseline sits still.',
        });
    }

    const edgeFlag = nearStart || nearEnd || runsOffStart || runsOffEnd;
    checks.push({
        id: 'edge',
        title: 'Peak at the edge of the scan range',
        clear: !edgeFlag,
        detail: edgeFlag
            ? (nearStart || nearEnd)
                ? `The maximum sits at ${lambdaMax.toFixed(1)} nm, within ${edgeMargin.toFixed(1)} nm of the ${nearStart ? 'start' : 'end'} of the scan. The other half of the band is outside the file.`
                : `The signal is still ${runsOffStart ? 'high at the start of the scan' : 'high at the end of the scan'}, so part of the band sits outside the file and the width and area are cut short.`
            : `The maximum sits ${(lambdaMax - start).toFixed(1)} nm from the start and ${(wavelengthAt(spectrum, n - 1) - lambdaMax).toFixed(1)} nm from the end of the scan, and the signal has fallen back to the baseline at both ends.`,
    });
    if (edgeFlag) {
        findings.push({
            id: 'edge',
            title: 'Peak is at the edge of the scan',
            severity: 'warning',
            detail: (nearStart || nearEnd)
                ? `The maximum is at ${lambdaMax.toFixed(1)} nm, close to the ${nearStart ? 'start' : 'end'} of the recorded range (${start} to ${wavelengthAt(spectrum, n - 1)} nm). FWHM and area are cut short there.`
                : `The band runs off the ${runsOffStart ? 'start' : 'end'} of the recorded range (${start} to ${wavelengthAt(spectrum, n - 1)} nm): the signal is still ${Math.round((Math.max(smoothed[0] - baselineAt(0), smoothed[n - 1] - baselineAt(n - 1)) / peakHeight) * 100)}% of the peak height there.`,
            reading: 'Widen the emission scan on that side and measure again, then compare the width with this file.',
        });
    }

    const multiFlag = secondary.length > 0;
    checks.push({
        id: 'peaks',
        title: 'More than one peak',
        clear: !multiFlag,
        detail: multiFlag
            ? `A second band stands at ${secondary.map((band) => `${band.wavelength.toFixed(0)} nm`).join(', ')}, the strongest at ${Math.round((secondary[0].height / peakHeight) * 100)}% of the main peak.`
            : 'One maximum stands above the baseline. No other local maximum reaches a tenth of the peak height.',
    });
    if (multiFlag) {
        findings.push({
            id: 'peaks',
            title: secondary.length > 1 ? 'Several emission bands' : 'A second emission band',
            severity: 'note',
            detail: `Besides the main peak at ${lambdaMax.toFixed(1)} nm, ${secondary.length === 1 ? 'another band sits' : 'other bands sit'} at ${secondary.map((band) => `${band.wavelength.toFixed(0)} nm (${Math.round((band.height / peakHeight) * 100)}% of the peak)`).join(', ')}. The area and centroid above are integrated over the main band only, between its half-maximum crossings, so these other bands do not enter them.`,
            reading: 'Check whether the second band belongs to the same species, to a vibronic shoulder, or to an impurity, and limit the integration window if you only want the main band.',
        });
    }

    const snrFlag = snr < 20;
    checks.push({
        id: 'snr',
        title: 'Very low signal-to-noise',
        clear: !snrFlag,
        detail: snrFlag
            ? `The peak is only about ${snr === Infinity ? 'infinitely' : snr.toFixed(0)} times the noise (noise level about ${Math.round(noise).toLocaleString('en-US')} counts). Position is still readable, width and area are not.`
            : `The peak stands about ${snr === Infinity ? 'far above' : `${snr.toFixed(0)} times`} the noise (noise level about ${Math.round(noise).toLocaleString('en-US')} counts). Clean enough for width and area.`,
    });
    if (snrFlag) {
        findings.push({
            id: 'snr',
            title: 'Signal is close to the noise',
            severity: 'warning',
            detail: `The peak is about ${snr.toFixed(0)} times the noise level. FWHM and area move a lot from scan to scan at this ratio.`,
            reading: 'Average several scans, open the slits, or raise the integration time before trusting the width.',
        });
    }

    const notes: string[] = [];
    notes.push(`Peak position is read from the smoothed curve with a parabola through the maximum and its two neighbours, so it is not snapped to the ${step} nm grid. Sampling alone limits it to ±${(step / 2).toFixed(2)} nm.`);
    if (bandpassNm !== null) {
        notes.push(`The source records a ${bandpassNm} nm bandpass. A slit of that width broadens the band, so the peak position is given as ±${(bandpassNm / 2).toFixed(2)} nm from that, combined with the step.`);
        if (slitCorrectedFwhm !== null) {
            notes.push(`FWHM corrected for the recorded bandpass is ${slitCorrectedFwhm.toFixed(1)} nm (Gaussian band and slit, an approximation); the measured width is the number in the table.`);
        }
    } else {
        notes.push('The source records no bandpass, so the width is left as measured and no slit correction is offered.');
    }
    notes.push(`Area and centroid are integrated between the half-maximum crossings${areaWindowStart !== null ? ` (${areaWindowStart.toFixed(0)}–${areaWindowEnd!.toFixed(0)} nm)` : ''}, not across the whole scan, so a second band or a sloping end does not enter them.`);
    if (baselineTilt > 0) {
        notes.push(`The baseline levels on the two sides of the band differ by ${(baselineTilt * 100).toFixed(1)}% of the peak height; the area uncertainty covers that plus the noise of the quiet stretches.`);
    }

    return {
        metrics: {
            lambdaMax,
            intensityAtMax,
            fwhm,
            fwhmLeft,
            fwhmRight,
            area,
            centroid,
            stokesShiftNm,
            stokesShiftCm,
            areaReliable: area > 0 && !baselineUncertain && fwhm !== null,
            centroidReliable: area > 0 && !baselineUncertain && fwhm !== null,
            baselineUncertain,
            rangeStart: start,
            rangeEnd: wavelengthAt(spectrum, n - 1),
            pointCount: n,
            step,
            lambdaMaxUncertainty,
            fwhmUncertainty,
            areaUncertainty,
            centroidUncertainty,
            slitCorrectedFwhm,
            bandpassNm,
            baselineTilt,
            peakShift,
            areaWindowStart,
            areaWindowEnd,
            notes,
        },
        findings,
        checks,
        curve: values.map((intensity, index) => ({ wavelength: wavelengthAt(spectrum, index), intensity })),
        smoothed,
        halfMax: fwhm === null ? null : halfMax,
        baseline: { start: baselineAt(0), end: baselineAt(n - 1), peak: baselineAt(peakIndex), span: baselineSpan },
        snr,
        noise,
    };
}

// Parses two columns of numbers, in any of the separators people paste from instruments.
export function parseSpectrum(text: string): { spectrum: Spectrum } | { error: string } {
    const rows: { wavelength: number; intensity: number }[] = [];
    let numericRows = 0;
    let outOfRange = 0;
    const lines = text.split(/\r?\n/);
    let decimalComma = 0;
    let dotDecimal = 0;
    for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        const cells = trimmed.split(/[,;\t ]+/).filter(Boolean);
        if (cells.length < 2) continue;
        const numbers: number[] = [];
        for (const cell of cells) {
            const cleaned = cell.replace(/["']/g, '');
            const parsed = Number(cleaned);
            if (Number.isFinite(parsed)) numbers.push(parsed);
        }
        if (numbers.length < 2) continue;
        const [wavelength, intensity] = numbers;
        if (!Number.isFinite(wavelength) || !Number.isFinite(intensity)) continue;
        numericRows += 1;
        if (wavelength < 100 || wavelength > 2000) {
            outOfRange += 1;
            continue;
        }
        rows.push({ wavelength, intensity });
        if (trimmed.includes(',')) decimalComma += 1;
        else dotDecimal += 1;
    }
    if (rows.length < 12) {
        if (numericRows > 0 && outOfRange >= numericRows * 0.5) {
            return { error: 'The first column does not look like nanometres: most values fall outside 100 to 2000. If it is wavenumbers in cm-1, convert it first with nm = 10,000,000 divided by cm-1.' };
        }
        return { error: `Found ${rows.length} usable rows. Paste two columns: wavelength in nm first, then intensity, one pair per line.` };
    }
    rows.sort((a, b) => a.wavelength - b.wavelength);
    const deduped = rows.filter((row, index) => index === 0 || row.wavelength > rows[index - 1].wavelength);
    if (deduped.length < 12) {
        return { error: `Found ${deduped.length} distinct wavelengths. Paste two columns: wavelength in nm first, then intensity, one pair per line.` };
    }
    const gaps: number[] = [];
    for (let index = 1; index < deduped.length; index += 1) gaps.push(deduped[index].wavelength - deduped[index - 1].wavelength);
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const step = sortedGaps[Math.floor(sortedGaps.length / 2)];
    if (!(step > 0)) return { error: 'The wavelength column does not increase. Put wavelength in the first column, smallest first.' };
    const uneven = gaps.filter((gap) => Math.abs(gap - step) > step * 0.2).length;
    const skipped = gaps.some((gap) => gap > step * 2);
    if (skipped || uneven > gaps.length * 0.1) {
        return { error: 'The wavelength steps are uneven: some rows skip ahead or repeat. Export an evenly spaced scan, or resample it first, because width, area and centroid assume even spacing.' };
    }
    return {
        spectrum: {
            start: deduped[0].wavelength,
            step,
            values: deduped.map((row) => row.intensity),
        },
    };
}
