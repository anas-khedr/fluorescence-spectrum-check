import React, { useEffect, useMemo, useRef, useState } from 'react';
import { absorptionLibrary, type AbsorptionRecord } from './data/absorption';
import type { LibrarySpectrum } from './data/library';
import { analyzeAbsorption, scientific, type AbsAnalysis, type AbsCheck } from './absAnalysis';

export { findEmissionTwin, normName } from './absAnalysis';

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

export const CombinedChart = ({ record, twin }: { record: AbsorptionRecord; twin: LibrarySpectrum | null }) => {
    const box = useRef<HTMLDivElement | null>(null);
    const [width, setWidth] = useState(340);

    useEffect(() => {
        const element = box.current;
        if (!element || typeof ResizeObserver === 'undefined') return undefined;
        const observer = new ResizeObserver((entries) => {
            const next = entries[0]?.contentRect.width;
            if (next && next > 160) setWidth(Math.round(next));
        });
        observer.observe(element);
        return () => observer.disconnect();
    }, []);

    const compact = width < 460;
    const height = compact ? 250 : 300;
    const pad = { top: 30, right: compact ? 38 : 46, bottom: compact ? 42 : 40, left: compact ? 46 : 56 };
    const plotW = Math.max(40, width - pad.left - pad.right);
    const plotH = Math.max(40, height - pad.top - pad.bottom);

    const absEnd = record.start + (record.values.length - 1) * record.step;
    const emEnd = twin ? twin.start + (twin.values.length - 1) * twin.step : record.start;
    const firstWl = Math.min(record.start, twin ? twin.start : record.start);
    const lastWl = Math.max(absEnd, twin ? emEnd : absEnd);

    const absTop = Math.max(...record.values) || 1;
    const emTop = twin ? Math.max(...twin.values) || 1 : 1;

    const sx = (wavelength: number) => pad.left + ((wavelength - firstWl) / (lastWl - firstWl || 1)) * plotW;
    const syAbs = (value: number) => pad.top + plotH - (Math.max(0, value) / (absTop * 1.08)) * plotH;
    const syEm = (value: number) => pad.top + plotH - (Math.max(0, value) / (emTop * 1.08)) * plotH;

    const absPath = record.values
        .map((value, index) => `${index === 0 ? 'M' : 'L'}${sx(record.start + index * record.step).toFixed(1)},${syAbs(value).toFixed(1)}`)
        .join(' ');
    const emPath = twin
        ? twin.values.map((value, index) => `${index === 0 ? 'M' : 'L'}${sx(twin.start + index * twin.step).toFixed(1)},${syEm(value).toFixed(1)}`).join(' ')
        : '';

    const xTicks = niceTicks(firstWl, lastWl, compact ? 4 : 6);
    let absMax = -Infinity;
    let absAt = record.start;
    record.values.forEach((value, index) => {
        if (value > absMax) { absMax = value; absAt = record.start + index * record.step; }
    });
    const peak = { wavelength: Number(absAt.toFixed(1)), epsilon: absMax };
    let emAt: number | null = null;
    if (twin) {
        let best = -Infinity;
        let at = twin.start;
        twin.values.forEach((value, index) => {
            if (value > best) { best = value; at = twin.start + index * twin.step; }
        });
        emAt = Number(at.toFixed(1));
    }

    return (
        <div className="chart" ref={box}>
            <svg viewBox={`0 0 ${width} ${height}`} width="100%" height={height} role="img" aria-label={`Absorption spectrum of ${record.name}, maximum at ${peak.wavelength} nanometres${twin ? `, with emission peaking at ${emAt} nanometres` : ''}`}>
                {[0, 0.5, 1].map((fraction) => (
                    <g key={`y${fraction}`}>
                        <line x1={pad.left} x2={pad.left + plotW} y1={syAbs(fraction * absTop)} y2={syAbs(fraction * absTop)} stroke="var(--line)" strokeWidth="1" />
                        <text x={pad.left - 8} y={syAbs(fraction * absTop) + 4} textAnchor="end" className="chart-tick">
                            {fraction === 0 ? '0' : scientific(fraction * absTop)}
                        </text>
                    </g>
                ))}
                {twin ? [0, 0.5, 1].map((fraction) => (
                    <text key={`r${fraction}`} x={pad.left + plotW + 8} y={syEm(fraction * emTop) + 4} textAnchor="start" className="chart-tick is-em">
                        {`${Math.round(fraction * 100)}%`}
                    </text>
                )) : null}
                {xTicks.map((value) => (
                    <text key={`x${value}`} x={sx(value)} y={pad.top + plotH + 20} textAnchor="middle" className="chart-tick">
                        {value}
                    </text>
                ))}
                <text x={pad.left + plotW} y={pad.top + plotH + 34} textAnchor="end" className="chart-axis">wavelength (nm)</text>

                <path d={absPath} fill="none" stroke="var(--accent)" strokeWidth={compact ? 1.8 : 2} strokeLinejoin="round" />
                {twin ? <path d={emPath} fill="none" stroke="var(--em)" strokeWidth={compact ? 1.6 : 1.8} strokeDasharray="5 4" strokeLinejoin="round" /> : null}

                <line x1={sx(peak.wavelength)} y1={pad.top} x2={sx(peak.wavelength)} y2={pad.top + plotH} stroke="var(--ink-3)" strokeWidth="1" strokeDasharray="3 4" />
                <circle cx={sx(peak.wavelength)} cy={syAbs(peak.epsilon)} r="3.5" fill="var(--accent)" />
                <text x={sx(peak.wavelength)} y={syAbs(peak.epsilon) - 10} textAnchor={sx(peak.wavelength) < pad.left + plotW * 0.6 ? 'start' : 'end'} className="chart-peak">
                    {`${peak.wavelength.toFixed(1)} nm`}
                </text>

                {twin && emAt !== null ? (
                    <g>
                        <line x1={sx(emAt)} y1={pad.top} x2={sx(emAt)} y2={pad.top + plotH} stroke="var(--em)" strokeWidth="1" strokeDasharray="3 4" opacity="0.8" />
                        <circle cx={sx(emAt)} cy={syEm(emTop)} r="3.5" fill="var(--em)" />
                        <text
                            x={sx(emAt)}
                            y={syEm(emTop) - (Math.abs(sx(emAt) - sx(peak.wavelength)) < 46 ? 26 : 10)}
                            textAnchor={sx(emAt) < pad.left + plotW * 0.6 ? 'start' : 'end'}
                            className="chart-peak is-em"
                        >
                            {`${emAt.toFixed(1)} nm`}
                        </text>
                    </g>
                ) : null}
            </svg>
        </div>
    );
};

