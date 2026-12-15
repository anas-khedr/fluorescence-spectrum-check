import React from 'react';
import type { ProcessingSettings, ProcessedResult } from './processing';

const WINDOWS = [5, 7, 9, 11, 15, 21, 31];

export const ProcessingCard = ({
    settings,
    onChange,
    processed,
    onReset,
}: {
    settings: ProcessingSettings;
    onChange: (next: ProcessingSettings) => void;
    processed: ProcessedResult | null;
    onReset: () => void;
}) => {
    const set = (patch: Partial<ProcessingSettings>) => onChange({ ...settings, ...patch });
    return (
        <section className="card" aria-label="Processing">
            <div className="card-head">
                <span className="eyebrow">Processing</span>
                <button type="button" className="btn btn-quiet btn-sm" onClick={onReset}>Reset</button>
            </div>
            <p className="fine">Applied before any number is measured. The raw trace stays in memory and the chart can show it.</p>

            <div className="proc-row">
                <label className="proc-toggle">
                    <input
                        type="checkbox"
                        checked={settings.smoothOn}
                        onChange={(event) => set({ smoothOn: event.target.checked })}
                    />
                    <span>Savitzky-Golay smoothing</span>
                </label>
                <div className="proc-controls">
                    <label className="field">
                        <span className="field-label">Window</span>
                        <span className="field-input">
                            <select
                                value={settings.smoothWindow}
                                onChange={(event) => set({ smoothWindow: Number(event.target.value) })}
                                disabled={!settings.smoothOn}
                                aria-label="Smoothing window in points"
                            >
                                {WINDOWS.map((value) => <option key={value} value={value}>{`${value} points`}</option>)}
                            </select>
                        </span>
                    </label>
                    <label className="field">
                        <span className="field-label">Order</span>
                        <span className="field-input">
                            <select
                                value={settings.smoothOrder}
                                onChange={(event) => set({ smoothOrder: Number(event.target.value) })}
                                disabled={!settings.smoothOn}
                                aria-label="Smoothing polynomial order"
                            >
                                {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{`order ${value}`}</option>)}
                            </select>
                        </span>
                    </label>
                </div>
            </div>

            <div className="proc-row">
                <label className="proc-toggle">
                    <input
                        type="checkbox"
                        checked={settings.baselineOn}
                        onChange={(event) => set({ baselineOn: event.target.checked })}
                    />
                    <span>Polynomial baseline</span>
                </label>
                <div className="proc-controls">
                    <label className="field">
                        <span className="field-label">Order</span>
                        <span className="field-input">
                            <select
                                value={settings.baselineOrder}
                                onChange={(event) => set({ baselineOrder: Number(event.target.value) })}
                                disabled={!settings.baselineOn}
                                aria-label="Baseline polynomial order"
                            >
                                {[1, 2, 3, 4].map((value) => <option key={value} value={value}>{`order ${value}`}</option>)}
                            </select>
                        </span>
                    </label>
                </div>
                <div className="proc-anchors">
                    <label className="field">
                        <span className="field-label">Left anchor, nm</span>
                        <span className="field-input proc-pair">
                            <input
                                type="number"
                                value={settings.anchorLeft?.from ?? ''}
                                onChange={(event) => set({ anchorLeft: { from: Number(event.target.value), to: settings.anchorLeft?.to ?? Number(event.target.value) } })}
                                disabled={!settings.baselineOn}
                                aria-label="Left anchor start"
                            />
                            <input
                                type="number"
                                value={settings.anchorLeft?.to ?? ''}
                                onChange={(event) => set({ anchorLeft: { from: settings.anchorLeft?.from ?? Number(event.target.value), to: Number(event.target.value) } })}
                                disabled={!settings.baselineOn}
                                aria-label="Left anchor end"
                            />
                        </span>
                    </label>
                    <label className="field">
                        <span className="field-label">Right anchor, nm</span>
                        <span className="field-input proc-pair">
                            <input
                                type="number"
                                value={settings.anchorRight?.from ?? ''}
                                onChange={(event) => set({ anchorRight: { from: Number(event.target.value), to: settings.anchorRight?.to ?? Number(event.target.value) } })}
                                disabled={!settings.baselineOn}
                                aria-label="Right anchor start"
                            />
                            <input
                                type="number"
                                value={settings.anchorRight?.to ?? ''}
                                onChange={(event) => set({ anchorRight: { from: settings.anchorRight?.from ?? Number(event.target.value), to: Number(event.target.value) } })}
                                disabled={!settings.baselineOn}
                                aria-label="Right anchor end"
                            />
                        </span>
                    </label>
                </div>
            </div>

            <div className="proc-row">
                <label className="proc-toggle">
                    <span>Normalise</span>
                </label>
                <div className="proc-seg" role="group" aria-label="Normalisation">
                    <button type="button" className={`btn btn-sm${settings.normalise === 'none' ? ' btn-primary' : ' btn-quiet'}`} onClick={() => set({ normalise: 'none' })}>As exported</button>
                    <button type="button" className={`btn btn-sm${settings.normalise === 'max' ? ' btn-primary' : ' btn-quiet'}`} onClick={() => set({ normalise: 'max' })}>To the maximum</button>
                </div>
            </div>

            <label className="field">
                <span className="field-label">{`Peaks above ${settings.prominence}% of the range`}</span>
                <span className="field-input">
                    <input
                        type="range"
                        min={1}
                        max={30}
                        step={1}
                        value={settings.prominence}
                        onChange={(event) => set({ prominence: Number(event.target.value) })}
                        aria-label="Peak prominence threshold"
                    />
                </span>
            </label>

            {processed ? (
                <>
                    <p className="proc-line">{processed.description}</p>
                    {processed.notes.length ? (
                        <ul className="import-notes">
                            {processed.notes.map((note) => <li key={note}>{note}</li>)}
                        </ul>
                    ) : null}
                    {processed.peaks.length ? (
                        <p className="fine">
                            {`Peaks found: ${processed.peaks.map((peak) => `${peak.wavelength.toFixed(1)} nm`).join(', ')}.`}
                        </p>
                    ) : (
                        <p className="fine">No peak stands above that threshold.</p>
                    )}
                </>
            ) : null}
        </section>
    );
};
