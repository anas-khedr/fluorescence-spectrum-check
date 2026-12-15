import React, { useMemo, useState } from 'react';
import { importText, type DecayImport } from './importing';
import { defaultFitOptions, fitDecay, type FitOptions } from './lifetime';

type Props = {
    initial: DecayImport | null;
    initialName: string;
    onBack: () => void;
};

const UNITS = ['ns', 'ps', 'µs', 'ms', 'channel'];

const number = (value: number, digits = 2): string => (Number.isFinite(value)
    ? value.toLocaleString('en-US', { maximumFractionDigits: digits, minimumFractionDigits: 0 })
    : '—');

const DecayPlot = ({ points, curve, start, log }: { points: { t: number; counts: number }[]; curve: { t: number; counts: number }[]; start: number; log: boolean }) => {
    const width = 640;
    const height = 260;
    const pad = { left: 54, right: 14, top: 12, bottom: 30 };
    const xs = points.map((point) => point.t);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const positive = points.filter((point) => point.counts > 0).map((point) => point.counts);
    const yMin = log ? Math.max(1, Math.min(...positive) / 2) : 0;
    const yMax = Math.max(...points.map((point) => point.counts), 1);
    const sx = (value: number) => pad.left + ((value - x0) / (x1 - x0 || 1)) * (width - pad.left - pad.right);
    const sy = (value: number) => {
        const safe = log ? Math.max(value, yMin) : value;
        const ratio = log
            ? (Math.log10(safe) - Math.log10(yMin)) / (Math.log10(yMax) - Math.log10(yMin) || 1)
            : (safe - yMin) / (yMax - yMin || 1);
        return height - pad.bottom - ratio * (height - pad.top - pad.bottom);
    };
    const path = points.filter((point) => !log || point.counts > 0).map((point, index) => `${index === 0 ? 'M' : 'L'}${sx(point.t).toFixed(1)},${sy(point.counts).toFixed(1)}`).join(' ');
    const fitPath = curve.filter((point) => !log || point.counts > 0).map((point, index) => `${index === 0 ? 'M' : 'L'}${sx(point.t).toFixed(1)},${sy(point.counts).toFixed(1)}`).join(' ');
    const ticks = (() => {
        if (!log) return [0, 0.25, 0.5, 0.75, 1].map((fraction) => yMin + fraction * (yMax - yMin));
        const values: number[] = [];
        const low = Math.floor(Math.log10(yMin));
        const high = Math.ceil(Math.log10(yMax));
        for (let decade = low; decade <= high; decade += 1) {
            for (const step of [1, 2, 5]) {
                const value = step * Math.pow(10, decade);
                if (value >= yMin && value <= yMax) values.push(value);
            }
        }
        return values.length ? values : [yMin, yMax];
    })();
    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="life-plot" role="img" aria-label="Decay with the fitted curve">
            <rect x={pad.left} y={pad.top} width={width - pad.left - pad.right} height={height - pad.top - pad.bottom} className="plot-bg" />
            <line x1={sx(start)} y1={pad.top} x2={sx(start)} y2={height - pad.bottom} className="plot-cut" />
            <text x={sx(start) + 4} y={pad.top + 10} className="plot-label">fit from here</text>
            {ticks.map((value) => (
                <g key={value}>
                    <line x1={pad.left} y1={sy(value)} x2={width - pad.right} y2={sy(value)} className="plot-grid" />
                    <text x={pad.left - 6} y={sy(value) + 3} className="plot-tick" textAnchor="end">{value >= 1000 ? `${Math.round(value / 100) / 10}k` : number(value, 0)}</text>
                </g>
            ))}
            <path d={path} className="plot-data" fill="none" />
            <path d={fitPath} className="plot-fit" fill="none" />
            <text x={width - pad.right} y={height - 8} className="plot-tick" textAnchor="end">{number(x1, 1)}</text>
            <text x={pad.left} y={height - 8} className="plot-tick">{number(x0, 1)}</text>
        </svg>
    );
};