export const AbsorptionReadout = ({
    record,
    analysis,
}: {
    record: AbsorptionRecord;
    twin: LibrarySpectrum | null;
    analysis: AbsAnalysis;
}) => {
    const metrics = analysis.metrics;
    const rows: { label: string; value: string; unit: string }[] = [
        { label: 'Molar absorptivity at the peak', value: scientific(metrics.peakEpsilon), unit: 'M⁻¹ cm⁻¹' },
        {
            label: 'Band width (FWHM)',
            value: metrics.fwhm === null ? '—' : `${metrics.fwhm.toFixed(1)} ± ${(metrics.fwhmUncertainty ?? 0).toFixed(1)}`,
            unit: metrics.fwhm === null ? 'the band runs off the scan' : 'nm',
        },
        { label: 'Peak wavelength', value: `${metrics.peakWavelength.toFixed(1)} ± ${metrics.peakUncertainty.toFixed(1)}`, unit: 'nm' },
        { label: 'Bands in the file', value: `${metrics.bands.length + 1}`, unit: metrics.bands.length ? `main band plus ${metrics.bands.length} weaker` : 'the main band alone' },
    ];
    if (metrics.emissionPeak !== null) rows.push({ label: 'Emission peak', value: metrics.emissionPeak.toFixed(1), unit: 'nm' });
    if (metrics.stokesNm !== null && metrics.stokesCm !== null) {
        rows.push({
            label: 'Stokes shift',
            value: `${metrics.stokesNm.toFixed(1)} ± ${(metrics.stokesUncertainty ?? 0).toFixed(1)} nm · ${metrics.stokesCm.toLocaleString('en-US')}`,
            unit: 'cm⁻¹',
        });
    }

    return (
        <section className="card readout abs-card" aria-label="Absorption spectrum">
            <div className="card-head">
                <span className="eyebrow">Absorption</span>
                <a className="source-link" href={record.page} target="_blank" rel="noreferrer">Source</a>
            </div>
            <p className="conditions">
                {[record.solvent ?? 'solvent not stated', record.instrument ?? 'instrument not stated', record.date ?? 'date not stated'].join(' · ')}
            </p>

            <div className="hero">
                <span className="hero-num">{metrics.peakWavelength.toFixed(1)}</span>
                <span className="hero-unit">nm</span>
            </div>
            <p className="hero-label">{`Absorption maximum (λmax), ± ${metrics.peakUncertainty.toFixed(1)} nm`}</p>

            <table className="metrics">
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.label}>
                            <th scope="row">{row.label}</th>
                            <td>
                                <span className={row.value === '—' ? 'metric-none' : 'metric-value'}>{row.value}</span>
                                <span className="metric-unit">{row.unit}</span>
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>

            <details className="accuracy">
                <summary>What limits these numbers</summary>
                <ul>
                    {metrics.notes.map((note) => <li key={note}>{note}</li>)}
                </ul>
            </details>

            <p className="fine">
                {`Molar absorptivity resampled to a ${record.step} nm grid from the file at photochemcad.com and rounded to the nearest whole M⁻¹ cm⁻¹.`}
                {record.lambdaMax !== null && Math.abs(record.lambdaMax - metrics.peakWavelength) > 0.6
                    ? ` The source page states ${record.lambdaMax} nm; the number above is read from the curve itself.`
                    : ''}
            </p>
            {record.derived ? <p className="fine">{record.derived}</p> : null}
            {record.by ? <p className="fine">{`Recorded by ${record.by}.`}</p> : null}
        </section>
    );
};

