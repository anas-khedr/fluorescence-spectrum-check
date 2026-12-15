// Multivariate calibration: principal component regression and partial least squares
// (PLS-1) on a set of spectra with reference values, with leave-one-out cross-validation
// to choose how many components the data actually support.

export type CalibrationSample = { label: string; reference: number; intensities: number[] };

export type CalibrationTable = {
    wavelengths: number[];
    samples: CalibrationSample[];
    notes: string[];
};

export type CalibrationModel = {
    method: 'pcr' | 'pls';
    components: number;
    coefficients: number[];
    intercept: number;
    xMean: number[];
    predictions: { label: string; reference: number; predicted: number; residual: number }[];
    r2: number;
    rmsec: number;
    rmsecv: number;
    cvCurve: { components: number; rmsecv: number }[];
    description: string;
    notes: string[];
};

const numeric = (cell: string): number | null => {
    const cleaned = cell.replace(/\u00a0/g, '').trim();
    if (!cleaned) return null;
    const normalised = cleaned.includes(',') && !cleaned.includes('.')
        ? cleaned.replace(',', '.')
        : cleaned.replace(/,/g, '');
    const value = Number(normalised);
    return Number.isFinite(value) ? value : null;
};

export const parseCalibrationTable = (text: string): CalibrationTable | { error: string } => {
    const lines = text.split(/\r?\n/).map((line) => line.trim()).filter((line) => line.length > 0);
    if (lines.length < 4) return { error: 'A calibration needs a header row and at least three samples, one per line.' };
    const delimiter = ['\t', ';', ',', '|'].find((token) => lines[0].split(token).length > 3) ?? ',';
    const cells = (line: string) => line.split(delimiter).map((cell) => cell.replace(/^["'\s]+|["'\s]+$/g, ''));

    const header = cells(lines[0]);
    const numbers = header.map(numeric);
    const numericHeader = numbers.filter((value) => value !== null).length;
    const firstIsNumber = numeric(header[0]) !== null;
    const labelOffset = firstIsNumber ? 0 : 1;
    const referenceColumn = labelOffset; // label, reference, then intensities
    const wavelengths: number[] = [];
    for (let index = referenceColumn + 1; index < header.length; index += 1) {
        const value = numeric(header[index]);
        if (value === null) break;
        wavelengths.push(value);
    }
    if (wavelengths.length < 3) {
        return { error: 'The header row needs the wavelengths across it, one per intensity column. Put a name in the first column, the reference value in the second, then the wavelengths.' };
    }
    if (numericHeader < wavelengths.length) return { error: 'Some header cells are not numbers, so the wavelength axis is incomplete.' };

    const samples: CalibrationSample[] = [];
    const notes: string[] = [];
    for (let index = 1; index < lines.length; index += 1) {
        const row = cells(lines[index]);
        const reference = numeric(row[referenceColumn] ?? '');
        if (reference === null) {
            return { error: `Line ${index + 1} has no reference value in column ${referenceColumn + 1}.` };
        }
        const intensities = wavelengths.map((_, at) => numeric(row[referenceColumn + 1 + at] ?? ''));
        if (intensities.some((value) => value === null)) {
            return { error: `Line ${index + 1} does not carry an intensity for every wavelength.` };
        }
        samples.push({
            label: labelOffset ? row[0] || `Sample ${samples.length + 1}` : `Sample ${samples.length + 1}`,
            reference,
            intensities: intensities as number[],
        });
    }
    if (samples.length < 3) return { error: 'At least three samples are needed to calibrate anything.' };
    const references = new Set(samples.map((sample) => sample.reference));
    if (references.size < 3) return { error: 'The reference values repeat so little of the range is covered: at least three different reference values are needed.' };
    if (samples[0].intensities.length !== wavelengths.length) return { error: 'The rows and the wavelength header do not have the same number of columns.' };
    notes.push(`${samples.length} samples, ${wavelengths.length} wavelengths from ${wavelengths[0]} to ${wavelengths[wavelengths.length - 1]}.`);

    return { wavelengths, samples, notes };
};

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

const centre = (matrix: number[][]): { centred: number[][]; means: number[] } => {
    const width = matrix[0].length;
    const means = new Array(width).fill(0);
    for (const row of matrix) for (let index = 0; index < width; index += 1) means[index] += row[index] / matrix.length;
    return { centred: matrix.map((row) => row.map((value, index) => value - means[index])), means };
};

// One PLS-1 component by NIPALS, deflating both blocks in place.
const plsComponent = (x: number[][], y: number[]): { t: number[]; p: number[]; q: number; w: number[] } | null => {
    const width = x[0].length;
    let w = new Array(width).fill(0);
    for (let row = 0; row < x.length; row += 1) for (let column = 0; column < width; column += 1) w[column] += x[row][column] * y[row];
    const norm = Math.sqrt(w.reduce((sum, value) => sum + value * value, 0));
    if (norm < 1e-12) return null;
    w = w.map((value) => value / norm);
    for (let iteration = 0; iteration < 100; iteration += 1) {
        const t = x.map((row) => row.reduce((sum, value, column) => sum + value * w[column], 0));
        const tt = t.reduce((sum, value) => sum + value * value, 0);
        if (tt < 1e-14) return null;
        const p = new Array(width).fill(0);
        for (let row = 0; row < x.length; row += 1) for (let column = 0; column < width; column += 1) p[column] += x[row][column] * t[row] / tt;
        const q = y.reduce((sum, value, row) => sum + value * t[row], 0) / tt;
        const pNorm = Math.sqrt(p.reduce((sum, value) => sum + value * value, 0));
        if (pNorm < 1e-12) return null;
        const newW = p.map((value) => value / pNorm);
        const change = newW.reduce((sum, value, index) => sum + Math.abs(value - w[index]), 0);
        w = newW;
        if (change < 1e-10) break;
    }
    const t = x.map((row) => row.reduce((sum, value, column) => sum + value * w[column], 0));
    const tt = t.reduce((sum, value) => sum + value * value, 0);
    const p = new Array(width).fill(0);
    for (let row = 0; row < x.length; row += 1) for (let column = 0; column < width; column += 1) p[column] += x[row][column] * t[row] / tt;
    const q = y.reduce((sum, value, row) => sum + value * t[row], 0) / tt;
    for (let row = 0; row < x.length; row += 1) {
        for (let column = 0; column < width; column += 1) x[row][column] -= t[row] * p[column];
        y[row] -= t[row] * q;
    }
    return { t, p, q, w };
};

const plsFit = (xRaw: number[][], yRaw: number[], components: number): { coefficients: number[]; intercept: number } | null => {
    const { centred, means } = centre(xRaw);
    const yMean = mean(yRaw);
    const x = centred.map((row) => [...row]);
    const y = yRaw.map((value) => value - yMean);
    const weights: number[][] = [];
    const loadings: number[][] = [];
    const qs: number[] = [];
    for (let component = 0; component < components; component += 1) {
        const step = plsComponent(x, y);
        if (!step) break;
        weights.push(step.w);
        loadings.push(step.p);
        qs.push(step.q);
    }
    if (!weights.length) return null;
    const used = weights.length;
    // b = W (P^T W)^-1 q
    const ptw: number[][] = Array.from({ length: used }, (_, i) => Array.from({ length: used }, (_, j) => loadings[i].reduce((sum, value, k) => sum + value * weights[j][k], 0)));
    const inverse = invert(ptw);
    if (!inverse) return null;
    const coefficients = new Array(x[0].length).fill(0);
    for (let column = 0; column < coefficients.length; column += 1) {
        for (let i = 0; i < used; i += 1) {
            let scale = 0;
            for (let j = 0; j < used; j += 1) scale += inverse[i][j] * qs[j];
            coefficients[column] += weights[i][column] * scale;
        }
    }
    const intercept = yMean - coefficients.reduce((sum, value, index) => sum + value * means[index], 0);
    return { coefficients, intercept };
};

const invert = (matrix: number[][]): number[][] | null => {
    const n = matrix.length;
    const rows = matrix.map((line, index) => [...line, ...Array.from({ length: n }, (_, column) => (column === index ? 1 : 0))]);
    for (let column = 0; column < n; column += 1) {
        let pivot = column;
        for (let row = column + 1; row < n; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
        if (Math.abs(rows[pivot][column]) < 1e-14) return null;
        [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
        const lead = rows[column][column];
        for (let j = 0; j < 2 * n; j += 1) rows[column][j] /= lead;
        for (let row = 0; row < n; row += 1) {
            if (row === column) continue;
            const factor = rows[row][column];
            if (!factor) continue;
            for (let j = 0; j < 2 * n; j += 1) rows[row][j] -= factor * rows[column][j];
        }
    }
    return rows.map((line) => line.slice(n));
};

const pcrFit = (xRaw: number[][], yRaw: number[], components: number): { coefficients: number[]; intercept: number } | null => {
    const { centred, means } = centre(xRaw);
    const yMean = mean(yRaw);
    const x = centred.map((row) => [...row]);
    const scores: number[][] = [];
    for (let component = 0; component < components; component += 1) {
        // NIPALS principal component of the deflated block.
        let t = x.map((row) => row[0] ?? 0);
        let loadings = new Array(x[0].length).fill(0);
        for (let iteration = 0; iteration < 200; iteration += 1) {
            const tt = t.reduce((sum, value) => sum + value * value, 0);
            if (tt < 1e-14) break;
            loadings = new Array(x[0].length).fill(0);
            for (let row = 0; row < x.length; row += 1) for (let column = 0; column < x[0].length; column += 1) loadings[column] += x[row][column] * t[row] / tt;
            const norm = Math.sqrt(loadings.reduce((sum, value) => sum + value * value, 0));
            if (norm < 1e-12) break;
            loadings = loadings.map((value) => value / norm);
            t = x.map((row) => row.reduce((sum, value, column) => sum + value * loadings[column], 0));
        }
        const tt = t.reduce((sum, value) => sum + value * value, 0);
        if (tt < 1e-14) break;
        scores.push(t);
        for (let row = 0; row < x.length; row += 1) for (let column = 0; column < x[0].length; column += 1) x[row][column] -= t[row] * loadings[column];
    }
    if (!scores.length) return null;
    const used = scores.length;
    const y = yRaw.map((value) => value - yMean);
    const ttt: number[][] = Array.from({ length: used }, (_, i) => Array.from({ length: used }, (_, j) => scores[i].reduce((sum, value, row) => sum + value * scores[j][row], 0)));
    const inverse = invert(ttt);
    if (!inverse) return null;
    const beta = new Array(used).fill(0);
    for (let i = 0; i < used; i += 1) {
        let rhs = 0;
        for (let row = 0; row < y.length; row += 1) rhs += scores[i][row] * y[row];
        beta[i] = rhs;
    }
    const scaled = new Array(used).fill(0);
    for (let i = 0; i < used; i += 1) for (let j = 0; j < used; j += 1) scaled[i] += inverse[i][j] * beta[j];
    // Rebuild the loadings to map scores back to the original columns.
    const full = pcrLoadings(xRaw, used);
    if (!full) return null;
    const coefficients = new Array(xRaw[0].length).fill(0);
    for (let i = 0; i < used; i += 1) for (let column = 0; column < coefficients.length; column += 1) coefficients[column] += scaled[i] * full[i][column];
    const intercept = yMean - coefficients.reduce((sum, value, index) => sum + value * means[index], 0);
    return { coefficients, intercept };
};

const pcrLoadings = (xRaw: number[][], components: number): number[][] | null => {
    const { centred } = centre(xRaw);
    const x = centred.map((row) => [...row]);
    const loadings: number[][] = [];
    for (let component = 0; component < components; component += 1) {
        let t = x.map((row) => row[0] ?? 0);
        let loading = new Array(x[0].length).fill(0);
        for (let iteration = 0; iteration < 200; iteration += 1) {
            const tt = t.reduce((sum, value) => sum + value * value, 0);
            if (tt < 1e-14) break;
            loading = new Array(x[0].length).fill(0);
            for (let row = 0; row < x.length; row += 1) for (let column = 0; column < x[0].length; column += 1) loading[column] += x[row][column] * t[row] / tt;
            const norm = Math.sqrt(loading.reduce((sum, value) => sum + value * value, 0));
            if (norm < 1e-12) break;
            loading = loading.map((value) => value / norm);
            t = x.map((row) => row.reduce((sum, value, column) => sum + value * loading[column], 0));
        }
        loadings.push(loading);
        for (let row = 0; row < x.length; row += 1) for (let column = 0; column < x[0].length; column += 1) x[row][column] -= t[row] * loading[column];
    }
    return loadings;
};

const predictWith = (sample: number[], coefficients: number[], intercept: number): number =>
    intercept + sample.reduce((sum, value, index) => sum + value * coefficients[index], 0);

const rms = (values: number[]): number => Math.sqrt(values.reduce((sum, value) => sum + value * value, 0) / (values.length || 1));

export const calibrate = (
    samples: CalibrationSample[],
    method: 'pcr' | 'pls',
    requested: number | 'auto',
): CalibrationModel | { error: string } => {
    const x = samples.map((sample) => sample.intensities);
    const y = samples.map((sample) => sample.reference);
    const width = x[0].length;
    if (x.some((row) => row.length !== width)) return { error: 'The samples do not all have the same number of wavelengths.' };
    if (samples.length < 4) return { error: 'At least four samples are needed before cross-validation means anything.' };
    const maximum = Math.min(samples.length - 2, width, 10);
    if (maximum < 1) return { error: 'Not enough samples or wavelengths to fit a component.' };

    const fit = method === 'pls' ? plsFit : pcrFit;
    const curve: { components: number; rmsecv: number }[] = [];
    for (let components = 1; components <= maximum; components += 1) {
        const errors: number[] = [];
        for (let held = 0; held < samples.length; held += 1) {
            const trainX = x.filter((_, index) => index !== held);
            const trainY = y.filter((_, index) => index !== held);
            const model = fit(trainX, trainY, components);
            if (!model) { errors.push(0); continue; }
            errors.push(predictWith(x[held], model.coefficients, model.intercept) - y[held]);
        }
        curve.push({ components, rmsecv: rms(errors) });
    }
    const chosen = requested === 'auto'
        ? curve.reduce((best, item) => (item.rmsecv < best.rmsecv ? item : best), curve[0]).components
        : Math.max(1, Math.min(requested, maximum));
    const model = fit(x, y, chosen);
    if (!model) return { error: 'The calibration could not be solved on these data. Check the samples vary in intensity and the reference values vary with them.' };

    const predictions = samples.map((sample) => {
        const predicted = predictWith(sample.intensities, model.coefficients, model.intercept);
        return { label: sample.label, reference: sample.reference, predicted, residual: predicted - sample.reference };
    });
    const residuals = predictions.map((item) => item.residual);
    const yMean = mean(y);
    const total = y.reduce((sum, value) => sum + (value - yMean) ** 2, 0);
    const r2 = total > 0 ? 1 - residuals.reduce((sum, value) => sum + value * value, 0) / total : Number.NaN;
    const cvAt = curve.find((item) => item.components === chosen) ?? curve[curve.length - 1];

    const notes: string[] = [];
    notes.push('Cross-validation is leave-one-out: each sample is predicted by a model built without it, which is what the cross-validated error reports.');
    if (chosen === maximum && maximum > 1) notes.push('The error kept falling up to the most components the data allow, so the chosen count is a ceiling rather than a clear minimum. More samples would settle it.');
    if (samples.length < 8) notes.push(`With ${samples.length} samples, a cross-validated error is a rough guide, not a validated method.`);
    if (r2 < 0.9) notes.push(`R squared is ${r2.toFixed(2)}: the spectra do not explain most of the variation in the reference values.`);

    return {
        method,
        components: chosen,
        coefficients: model.coefficients,
        intercept: model.intercept,
        xMean: centre(x).means,
        predictions,
        r2,
        rmsec: rms(residuals),
        rmsecv: cvAt.rmsecv,
        cvCurve: curve,
        description: `${method === 'pls' ? 'PLS-1' : 'PCR'} with ${chosen} component${chosen === 1 ? '' : 's'}, chosen ${requested === 'auto' ? 'by leave-one-out cross-validation' : 'by hand'}, on ${samples.length} samples and ${width} wavelengths.`,
        notes,
    };
};

export const predictSample = (model: CalibrationModel, intensities: number[]): number =>
    predictWith(intensities, model.coefficients, model.intercept);
