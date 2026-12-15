import React, { useMemo, useState } from 'react';
import { calibrate, parseCalibrationTable, predictSample, type CalibrationModel } from './calibration';

type Props = { onBack: () => void };

const Scatter = ({ model }: { model: CalibrationModel }) => {
    const width = 420;
    const height = 300;
    const pad = { left: 48, right: 14, top: 12, bottom: 34 };
    const values = model.predictions.flatMap((item) => [item.reference, item.predicted]);
    const low = Math.min(...values);
    const high = Math.max(...values);
    const span = high - low || 1;
    const sx = (value: number) => pad.left + ((value - low) / span) * (width - pad.left - pad.right);
    const sy = (value: number) => height - pad.bottom - ((value - low) / span) * (height - pad.top - pad.bottom);
    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="cal-scatter" role="img" aria-label="Predicted against reference values">
            <rect x={pad.left} y={pad.top} width={width - pad.left - pad.right} height={height - pad.top - pad.bottom} className="plot-bg" />
            <line x1={sx(low)} y1={sy(low)} x2={sx(high)} y2={sy(high)} className="plot-identity" />
            {model.predictions.map((item) => (
                <circle key={item.label} cx={sx(item.reference)} cy={sy(item.predicted)} r={3.4} className="plot-point" />
            ))}
            <text x={pad.left} y={height - 12} className="plot-tick">{low.toFixed(2)}</text>
            <text x={width - pad.right} y={height - 12} className="plot-tick" textAnchor="end">{high.toFixed(2)}</text>
            <text x={pad.left - 6} y={pad.top + 4} className="plot-tick" textAnchor="end">{high.toFixed(2)}</text>
            <text x={pad.left - 6} y={height - pad.bottom} className="plot-tick" textAnchor="end">{low.toFixed(2)}</text>
        </svg>
    );
};

const Curve = ({ model }: { model: CalibrationModel }) => {
    const width = 420;
    const height = 150;
    const pad = { left: 48, right: 14, top: 12, bottom: 26 };
    const values = model.cvCurve.map((item) => item.rmsecv);
    const high = Math.max(...values);
    const sx = (index: number) => pad.left + (index / Math.max(1, model.cvCurve.length - 1)) * (width - pad.left - pad.right);
    const sy = (value: number) => height - pad.bottom - (value / (high || 1)) * (height - pad.top - pad.bottom);
    const path = model.cvCurve.map((item, index) => `${index === 0 ? 'M' : 'L'}${sx(index).toFixed(1)},${sy(item.rmsecv).toFixed(1)}`).join(' ');
    return (
        <svg viewBox={`0 0 ${width} ${height}`} className="cal-curve" role="img" aria-label="Cross-validated error against components">
            <rect x={pad.left} y={pad.top} width={width - pad.left - pad.right} height={height - pad.top - pad.bottom} className="plot-bg" />
            <path d={path} className="plot-fit" fill="none" />
            {model.cvCurve.map((item, index) => (
                <circle key={item.components} cx={sx(index)} cy={sy(item.rmsecv)} r={item.components === model.components ? 4.2 : 2.6} className={item.components === model.components ? 'plot-point is-chosen' : 'plot-point'} />
            ))}
            <text x={pad.left} y={height - 10} className="plot-tick">1</text>
            <text x={width - pad.right} y={height - 10} className="plot-tick" textAnchor="end">{model.cvCurve[model.cvCurve.length - 1].components}</text>
            <text x={pad.left - 6} y={pad.top + 4} className="plot-tick" textAnchor="end">{high.toFixed(2)}</text>
        </svg>
    );
};