export const AbsorptionCurve = ({ record, twin, analysis }: { record: AbsorptionRecord; twin: LibrarySpectrum | null; analysis: AbsAnalysis }) => {
    const metrics = analysis.metrics;
    return (
        <section className="card chart-card" aria-label="Absorption and emission curves">
            <div className="card-head">
                <span className="eyebrow">Curve</span>
                <span className="counter">{`${metrics.rangeStart}–${metrics.rangeEnd} nm`}</span>
            </div>
            <CombinedChart record={record} twin={twin} />
            <p className="fine">
                {twin
                    ? `Solid line: molar absorptivity (left axis), in the units the absorption record carries. Dashed line: the emission spectrum of the same compound (right axis, scaled to its own peak), from ${twin.dataset}. The two traces are separate measurements, not one scan.`
                    : 'No emission spectrum for this compound in the library, so only the absorption trace is drawn and no Stokes shift can be read.'}
                {` ${metrics.pointCount} points, ${metrics.step} nm apart.`}
            </p>
            {twin && metrics.differs.length ? (
                <p className="alert alert-note" role="note">
                    {`The absorption and emission traces were not recorded under the same conditions (${metrics.differs.join(' and ')}). Absorption in ${record.solvent ?? 'an unstated solvent'} on a ${record.instrument ?? 'unstated instrument'} (${record.date ?? 'no date'}); emission in ${twin.solvent ?? 'an unstated solvent'} on a ${twin.instrument ?? 'unstated instrument'} (${twin.date ?? 'no date'}). Read the Stokes shift above with that in mind.`}
                </p>
            ) : null}
            {record.qy !== null ? (
                <p className="fine">
                    {`The source records a fluorescence quantum yield of ${record.qy} for this compound. It is the value published by the database, not something this tool measured.`}
                </p>
            ) : null}
        </section>
    );
};

type Decision = { status: 'accepted' | 'edited' | 'rejected'; note?: string };

