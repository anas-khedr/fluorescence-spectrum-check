import React, { useEffect, useMemo, useRef, useState } from 'react';
import type { MatrixImport } from './importing';
import { analyze, type Analysis } from './analysis';

// A small ramp that stays readable on the dark theme: navy, teal, green, amber.
const RAMP: { at: number; rgb: [number, number, number] }[] = [
    { at: 0, rgb: [10, 16, 32] },
    { at: 0.25, rgb: [16, 78, 120] },
    { at: 0.5, rgb: [24, 158, 150] },
    { at: 0.72, rgb: [120, 200, 110] },
    { at: 0.88, rgb: [240, 200, 90] },
    { at: 1, rgb: [252, 240, 200] },
];

const colourAt = (t: number): [number, number, number] => {
    const value = Math.min(1, Math.max(0, t));
    for (let index = 1; index < RAMP.length; index += 1) {
        const low = RAMP[index - 1];
        const high = RAMP[index];
        if (value <= high.at) {
            const f = (value - low.at) / (high.at - low.at || 1);
            return [
                Math.round(low.rgb[0] + (high.rgb[0] - low.rgb[0]) * f),
                Math.round(low.rgb[1] + (high.rgb[1] - low.rgb[1]) * f),
                Math.round(low.rgb[2] + (high.rgb[2] - low.rgb[2]) * f),
            ];
        }
    }
    return RAMP[RAMP.length - 1].rgb;
};

const niceTicks = (min: number, max: number, count: number): number[] => {
    const span = max - min;
    if (!(span > 0)) return [min];
    const rough = span / count;
    const magnitude = 10 ** Math.floor(Math.log10(rough));
    const candidates = [1, 2, 2.5, 5, 10].map((factor) => factor * magnitude);
    const step = candidates.find((value) => value >= rough) ?? candidates[candidates.length - 1];
    const ticks: number[] = [];
    for (let value = Math.ceil(min / step) * step; value <= max + 1e-9; value += step) ticks.push(Number(value.toFixed(4)));
    return ticks;
};

const sliceOf = (matrix: MatrixImport, index: number): { start: number; step: number; values: number[] } => {
    const values = matrix.z.map((row) => row[index]);
    const step = matrix.em.length > 1 ? matrix.em[1] - matrix.em[0] : 1;
    return { start: matrix.em[0], step, values };
};