export const CalibrationScreen = ({ onBack }: Props) => {
    const [text, setText] = useState('');
    const [method, setMethod] = useState<'pls' | 'pcr'>('pls');
    const [components, setComponents] = useState<'auto' | number>('auto');
    const [message, setMessage] = useState('');
    const [table, setTable] = useState<ReturnType<typeof parseCalibrationTable> | null>(null);
    const [predictText, setPredictText] = useState('');

    const read = (raw: string) => {
        const parsed = parseCalibrationTable(raw);
        setTable(parsed);
        setMessage('error' in parsed ? parsed.error : '');
    };

    const model = useMemo(() => {
        if (!table || 'error' in table) return null;
        return calibrate(table.samples, method, components);
    }, [table, method, components]);

    const ok = model && !('error' in model) ? model : null;
    const prediction = useMemo(() => {
        if (!ok || !table || 'error' in table || !predictText.trim()) return null;
        const cells = predictText.split(/[\s,;\t]+/).map((cell) => Number(cell.replace(',', '.'))).filter((value) => Number.isFinite(value));
        if (cells.length !== table.wavelengths.length) return { error: `That is ${cells.length} values; the calibration has ${table.wavelengths.length} wavelengths.` };
        return { value: predictSample(ok, cells) };
    }, [ok, table, predictText]);

    return (
        <div className="life">
            <div className="life-head">
                <div>
                    <span className="eyebrow">Multivariate calibration</span>
                    <h1 className="life-title">Calibration</h1>
                    <p className="life-sub">
                        Several spectra with reference values, fitted by PLS-1 or PCR, with leave-one-out cross-validation to choose how many components the data support. Nothing here invents a reference value: every number comes from the table you paste.
                    </p>
                </div>
                <button type="button" className="btn btn-secondary" onClick={onBack}>Back to spectra</button>
            </div>

            <div className="life-cols">
                <div className="life-col">
                    <section className="card">
                        <div className="card-head"><span className="eyebrow">Calibration table</span></div>
                        <div className="custom">
                            <p className="fine">One row per sample: a name, the reference value, then the intensity at each wavelength. The first row carries the wavelengths.</p>
                            <textarea
                                className="textarea"
                                value={text}
                                onChange={(event) => setText(event.target.value)}
                                placeholder={'name,conc,400,405,410\nA,1.0,120,340,210\nB,2.5,290,820,505'}
                                aria-label="Paste the calibration table"
                                rows={7}
                            />
                            <button type="button" className="btn btn-secondary btn-wide" onClick={() => read(text)} disabled={!text.trim()}>Read the table</button>
                            {message ? <p className="alert" role="status">{message}</p> : null}
                            {table && !('error' in table) ? (
                                <ul className="import-notes">
                                    {table.notes.map((note) => <li key={note}>{note}</li>)}
                                </ul>
                            ) : null}
                        </div>
                    </section>

                    <section className="card">
                        <div className="card-head"><span className="eyebrow">Fit</span></div>
                        <div className="life-controls">
                            <div className="field">
                                <span className="field-label">Method</span>
                                <div className="seg-small" role="group" aria-label="Calibration method">
                                    {(['pls', 'pcr'] as const).map((item) => (
                                        <button
                                            key={item}
                                            type="button"
                                            className={`seg-btn${method === item ? ' is-on' : ''}`}
                                            aria-pressed={method === item}
                                            onClick={() => setMethod(item)}
                                        >
                                            {item === 'pls' ? 'PLS-1' : 'PCR'}
                                        </button>
                                    ))}
                                </div>
                            </div>
                            <label className="field">
                                <span className="field-label">Components</span>
                                <select
                                    value={String(components)}
                                    onChange={(event) => setComponents(event.target.value === 'auto' ? 'auto' : Number(event.target.value))}
                                    aria-label="Number of components"
                                >
                                    <option value="auto">Chosen by cross-validation</option>
                                    {[1, 2, 3, 4, 5, 6, 7, 8].map((count) => <option key={count} value={count}>{`${count}`}</option>)}
                                </select>
                            </label>
                        </div>
                    </section>

                    {ok ? (
                        <section className="card">
                            <div className="card-head"><span className="eyebrow">Predict a sample</span></div>
                            <div className="custom">
                                <p className="fine">Paste the intensities at the same wavelengths, in the same order.</p>
                                <textarea
                                    className="textarea"
                                    value={predictText}
                                    onChange={(event) => setPredictText(event.target.value)}
                                    placeholder={'120,340,210'}
                                    aria-label="Paste intensities of an unknown sample"
                                    rows={3}
                                />
                                {prediction && 'error' in prediction ? <p className="alert" role="status">{prediction.error}</p> : null}
                                {prediction && 'value' in prediction && typeof prediction.value === 'number' ? (
                                    <p className="life-big cal-prediction">
                                        {prediction.value.toFixed(3)}
                                        <span className="life-big-label">predicted reference value</span>
                                    </p>
                                ) : null}
                            </div>
                        </section>
                    ) : null}
                </div>

                <div className="life-col life-col-wide">
                    {!table ? (
                        <section className="card life-empty">
                            <p className="life-empty-title">Paste a calibration table</p>
                            <p className="fine">
                                The fit needs several samples whose spectra differ and whose reference values differ with them. With too few samples the cross-validated error is a guess, and the screen says so rather than quoting it as a validated method.
                            </p>
                        </section>
                    ) : null}

                    {model && 'error' in model ? <section className="card"><p className="alert" role="status">{model.error}</p></section> : null}

                    {ok ? (
                        <>
                            <section className="card">
                                <div className="card-head">
                                    <span className="eyebrow">Result</span>
                                    <span className="head-right"><span className="pill">{`${ok.components} comp`}</span></span>
                                </div>
                                <dl className="life-stats">
                                    <div><dt>R squared</dt><dd>{ok.r2.toFixed(3)}</dd></div>
                                    <div><dt>RMSEC</dt><dd>{ok.rmsec.toFixed(3)}</dd></div>
                                    <div><dt>RMSECV</dt><dd>{ok.rmsecv.toFixed(3)}</dd></div>
                                    <div><dt>Samples</dt><dd>{ok.predictions.length}</dd></div>
                                </dl>
                                <p className="proc-line">{ok.description}</p>
                                <table className="metrics life-table cal-table">
                                    <thead>
                                        <tr><th scope="col">Sample</th><th scope="col">Reference</th><th scope="col">Predicted</th><th scope="col">Residual</th></tr>
                                    </thead>
                                    <tbody>
                                        {ok.predictions.map((item) => (
                                            <tr key={item.label}>
                                                <th scope="row">{item.label}</th>
                                                <td>{item.reference.toFixed(2)}</td>
                                                <td>{item.predicted.toFixed(2)}</td>
                                                <td>{item.residual.toFixed(2)}</td>
                                            </tr>
                                        ))}
                                    </tbody>
                                </table>
                            </section>

                            <section className="card">
                                <div className="card-head"><span className="eyebrow">Predicted against reference</span></div>
                                <Scatter model={ok} />
                                <p className="fine">The line is where a perfect prediction would fall.</p>
                            </section>

                            <section className="card">
                                <div className="card-head"><span className="eyebrow">Components and error</span></div>
                                <Curve model={ok} />
                                <p className="fine">Leave-one-out error against the number of components. The filled point is the count used.</p>
                            </section>

                            {ok.notes.length ? (
                                <section className="card life-notes">
                                    <div className="card-head"><span className="eyebrow">What this calibration does not tell you</span></div>
                                    <ul className="import-notes">{ok.notes.map((note) => <li key={note}>{note}</li>)}</ul>
                                </section>
                            ) : null}
                        </>
                    ) : null}
                </div>
            </div>
        </div>
    );
};