const CheckRow = ({
    check,
    decision,
    onDecide,
    onUndo,
}: {
    check: AbsCheck;
    decision?: Decision;
    onDecide: (id: string, status: Decision['status'], note?: string) => void;
    onUndo: (id: string) => void;
}) => {
    const [open, setOpen] = useState(false);
    const [editing, setEditing] = useState(false);
    const [draft, setDraft] = useState('');
    const status = decision?.status;
    const expanded = open || (check.severity === 'warning' && !check.clear && !status);

    return (
        <article className={`finding${status ? ` is-${status}` : ''}${expanded ? ' is-open' : ''}`}>
            <button type="button" className="finding-head" aria-expanded={expanded} onClick={() => setOpen(!expanded)}>
                <span className={`tag is-${check.severity === 'warning' ? 'warning' : 'note'}`}>{check.severity === 'warning' ? 'Check' : 'Note'}</span>
                <span className="finding-title">{check.title}</span>
                {status ? (
                    <span className={`status-chip is-${status}`}>
                        {status === 'accepted' ? 'Accepted' : status === 'edited' ? 'Edited' : 'Rejected'}
                    </span>
                ) : null}
                <span className="finding-chev" aria-hidden="true">
                    <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                </span>
            </button>
            {expanded ? (
                <>
                    <p className="finding-detail">{check.detail}</p>
                    {status === 'edited' && decision?.note ? (
                        <p className="finding-note"><span>Your note</span>{decision.note}</p>
                    ) : null}
                    {editing ? (
                        <div className="finding-edit">
                            <textarea
                                className="textarea"
                                value={draft}
                                onChange={(event) => setDraft(event.target.value)}
                                aria-label={`Your note on ${check.title}`}
                                rows={3}
                            />
                            <div className="actions">
                                <button type="button" className="btn btn-primary" onClick={() => { onDecide(check.id, 'edited', draft.trim() || check.detail); setEditing(false); }}>Save</button>
                                <button type="button" className="btn btn-quiet" onClick={() => setEditing(false)}>Cancel</button>
                            </div>
                        </div>
                    ) : status ? (
                        <div className="actions">
                            <button type="button" className="btn btn-secondary btn-sm" onClick={() => onUndo(check.id)}>Undo decision</button>
                        </div>
                    ) : (
                        <div className="actions">
                            <button type="button" className="btn btn-secondary" onClick={() => onDecide(check.id, 'accepted')}>Accept</button>
                            <button type="button" className="btn btn-secondary" onClick={() => { setEditing(true); setDraft(check.detail); }}>Edit</button>
                            <button type="button" className="btn btn-secondary" onClick={() => onDecide(check.id, 'rejected')}>Reject</button>
                        </div>
                    )}
                </>
            ) : null}
        </article>
    );
};

export const AbsorptionChecks = ({
    analysis,
    decisions,
    onDecide,
    onUndo,
}: {
    analysis: AbsAnalysis;
    decisions: Record<string, Decision>;
    onDecide: (id: string, status: Decision['status'], note?: string) => void;
    onUndo: (id: string) => void;
}) => {
    const [openRules, setOpenRules] = useState<Record<string, boolean>>({});
    const flagged = analysis.checks.filter((check) => !check.clear);

    return (
        <section className="block" aria-label="Absorption checks">
            <div className="block-head">
                <h2 className="h2">Absorption checks</h2>
                <span className={`pill${analysis.flagged ? ' is-warn' : ' is-clear'}`}>
                    {analysis.flagged ? `${analysis.flagged} to look at` : analysis.notes ? `${analysis.notes} note` : 'all clear'}
                </span>
            </div>
            <p className="lede">Five fixed absorption rules run on the numbers above. They are rules applied to this curve, not a method: no blank, standard or instrument correction is applied, and a flag is a prompt to look, not a verdict on the sample.</p>

            {flagged.length ? (
                <div className="findings">
                    {flagged.map((check) => (
                        <CheckRow key={check.id} check={check} decision={decisions[check.id]} onDecide={onDecide} onUndo={onUndo} />
                    ))}
                </div>
            ) : (
                <div className="empty is-clear">
                    <p className="empty-title">Nothing flagged on this curve</p>
                    <p className="empty-body">All five absorption checks came back clear on these numbers. That means the curve looks tidy, not that the measurement is right: a blank, a known standard and a repeat scan still decide that.</p>
                </div>
            )}

            <p className="checks-label">All five absorption rules</p>
            <div className="checks">
                {analysis.checks.map((check) => {
                    const open = openRules[check.id] ?? false;
                    return (
                        <div key={check.id} className={`check${check.clear ? '' : ' is-flagged'}${open ? ' is-open' : ''}`}>
                            <button
                                type="button"
                                className="check-head"
                                aria-expanded={open}
                                onClick={() => setOpenRules((prev) => ({ ...prev, [check.id]: !open }))}
                            >
                                <span className="check-name">{check.title}</span>
                                <span className={`check-mark${check.clear ? '' : ' is-flagged'}`}>{check.clear ? 'clear' : 'flagged'}</span>
                                <span className="finding-chev" aria-hidden="true">
                                    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                                </span>
                            </button>
                            {open ? <p className="check-detail">{check.detail}</p> : null}
                        </div>
                    );
                })}
            </div>
        </section>
    );
};