const ResidualPlot = ({ residuals }: { residuals: { t: number; residual: number }[] }) => {
    const width = 640;
    const height = 110;
    const pad = { left: 54, right: 14, top: 10, bottom: 18 };
    const limit = Math.max(...residuals.map((item) => Math.abs(item.residual)), 1);
    const x0 = residuals[0]?.t ?? 0;
    const x1 = residuals[residuals.length - 1]?.t ?? 1;
    const sx = (value: number) => pad.left + ((value - x0) / (x1 - x0 || 1)) * (width - pad.left - pad.right);
    const sy = (value: number) => height / 2 - (value / limit) * ((height - pad.top - pad.bottom) / 2);
    const barWidth = Math.max(1, (width - pad.left - pad.right) / residuals.length - 0.4);
    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="life-resid" role="img" aria-label="Residuals of the fit">
            <line x1={pad.left} y1={height / 2} x2={width - pad.right} y2={height / 2} className="plot-grid" />
            {residuals.map((item) => (
                <rect
                    key={item.t}
                    x={sx(item.t)}
                    y={Math.min(sy(item.residual), height / 2)}
                    width={barWidth}
                    height={Math.max(0.6, Math.abs(sy(item.residual) - height / 2))}
                    className="resid-bar"
                />
            ))}
            <text x={pad.left - 6} y={pad.top + 2} className="plot-tick" textAnchor="end">{number(limit, 0)}</text>
            <text x={pad.left - 6} y={height - 6} className="plot-tick" textAnchor="end">{number(-limit, 0)}</text>
        </svg>
    );
};