export const EemView = ({
    matrix,
    name,
    onSaveSlice,
}: {
    matrix: MatrixImport;
    name: string;
    onSaveSlice?: (slice: { excitation: number; analysis: Analysis; spectrum: { start: number; step: number; values: number[] } }) => void;
}) => {
    const heat = useRef<HTMLCanvasElement | null>(null);
    const surface = useRef<HTMLCanvasElement | null>(null);
    const [sliceIndex, setSliceIndex] = useState(() => {
        let best = 0;
        let value = -Infinity;
        matrix.z.forEach((row, index) => {
            const max = Math.max(...row);
            if (max > value) { value = max; best = index; }
        });
        return best;
    });
    const [view, setView] = useState<'map' | 'surface'>('map');

    const flat = useMemo(() => matrix.z.flat(), [matrix]);
    const min = Math.min(...flat);
    const max = Math.max(...flat);

    useEffect(() => {
        const element = heat.current;
        if (!element || view !== 'map') return;
        const context = element.getContext('2d');
        if (!context) return;
        const w = element.width;
        const h = element.height;
        context.clearRect(0, 0, w, h);
        const cw = w / matrix.ex.length;
        const ch = h / matrix.em.length;
        for (let row = 0; row < matrix.em.length; row += 1) {
            for (let column = 0; column < matrix.ex.length; column += 1) {
                const [r, g, b] = colourAt((matrix.z[row][column] - min) / (max - min || 1));
                context.fillStyle = `rgb(${r},${g},${b})`;
                context.fillRect(column * cw, h - (row + 1) * ch, Math.ceil(cw) + 0.5, Math.ceil(ch) + 0.5);
            }
        }
        // The excitation-equals-emission diagonal is where first-order scatter sits.
        context.strokeStyle = 'rgba(255,255,255,0.35)';
        context.setLineDash([4, 4]);
        context.lineWidth = 1;
        context.beginPath();
        let started = false;
        for (let row = 0; row < matrix.em.length; row += 1) {
            const em = matrix.em[row];
            const column = matrix.ex.findIndex((value) => Math.abs(value - em) <= (matrix.ex[1] - matrix.ex[0]) / 2);
            if (column < 0) continue;
            const x = (column + 0.5) * cw;
            const y = h - (row + 0.5) * ch;
            if (!started) { context.moveTo(x, y); started = true; } else context.lineTo(x, y);
        }
        context.stroke();
        context.setLineDash([]);
    }, [matrix, min, max, view]);

    useEffect(() => {
        const element = surface.current;
        if (!element || view !== 'surface') return;
        const context = element.getContext('2d');
        if (!context) return;
        const w = element.width;
        const h = element.height;
        context.clearRect(0, 0, w, h);
        const nx = matrix.ex.length;
        const ny = matrix.em.length;
        const exMin = matrix.ex[0];
        const exMax = matrix.ex[nx - 1];
        const emMin = matrix.em[0];
        const emMax = matrix.em[ny - 1];
        const scale = Math.min(w * 0.82, h * 1.25);
        const depth = scale * 0.62;
        const project = (ex: number, em: number, z: number): { x: number; y: number; depth: number } => {
            const u = (ex - exMin) / (exMax - exMin || 1);
            const v = (em - emMin) / (emMax - emMin || 1);
            const height = ((z - min) / (max - min || 1)) * scale * 0.5;
            const x = w * 0.5 + (u - 0.5) * scale + (v - 0.5) * depth * 0.62;
            const y = h * 0.78 - height - (v - 0.5) * depth * 0.78;
            return { x, y, depth: v };
        };
        type Quad = { points: { x: number; y: number }[]; depth: number; z: number };
        const quads: Quad[] = [];
        const stepX = Math.max(1, Math.floor(nx / 90));
        const stepY = Math.max(1, Math.floor(ny / 90));
        for (let row = 0; row < ny - 1; row += stepY) {
            for (let column = 0; column < nx - 1; column += stepX) {
                const corners = [
                    project(matrix.ex[column], matrix.em[row], matrix.z[row][column]),
                    project(matrix.ex[Math.min(nx - 1, column + stepX)], matrix.em[row], matrix.z[row][Math.min(nx - 1, column + stepX)]),
                    project(matrix.ex[Math.min(nx - 1, column + stepX)], matrix.em[Math.min(ny - 1, row + stepY)], matrix.z[Math.min(ny - 1, row + stepY)][Math.min(nx - 1, column + stepX)]),
                    project(matrix.ex[column], matrix.em[Math.min(ny - 1, row + stepY)], matrix.z[Math.min(ny - 1, row + stepY)][column]),
                ];
                const average = (matrix.z[row][column] + matrix.z[row][Math.min(nx - 1, column + stepX)] + matrix.z[Math.min(ny - 1, row + stepY)][Math.min(nx - 1, column + stepX)] + matrix.z[Math.min(ny - 1, row + stepY)][column]) / 4;
                quads.push({ points: corners.map((corner) => ({ x: corner.x, y: corner.y })), depth: corners.reduce((sum, corner) => sum + corner.depth, 0) / 4, z: average });
            }
        }
        quads.sort((a, b) => a.depth - b.depth);
        for (const quad of quads) {
            const [r, g, b] = colourAt((quad.z - min) / (max - min || 1));
            context.beginPath();
            context.moveTo(quad.points[0].x, quad.points[0].y);
            for (let index = 1; index < quad.points.length; index += 1) context.lineTo(quad.points[index].x, quad.points[index].y);
            context.closePath();
            context.fillStyle = `rgb(${r},${g},${b})`;
            context.fill();
            context.strokeStyle = 'rgba(0,0,0,0.18)';
            context.stroke();
        }
    }, [matrix, min, max, view]);

    const slice = useMemo(() => sliceOf(matrix, sliceIndex), [matrix, sliceIndex]);
    const sliceAnalysis = useMemo(() => analyze(slice, matrix.ex[sliceIndex], null), [slice, matrix.ex, sliceIndex]);
    const sliceMetrics = 'error' in sliceAnalysis ? null : sliceAnalysis.metrics;
    // A coarse matrix can leave a row with too few points for width and area. The peak
    // is still readable straight off the row, so report that rather than an error.
    const slicePeak = useMemo(() => {
        let best = 0;
        slice.values.forEach((value, index) => { if (value > slice.values[best]) best = index; });
        return { wavelength: matrix.em[best], intensity: slice.values[best] };
    }, [slice, matrix.em]);

    const globalMax = useMemo(() => {
        let best = { ex: matrix.ex[0], em: matrix.em[0], value: -Infinity };
        matrix.z.forEach((row, emIndex) => {
            row.forEach((value, exIndex) => {
                if (value > best.value) best = { ex: matrix.ex[exIndex], em: matrix.em[emIndex], value };
            });
        });
        return best;
    }, [matrix]);

    const xTicks = niceTicks(matrix.ex[0], matrix.ex[matrix.ex.length - 1], 5);
    const yTicks = niceTicks(matrix.em[0], matrix.em[matrix.em.length - 1], 5);
    const scatterNote = (() => {
        // First-order scatter sits where emission equals excitation; flag it when the
        // brightest cells run along that line rather than in a band.
        const exStep = matrix.ex.length > 1 ? matrix.ex[1] - matrix.ex[0] : 1;
        let onDiagonal = 0;
        matrix.z.forEach((row, emIndex) => {
            row.forEach((value, exIndex) => {
                if (value > max * 0.9 && Math.abs(matrix.em[emIndex] - matrix.ex[exIndex]) <= exStep * 1.5) onDiagonal += 1;
            });
        });
        return onDiagonal >= 2
            ? 'The brightest cells sit on the line where excitation equals emission, which is first-order scatter from the excitation beam. Read the band below that line.'
            : null;
    })();

    return (
        <div className="eem">
            <section className="card" aria-label="Excitation-emission map">
                <div className="card-head">
                    <span className="eyebrow">Excitation-emission map</span>
                    <span className="pill">{`${matrix.ex.length} × ${matrix.em.length}`}</span>
                </div>
                <p className="fine">
                    {`${name}. Excitation ${matrix.ex[0]} to ${matrix.ex[matrix.ex.length - 1]} nm across, emission ${matrix.em[0]} to ${matrix.em[matrix.em.length - 1]} nm up. Colour is intensity, ${min.toLocaleString('en-US')} to ${max.toLocaleString('en-US')}. Brightest cell: excitation ${globalMax.ex} nm, emission ${globalMax.em} nm.`}
                </p>
                <div className="eem-switch" role="group" aria-label="Map style">
                    <button type="button" className={`btn btn-sm${view === 'map' ? ' btn-primary' : ' btn-quiet'}`} onClick={() => setView('map')}>Map</button>
                    <button type="button" className={`btn btn-sm${view === 'surface' ? ' btn-primary' : ' btn-quiet'}`} onClick={() => setView('surface')}>Surface</button>
                </div>
                {view === 'map' ? (
                    <div className="eem-plot">
                        <div className="eem-y">
                            {yTicks.map((tick) => <span key={tick}>{tick}</span>)}
                        </div>
                        <canvas ref={heat} width={640} height={360} className="eem-canvas" role="img" aria-label="Heat map of the excitation-emission matrix" />
                    </div>
                ) : (
                    <canvas ref={surface} width={640} height={380} className="eem-canvas" role="img" aria-label="Three-dimensional surface of the excitation-emission matrix" />
                )}
                <div className="eem-axis">
                    {view === 'map' ? xTicks.map((tick) => <span key={tick}>{`${tick} nm`}</span>) : <span>Excitation left to right, emission front to back, height is intensity</span>}
                </div>
                {view === 'map' ? <p className="eem-caption">Excitation wavelength across, emission wavelength up. The dashed line marks excitation equal to emission.</p> : null}
                {scatterNote ? <p className="fine is-strong">{scatterNote}</p> : null}
                <div className="eem-bar" aria-hidden="true">
                    {Array.from({ length: 24 }).map((_, index) => {
                        const [r, g, b] = colourAt(index / 23);
                        return <span key={index} style={{ background: `rgb(${r},${g},${b})` }} />;
                    })}
                </div>
                <div className="eem-bar-labels">
                    <span>{min.toLocaleString('en-US')}</span>
                    <span>{max.toLocaleString('en-US')}</span>
                </div>
            </section>

            <section className="card" aria-label="Single excitation slice">
                <div className="card-head">
                    <span className="eyebrow">One excitation wavelength</span>
                    <span className="pill">{`${matrix.ex[sliceIndex]} nm`}</span>
                </div>
                <label className="field">
                    <span className="field-label">Excitation</span>
                    <span className="field-input">
                        <input
                            type="range"
                            min={0}
                            max={matrix.ex.length - 1}
                            value={sliceIndex}
                            onChange={(event) => setSliceIndex(Number(event.target.value))}
                            aria-label="Choose an excitation wavelength"
                        />
                    </span>
                </label>
                <p className="fine">{`Reads the row for ${matrix.ex[sliceIndex]} nm excitation: emission ${matrix.em[0]} to ${matrix.em[matrix.em.length - 1]} nm.`}</p>
                {sliceMetrics ? (
                    <table className="metrics">
                        <tbody>
                            <tr><th scope="row">Emission maximum</th><td>{`${sliceMetrics.lambdaMax.toFixed(1)} ± ${sliceMetrics.lambdaMaxUncertainty.toFixed(1)} nm`}</td></tr>
                            <tr><th scope="row">Band width (FWHM)</th><td>{sliceMetrics.fwhm === null ? 'not closed inside the slice' : `${sliceMetrics.fwhm.toFixed(1)} nm`}</td></tr>
                            <tr><th scope="row">Centroid</th><td>{sliceMetrics.centroidReliable ? `${sliceMetrics.centroid.toFixed(1)} nm` : 'not usable on this slice'}</td></tr>
                        </tbody>
                    </table>
                ) : (
                    <table className="metrics">
                        <tbody>
                            <tr><th scope="row">Emission maximum</th><td>{`${slicePeak.wavelength.toFixed(1)} nm`}</td></tr>
                            <tr><th scope="row">Brightest point</th><td>{slicePeak.intensity.toLocaleString('en-US')}</td></tr>
                        </tbody>
                    </table>
                )}
                {!sliceMetrics ? (
                    <p className="fine">{`This slice has ${slice.values.length} points, too few for a width, area or centroid, so only the peak is reported. A finer emission grid in the file gives those numbers.`}</p>
                ) : null}
                {onSaveSlice && sliceMetrics ? (
                    <button type="button" className="btn btn-secondary btn-wide" onClick={() => onSaveSlice({ excitation: matrix.ex[sliceIndex], analysis: sliceAnalysis as Analysis, spectrum: slice })}>
                        Use this slice as the working spectrum
                    </button>
                ) : null}
                <p className="fine">A slice is one row of the matrix, so its numbers are only as fine as the emission step in the file. Scatter from the excitation beam is not removed.</p>
            </section>
        </div>
    );
};