export const AbsorptionPicker = ({ onPick }: { onPick: (id: string) => void }) => {
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('All');
    const [visible, setVisible] = useState(12);

    const categories = useMemo(() => Array.from(new Set(absorptionLibrary.map((entry) => entry.category))).sort(), []);
    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return absorptionLibrary.filter((entry) => {
            if (category !== 'All' && entry.category !== category) return false;
            if (!needle) return true;
            return `${entry.name} ${entry.solvent ?? ''} ${entry.category}`.toLowerCase().includes(needle);
        });
    }, [query, category]);

    const peaks = useMemo(() => {
        const map = new Map<string, { wavelength: number; epsilon: number }>();
        for (const entry of absorptionLibrary) {
            let best = -Infinity;
            let at = entry.start;
            entry.values.forEach((value, index) => {
                if (value > best) { best = value; at = entry.start + index * entry.step; }
            });
            map.set(entry.id, { wavelength: Number(at.toFixed(1)), epsilon: best });
        }
        return map;
    }, []);

    return (
        <>
            <div className="search">
                <svg viewBox="0 0 20 20" aria-hidden="true" className="search-icon">
                    <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                    <line x1="12.8" y1="12.8" x2="17" y2="17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                </svg>
                <input
                    type="search"
                    value={query}
                    onChange={(event) => { setQuery(event.target.value); setVisible(12); }}
                    placeholder="Search absorption spectra"
                    aria-label="Search the absorption library"
                />
            </div>

            <div className="cat-select">
                <select value={category} onChange={(event) => { setCategory(event.target.value); setVisible(12); }} aria-label="Absorption category">
                    {['All', ...categories].map((label) => (
                        <option key={label} value={label}>{label === 'All' ? 'All categories' : label}</option>
                    ))}
                </select>
                <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
            </div>

            <div className="list" role="listbox" aria-label="Absorption spectra">
                {filtered.slice(0, visible).map((entry) => {
                    const peak = peaks.get(entry.id) ?? { wavelength: entry.start, epsilon: 0 };
                    return (
                        <button key={entry.id} type="button" role="option" aria-selected={false} className="row" onClick={() => onPick(entry.id)}>
                            <span className="row-name">{entry.name}</span>
                            <span className="row-meta">
                                {`${peak.wavelength.toFixed(1)} nm · ε ${scientific(peak.epsilon)} · ${entry.solvent ?? 'solvent not stated'}`}
                            </span>
                        </button>
                    );
                })}
            </div>

            {filtered.length === 0 ? <p className="empty-body">No absorption spectrum matches that search.</p> : null}

            {filtered.length > visible ? (
                <button type="button" className="btn btn-quiet btn-wide" onClick={() => setVisible((count) => count + 24)}>
                    {`Show ${Math.min(24, filtered.length - visible)} more`}
                </button>
            ) : null}
        </>
    );
};