export const LifetimeScreen = ({ initial, initialName, onBack }: Props) => {
    const [decay, setDecay] = useState<DecayImport | null>(initial);
    const [sourceName, setSourceName] = useState(initialName);
    const [text, setText] = useState('');
    const [message, setMessage] = useState('');
    const [importOpen, setImportOpen] = useState(!initial);
    const [log, setLog] = useState(true);
    const [options, setOptions] = useState<FitOptions>(() => ({
        ...defaultFitOptions(),
        unit: initial?.meta.timeUnit && initial.meta.timeUnit !== 'channel' ? initial.meta.timeUnit : 'ns',
    }));

    const load = (raw: string, label: string) => {
        const parsed = importText(raw, label);
        if (parsed.kind === 'error') {
            // The parser explains a file that is not a scan; on this screen the useful
            // sentence is the one about the decay, not the advice to open the lifetime screen.
            const detail = parsed.message
                .replace(/\s*Put wavelength in nm in a column of its own, or load a decay in the lifetime screen\.?$/, '.')
                .replace(/^The first column runs/, 'The first column runs');
            setMessage(parsed.message.indexOf('wavelength range') >= 0
                ? `That file does not read as a decay. ${detail} A lifetime needs time in one column and counts in another, with the counts falling after the peak.`
                : parsed.message);
            return;
        }
        if (parsed.kind !== 'decay') {
            setMessage(parsed.kind === 'matrix'
                ? 'That file reads as an excitation-emission map, not a decay. Open it in the spectrum screen.'
                : 'That file reads as a steady-state spectrum, not a decay. A lifetime needs time against counts, with the counts falling.');
            return;
        }
        setMessage('');
        setDecay(parsed);
        setSourceName(label.replace(/\.[^.]+$/, ''));
        setOptions((current) => ({
            ...current,
            unit: parsed.meta.timeUnit && parsed.meta.timeUnit !== 'channel' ? parsed.meta.timeUnit : current.unit,
        }));
        setImportOpen(false);
    };

    const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        file.text().then((raw) => load(raw, file.name)).catch(() => setMessage('That file could not be read. Save it as CSV or TXT and try again.'));
    };

    const points = useMemo(() => (decay ? decay.t.map((t, index) => ({ t, counts: decay.counts[index] })) : []), [decay]);
    const fit = useMemo(() => (decay ? fitDecay(points, options) : null), [decay, points, options]);
    const ok = fit && !('error' in fit) ? fit : null;
    const unit = options.unit === 'channel' ? 'channels' : options.unit;

    return (
        <div className="life">
            <div className="life-head">
                <div>
                    <span className="eyebrow">Time-resolved</span>
                    <h1 className="life-title">{decay ? sourceName || 'Your decay' : 'Lifetimes'}</h1>
                    <p className="life-sub">
                        A tail fit of one to three exponentials to counts that fall with time. Separate from the steady-state screen on purpose: nothing here mixes with an emission spectrum.
                    </p>
                </div>
                <button type="button" className="btn btn-secondary" onClick={onBack}>Back to spectra</button>
            </div>

            <div className="life-cols">
                <div className="life-col">
                    <section className="card">
                        <div className="card-head">
                            <span className="eyebrow">Decay data</span>
                            <span className="head-right">
                                {decay ? <button type="button" className="btn btn-quiet btn-sm" onClick={() => setImportOpen((open) => !open)}>{importOpen ? 'Hide' : 'Load another'}</button> : null}
                            </span>
                        </div>
                        {decay && !importOpen ? (
                            <div className="life-source">
                                <p className="import-summary">{`${decay.t.length} points, time ${number(decay.t[0], 3)} to ${number(decay.t[decay.t.length - 1], 3)} ${unit}.`}</p>
                                {decay.meta.notes.length ? (
                                    <ul className="import-notes">
                                        {decay.meta.notes.map((note) => <li key={note}>{note}</li>)}
                                    </ul>
                                ) : null}
                            </div>
                        ) : null}
                        {importOpen ? (
                            <div className="custom">
                                <label className="drop">
                                    <span className="drop-title">Upload a decay file</span>
                                    <span className="drop-hint">Two columns: time and counts, from a TCSPC or a flash-lamp lifetime export. Any CSV or TXT.</span>
                                    <input type="file" accept=".csv,.txt,.asc,.dat,.prn,text/csv,text/plain" onChange={onFile} />
                                </label>
                                <textarea
                                    className="textarea"
                                    value={text}
                                    onChange={(event) => setText(event.target.value)}
                                    placeholder={'0,9820\n0.1,7704\n0.2,6040'}
                                    aria-label="Paste decay data"
                                    rows={4}
                                />
                                <button type="button" className="btn btn-secondary btn-wide" onClick={() => load(text, 'Pasted decay')} disabled={!text.trim()}>Read pasted data</button>
                                {message ? <p className="alert" role="status">{message}</p> : null}
                            </div>
                        ) : null}
                    </section>

                    <section className="card">
                        <div className="card-head"><span className="eyebrow">Fit</span></div>
                        <div className="life-controls">
                            <div className="field">
                                <span className="field-label">Exponentials</span>
                                <div className="seg seg-small" role="group" aria-label="Number of exponentials">
                                    {[1, 2, 3].map((count) => (
                                        <button
                                            key={count}
                                            type="button"
                                            className={`seg-btn${options.exponentials === count ? ' is-on' : ''}`}
                                            aria-pressed={options.exponentials === count}
                                            onClick={() => setOptions((current) => ({ ...current, exponentials: count as 1 | 2 | 3 }))}
                                        >
                                            {count}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <label className="field">
                                <span className="field-label">{`Fit starts at ${options.startPercent}% of the peak`}</span>
                                <input
                                    type="range"
                                    min={20}
                                    max={95}
                                    step={5}
                                    value={options.startPercent}
                                    onChange={(event) => setOptions((current) => ({ ...current, startPercent: Number(event.target.value) }))}
                                    aria-label="Fit start as a percentage of the peak"
                                />
                            </label>
                            <label className="field field-row">
                                <input
                                    type="checkbox"
                                    checked={options.background}
                                    onChange={(event) => setOptions((current) => ({ ...current, background: event.target.checked }))}
                                />
                                <span>Fit a constant background</span>
                            </label>
                            <label className="field field-row">
                                <input
                                    type="checkbox"
                                    checked={options.weighting === 'poisson'}
                                    onChange={(event) => setOptions((current) => ({ ...current, weighting: event.target.checked ? 'poisson' : 'uniform' }))}
                                />
                                <span>Weight by counting noise</span>
                            </label>
                            <label className="field">
                                <span className="field-label">Time unit</span>
                                <select value={options.unit} onChange={(event) => setOptions((current) => ({ ...current, unit: event.target.value }))} aria-label="Time unit of the decay">
                                    {UNITS.map((item) => <option key={item} value={item}>{item}</option>)}
                                </select>
                            </label>
                        </div>
                    </section>
                </div>

                <div className="life-col life-col-wide">
                    {!decay ? (
                        <section className="card life-empty">
                            <p className="life-empty-title">Load a decay to fit it</p>
                            <p className="fine">
                                The file needs time in one column and counts in another, with the counts falling after the peak. The fit starts where you choose, ignores the instrument response, and reports each lifetime with its amplitude, the chi-square and the residuals so you can see whether the model is earned.
                            </p>
                        </section>
                    ) : null}

                    {decay && fit && 'error' in fit ? (
                        <section className="card"><p className="alert" role="status">{fit.error}</p></section>
                    ) : null}

                    {decay && ok ? (
                        <>
                            <section className="card">
                                <div className="card-head">
                                    <span className="eyebrow">Result</span>
                                    <span className="head-right"><span className="pill">{`${options.exponentials} exp`}</span></span>
                                </div>
                                <p className="life-big">
                                    {options.exponentials === 1
                                        ? `${number(ok.components[0].tau, 3)} ${unit}`
                                        : `${number(ok.meanTau, 3)} ${unit}`}
                                    <span className="life-big-label">{options.exponentials === 1 ? 'lifetime' : 'mean lifetime, intensity-weighted'}</span>
                                </p>
                                <table className="metrics life-table">
                                    <thead>
                                        <tr>
                                            <th scope="col">Lifetime</th>
                                            <th scope="col">Amplitude</th>
                                            <th scope="col">Share</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {ok.components.map((component, index) => (
                                            <tr key={`${component.tau}-${index}`}>
                                                <th scope="row">
                                                    {`${number(component.tau, 3)} ${unit}`}
                                                    <span className="life-err">{component.tauError === null ? 'uncertainty not separable' : `± ${number(component.tauError, 3)}`}</span>
                                                </th>
                                                <td>
                                                    {number(component.amplitude, 0)}
                                                    <span className="life-err">{ok.amplitudeErrors[index] === null ? '' : `± ${number(ok.amplitudeErrors[index] as number, 0)}`}</span>
                                                </td>
                                                <td>{`${number(component.fraction * 100, 1)}%`}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                                <dl className="life-stats">
                                    <div><dt>Chi-square</dt><dd>{number(ok.chiSquared, 1)}</dd></div>
                                    <div><dt>Reduced</dt><dd>{number(ok.reducedChiSquared, 2)}</dd></div>
                                    <div><dt>Points fitted</dt><dd>{`${ok.fitPoints} of ${points.length}`}</dd></div>
                                    <div><dt>From</dt><dd>{`${number(ok.fitStart, 2)} ${unit}`}</dd></div>
                                    <div><dt>Background</dt><dd>{number(ok.background, 1)}</dd></div>
                                    <div><dt>Counts fitted</dt><dd>{number(ok.photons, 0)}</dd></div>
                                </dl>
                                <p className="proc-line">{ok.description}</p>
                            </section>

                            <section className="card">
                                <div className="card-head">
                                    <span className="eyebrow">Decay and fit</span>
                                    <span className="head-right">
                                        <button type="button" className="btn btn-quiet btn-sm" onClick={() => setLog((value) => !value)}>{log ? 'Linear counts' : 'Log counts'}</button>
                                    </span>
                                </div>
                                <DecayPlot points={points} curve={ok.curve} start={ok.fitStart} log={log} />
                                <p className="fine">Grey is the file, green is the fitted curve. The dashed line is where the fit starts.</p>
                            </section>

                            <section className="card">
                                <div className="card-head"><span className="eyebrow">Residuals</span></div>
                                <ResidualPlot residuals={ok.residuals} />
                                <p className="fine">Counts minus the fit, on the same time axis. A pattern here means the exponentials are not describing the decay.</p>
                            </section>

                            {ok.notes.length ? (
                                <section className="card life-notes">
                                    <div className="card-head"><span className="eyebrow">What this fit does not tell you</span></div>
                                    <ul className="import-notes">
                                        {ok.notes.map((note) => <li key={note}>{note}</li>)}
                                    </ul>
                                </section>
                            ) : null}
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
