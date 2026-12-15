// Time-resolved decay fitting: a tail fit of one to three exponentials with a constant
// background, amplitudes solved linearly for any set of lifetimes. The lifetimes are
// found by a derivative-free search in log space, so no starting guess has to be good.

export type DecayPoint = { t: number; counts: number };

export type FitOptions = {
    exponentials: 1 | 2 | 3;
    unit: string;           // label of the time axis, used in the wording only
    startPercent: number;   // fit from where the decay has fallen to this percentage of its peak
    background: boolean;
    weighting: 'uniform' | 'poisson';
};

export type LifetimeComponent = { tau: number; tauError: number | null; amplitude: number; fraction: number };

export type DecayFit = {
    components: LifetimeComponent[];
    amplitudeErrors: (number | null)[];
    background: number;
    meanTau: number;
    chiSquared: number;
    reducedChiSquared: number;
    degreesOfFreedom: number;
    fitStart: number;
    fitPoints: number;
    photons: number;
    residuals: { t: number; residual: number }[];
    curve: { t: number; counts: number }[];
    description: string;
    notes: string[];
};

export const defaultFitOptions = (): FitOptions => ({
    exponentials: 2,
    unit: 'ns',
    startPercent: 80,
    background: true,
    weighting: 'poisson',
});

const mean = (values: number[]): number => values.reduce((sum, value) => sum + value, 0) / (values.length || 1);

const solve = (matrix: number[][], vector: number[]): number[] | null => {
    const n = vector.length;
    const rows = matrix.map((line, index) => [...line, vector[index]]);
    for (let column = 0; column < n; column += 1) {
        let pivot = column;
        for (let row = column + 1; row < n; row += 1) if (Math.abs(rows[row][column]) > Math.abs(rows[pivot][column])) pivot = row;
        if (Math.abs(rows[pivot][column]) < 1e-14) return null;
        [rows[column], rows[pivot]] = [rows[pivot], rows[column]];
        const lead = rows[column][column];
        for (let j = column; j <= n; j += 1) rows[column][j] /= lead;
        for (let row = 0; row < n; row += 1) {
            if (row === column) continue;
            const factor = rows[row][column];
            if (!factor) continue;
            for (let j = column; j <= n; j += 1) rows[row][j] -= factor * rows[column][j];
        }
    }
    return rows.map((line) => line[n]);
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

// Amplitudes and background are linear once the lifetimes are fixed, so they are solved
// exactly at every trial rather than searched for.
const linearSolve = (
    times: number[],
    counts: number[],
    weights: number[],
    taus: number[],
    background: boolean,
): { amplitudes: number[]; background: number; chiSquared: number } | null => {
    const columns = taus.length + (background ? 1 : 0);
    const ata: number[][] = Array.from({ length: columns }, () => new Array(columns).fill(0));
    const atb: number[] = new Array(columns).fill(0);
    for (let index = 0; index < times.length; index += 1) {
        const row: number[] = taus.map((tau) => Math.exp(-times[index] / tau));
        if (background) row.push(1);
        const w = weights[index];
        for (let i = 0; i < columns; i += 1) {
            atb[i] += w * row[i] * counts[index];
            for (let j = 0; j < columns; j += 1) ata[i][j] += w * row[i] * row[j];
        }
    }
    const solution = solve(ata, atb);
    if (!solution) return null;
    let chiSquared = 0;
    for (let index = 0; index < times.length; index += 1) {
        const model = taus.reduce((sum, tau, at) => sum + solution[at] * Math.exp(-times[index] / tau), background ? solution[columns - 1] : 0);
        chiSquared += weights[index] * (counts[index] - model) ** 2;
    }
    return { amplitudes: solution.slice(0, taus.length), background: background ? solution[columns - 1] : 0, chiSquared };
};

const nelderMead = (objective: (x: number[]) => number, start: number[], step: number, iterations = 600): number[] => {
    const n = start.length;
    let simplex = [start, ...start.map((_, index) => start.map((value, at) => (at === index ? value + step : value)))];
    let values = simplex.map(objective);
    for (let iteration = 0; iteration < iterations; iteration += 1) {
        const order = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value);
        simplex = order.map((item) => simplex[item.index]);
        values = order.map((item) => item.value);
        const centroid = new Array(n).fill(0);
        for (let i = 0; i < n; i += 1) for (let j = 0; j < n; j += 1) centroid[j] += simplex[i][j] / n;
        const reflected = centroid.map((value, index) => value + (value - simplex[n][index]));
        const reflectedValue = objective(reflected);
        if (reflectedValue < values[0]) {
            const expanded = centroid.map((value, index) => value + 2 * (value - simplex[n][index]));
            const expandedValue = objective(expanded);
            if (expandedValue < reflectedValue) { simplex[n] = expanded; values[n] = expandedValue; }
            else { simplex[n] = reflected; values[n] = reflectedValue; }
        } else if (reflectedValue < values[n - 1]) {
            simplex[n] = reflected;
            values[n] = reflectedValue;
        } else {
            const contracted = centroid.map((value, index) => value + 0.5 * (simplex[n][index] - value));
            const contractedValue = objective(contracted);
            if (contractedValue < values[n]) { simplex[n] = contracted; values[n] = contractedValue; }
            else {
                for (let i = 1; i <= n; i += 1) {
                    simplex[i] = simplex[i].map((value, index) => simplex[0][index] + 0.5 * (value - simplex[0][index]));
                    values[i] = objective(simplex[i]);
                }
            }
        }
    }
    const best = values.map((value, index) => ({ value, index })).sort((a, b) => a.value - b.value)[0];
    return simplex[best.index];
};

const pickStart = (times: number[], counts: number[], percent: number): number => {
    const peakIndex = counts.reduce((best, value, index) => (value > counts[best] ? index : best), 0);
    const level = counts[peakIndex] * (percent / 100);
    for (let index = peakIndex; index < counts.length; index += 1) if (counts[index] <= level) return times[index];
    return times[Math.min(counts.length - 1, peakIndex + 1)];
};

export const fitDecay = (points: DecayPoint[], options: FitOptions): DecayFit | { error: string } => {
    const clean = points.filter((point) => Number.isFinite(point.t) && Number.isFinite(point.counts)).sort((a, b) => a.t - b.t);
    if (clean.length < 8) return { error: 'A decay needs at least eight points to fit anything.' };
    const peak = Math.max(...clean.map((point) => point.counts));
    const tail = mean(clean.slice(-5).map((point) => point.counts));
    if (!(peak > 0) || (peak - tail) / peak < 0.15) {
        return { error: 'These counts do not fall by more than 15% from their peak, so there is no decay to fit. A lifetime screen needs counts that fall with time.' };
    }
    const startTime = pickStart(clean.map((point) => point.t), clean.map((point) => point.counts), options.startPercent);
    const window = clean.filter((point) => point.t >= startTime);
    if (window.length < 6 + 2 * options.exponentials) {
        return { error: `Only ${window.length} points fall after ${startTime} ${options.unit}. Fit from earlier in the decay, or use fewer exponentials.` };
    }
    const times = window.map((point) => point.t);
    const counts = window.map((point) => point.counts);
    const scale = Math.max(...counts) || 1;
    const normalised = counts.map((value) => value / scale);
    const weights = options.weighting === 'poisson'
        ? counts.map((value) => (scale * scale) / Math.max(value, 1))
        : counts.map(() => scale * scale);

    const span = times[times.length - 1] - times[0] || 1;
    const guesses: number[][] = [];
    const fractions = [0.04, 0.08, 0.14, 0.24, 0.4, 0.62, 0.9];
    const combos = (count: number): number[][] => {
        if (count === 1) return fractions.map((value) => [value]);
        const result: number[][] = [];
        for (let a = 0; a < fractions.length; a += 1) {
            for (let b = a + 1; b < fractions.length; b += 1) {
                if (count === 2) result.push([fractions[a], fractions[b]]);
                else for (let c = b + 1; c < fractions.length; c += 1) result.push([fractions[a], fractions[b], fractions[c]]);
            }
        }
        return result;
    };
    for (const combo of combos(options.exponentials)) {
        guesses.push(combo.map((value) => Math.log(span * value + 1e-6)));
    }

    let best: { taus: number[]; amplitudes: number[]; background: number; chiSquared: number } | null = null;
    const lower = Math.log(span / 400);
    const upper = Math.log(span * 6);
    const objective = (parameters: number[]): number => {
        if (parameters.some((value) => value < lower || value > upper)) return Number.POSITIVE_INFINITY;
        const taus = parameters.map((value) => Math.exp(value));
        const solution = linearSolve(times, normalised, weights, taus, options.background);
        if (!solution) return Number.POSITIVE_INFINITY;
        if (solution.amplitudes.some((value) => value < -0.02)) return Number.POSITIVE_INFINITY;
        if (options.background && solution.background < -0.02) return Number.POSITIVE_INFINITY;
        return solution.chiSquared;
    };

    for (const guess of guesses) {
        const found = nelderMead(objective, guess, 0.6);
        const taus = found.map((value) => Math.exp(value));
        const solution = linearSolve(times, normalised, weights, taus, options.background);
        if (!solution) continue;
        if (solution.amplitudes.some((value) => value < -0.02)) continue;
        if (options.background && solution.background < -0.02) continue;
        if (!best || solution.chiSquared < best.chiSquared) {
            best = { taus, amplitudes: solution.amplitudes, background: solution.background, chiSquared: solution.chiSquared };
        }
    }

    if (!best) {
        return { error: 'No set of one to three exponential lifetimes fits this decay without negative amplitudes. Check the file is a decay with falling counts, not a rise.' };
    }

    const order = best.taus.map((tau, index) => ({ tau, amplitude: best!.amplitudes[index] })).sort((a, b) => a.tau - b.tau);
    const total = order.reduce((sum, item) => sum + Math.abs(item.amplitude), 0) || 1;

    // Uncertainties from the curvature of the fit at its minimum, in log-lifetime space.
    const parameters = order.map((item) => Math.log(item.tau));
    const step = 0.05;
    const hessian: number[][] = parameters.map(() => new Array(parameters.length).fill(0));
    const at = (values: number[]): number => {
        if (values.some((value) => value < lower || value > upper)) return Number.POSITIVE_INFINITY;
        const taus = values.map((value) => Math.exp(value));
        const solution = linearSolve(times, normalised, weights, taus, options.background);
        return solution ? solution.chiSquared : Number.POSITIVE_INFINITY;
    };
    const centre = at(parameters);
    const shifted = (index: number, delta: number, second = -1, secondDelta = 0): number[] =>
        parameters.map((value, at) => (at === index ? value + delta : at === second ? value + secondDelta : value));
    for (let i = 0; i < parameters.length; i += 1) {
        for (let j = 0; j < parameters.length; j += 1) {
            if (i === j) {
                hessian[i][j] = (at(shifted(i, step)) - 2 * centre + at(shifted(i, -step))) / (step * step);
            } else {
                hessian[i][j] = (at(shifted(i, step, j, step)) - at(shifted(i, step, j, -step)) - at(shifted(i, -step, j, step)) + at(shifted(i, -step, j, -step))) / (4 * step * step);
            }
        }
    }
    const inverse = invert(hessian);
    const dof = times.length - (2 * order.length + (options.background ? 1 : 0));
    const reduced = dof > 0 ? best.chiSquared / dof : Number.NaN;
    const components: LifetimeComponent[] = order.map((item, index) => {
        let error: number | null = null;
        if (inverse && Number.isFinite(inverse[index][index]) && inverse[index][index] > 0) {
            error = Math.abs(item.tau * Math.sqrt(2 * inverse[index][index]));
        } else if (hessian[index][index] > 0) {
            // The lifetimes are coupled too strongly to invert together; the curvature of
            // this one on its own still gives an honest, if optimistic, uncertainty.
            error = Math.abs(item.tau * Math.sqrt(2 / hessian[index][index]));
        }
        return {
            tau: item.tau,
            tauError: error,
            amplitude: item.amplitude * scale,
            fraction: Math.abs(item.amplitude) / total,
        };
    });

    const intensitySum = components.reduce((sum, item) => sum + item.amplitude * item.tau, 0);
    const amplitudeErrors: (number | null)[] = (() => {
        const columns = order.length + (options.background ? 1 : 0);
        const ata: number[][] = Array.from({ length: columns }, () => new Array(columns).fill(0));
        for (let index = 0; index < times.length; index += 1) {
            const row = order.map((item) => Math.exp(-times[index] / item.tau));
            if (options.background) row.push(1);
            const w = weights[index];
            for (let i = 0; i < columns; i += 1) for (let j = 0; j < columns; j += 1) ata[i][j] += w * row[i] * row[j];
        }
        const covariance = invert(ata);
        if (!covariance || !Number.isFinite(reduced)) return order.map(() => null);
        return order.map((_, index) => {
            const value = covariance[index][index] * reduced * scale * scale;
            return Number.isFinite(value) && value > 0 ? Math.sqrt(value) : null;
        });
    })();

    const meanTau = intensitySum !== 0
        ? components.reduce((sum, item) => sum + item.amplitude * item.tau * item.tau, 0) / intensitySum
        : Number.NaN;
    const residuals = times.map((time, index) => {
        const model = components.reduce((sum, item) => sum + (item.amplitude / scale) * Math.exp(-time / item.tau), best!.background);
        return { t: time, residual: counts[index] - model * scale };
    });
    const curve = times.map((time) => ({
        t: time,
        counts: components.reduce((sum, item) => sum + item.amplitude * Math.exp(-time / item.tau), best!.background * scale),
    }));

    const notes: string[] = [];
    notes.push('This is a tail fit: it starts after the peak and ignores the instrument response, so a lifetime shorter than the response width cannot be trusted even if the fit converges.');
    if (components.some((item) => item.tauError !== null && item.tauError > item.tau * 0.5)) {
        notes.push('At least one lifetime is less well determined than half its own value: the fit cannot separate it from its neighbour on these data.');
    }
    if (components.some((item) => item.amplitude < 0)) {
        notes.push('A negative amplitude means that component rises rather than decays; read it as a correction term, not a species.');
    }
    if (Number.isFinite(reduced) && reduced > 2) {
        notes.push(`The reduced chi-square is ${reduced.toFixed(2)}, well above one: the model does not describe these points to within the counting noise.`);
    }
    notes.push('Chi-square here is the weighted sum of squared residuals with Poisson weights, so its absolute value depends on the counts, not only on the fit.');
    if (options.unit === 'channel') {
        notes.push('The time axis is in channels, so a lifetime is in channels too until the channel width is known: multiply by the nanoseconds per channel to get a real time.');
    }

    const unit = options.unit === 'channel' ? 'channels' : options.unit;
    const description = `${options.exponentials} exponential${options.exponentials === 1 ? '' : 's'}${options.background ? ' plus a constant background' : ', no background'}, fitted from ${startTime} ${unit} (${options.startPercent}% of the peak) over ${times.length} points, ${options.weighting === 'poisson' ? 'Poisson weights' : 'unweighted'}.`;

    return {
        components,
        amplitudeErrors,
        background: best.background * scale,
        meanTau,
        chiSquared: best.chiSquared,
        reducedChiSquared: reduced,
        degreesOfFreedom: dof,
        fitStart: startTime,
        fitPoints: times.length,
        photons: counts.reduce((sum, value) => sum + value, 0),
        residuals,
        curve,
        description,
        notes,
    };
};
