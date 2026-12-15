import React from 'react';
import { stokesOf, type Analysis } from './analysis';
import type { LibrarySpectrum } from './data/library';
import type { AbsorptionRecord } from './data/absorption';
import type { Compound } from './data/compounds';
import { scientific, type AbsAnalysis } from './absAnalysis';
import { CombinedChart } from './AbsorptionCard';
import { SpectrumChart } from './SpectrumChart';

type Decision = { status: 'accepted' | 'edited' | 'rejected'; note?: string };

const one = (value: number): string => value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const compact = (value: number): string => {
    const abs = Math.abs(value);
    if (abs >= 1e9) return `${(value / 1e9).toFixed(2)} × 10⁹`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(2)} × 10⁶`;
    if (abs >= 1e4) return `${(value / 1e3).toFixed(1)} × 10³`;
    return Math.round(value).toLocaleString('en-US');
};

const CheckList = ({
    checks,
    decisions,
}: {
    checks: { id: string; title: string; clear: boolean; detail: string }[];
    decisions: Record<string, Decision>;
}) => (
    <>
        {checks.map((check) => {
            const decision = decisions[check.id];
            const status = decision?.status;
            return (
                <div key={check.id} className={`rep-check${check.clear ? '' : ' is-flagged'}`}>
                    <div className="rep-finding-head">
                        <span className="rep-finding-title">{check.title}</span>
                        <span className="rep-check-state">
                            {check.clear ? 'Clear' : 'Flagged'}
                            {status ? (
                                <span className={`rep-decision${status === 'rejected' ? ' is-rejected' : status === 'accepted' ? '' : ' is-open'}`}>
                                    {' · '}
                                    {status === 'accepted' ? 'accepted' : status === 'edited' ? 'edited' : 'rejected'}
                                </span>
                            ) : check.clear ? null : (
                                <span className="rep-decision is-open">{' · '}not yet reviewed</span>
                            )}
                        </span>
                    </div>
                    <p>{check.detail}</p>
                    {decision?.note ? <p><em>Your note:</em> {decision.note}</p> : null}
                </div>
            );
        })}
    </>
);

export const CompoundReportBody = ({
    name,
    compound,
    emission,
    absorption,
    decisions,
    absDecisions,
    processing,
}: {
    name: string;
    compound: Compound | null;
    emission: { entry: LibrarySpectrum | null; analysis: Analysis; excitation: string } | null;
    absorption: { record: AbsorptionRecord; twin: LibrarySpectrum | null; analysis: AbsAnalysis } | null;
    decisions: Record<string, Decision>;
    absDecisions: Record<string, Decision>;
    processing?: string | null;
}) => {
    const em = emission?.analysis.metrics ?? null;
    const ab = absorption?.analysis.metrics ?? null;
    // The Stokes shift is worked out from the two peaks this report prints, so the
    // arithmetic on the page adds up. Each peak keeps its own uncertainty, and the
    // two are added in quadrature because they come from separate measurements.
    const stokesBase = em && ab ? stokesOf(ab.peakWavelength, em.lambdaMax) : null;
    const stokes = stokesBase
        ? { ...stokesBase, uncertainty: Math.sqrt(ab!.peakUncertainty ** 2 + em!.lambdaMaxUncertainty ** 2) }
        : null;
    const sources = [
        compound?.absorptionSource ? `Absorption: ${compound.absorptionSource.dataset}, ${compound.absorptionSource.mirror} — ${compound.absorptionSource.page}` : null,
        compound?.emissionSource ? `Emission: ${compound.emissionSource.dataset}, ${compound.emissionSource.mirror} — ${compound.emissionSource.page}` : null,
    ].filter(Boolean) as string[];

    const emissionRows = em ? [
        { label: 'Peak wavelength (λmax)', value: `${one(em.lambdaMax)} ± ${one(em.lambdaMaxUncertainty)} nm` },
        { label: 'Band width (FWHM)', value: em.fwhm === null ? 'not closed inside the scan' : `${one(em.fwhm)} ± ${one(em.fwhmUncertainty ?? 0)} nm` },
        { label: 'Integrated area', value: em.areaReliable ? `${compact(em.area)} counts·nm over ${em.areaWindowStart?.toFixed(0)}–${em.areaWindowEnd?.toFixed(0)} nm` : 'not usable on this scan' },
        { label: 'Centroid', value: em.centroidReliable ? `${one(em.centroid)} ± ${one(em.centroidUncertainty ?? 0)} nm` : 'not usable on this scan' },
        ...(em.stokesShiftNm !== null ? [{ label: 'Emission peak minus the typed excitation', value: `${one(em.stokesShiftNm)} nm · ${Math.round(em.stokesShiftCm ?? 0).toLocaleString('en-US')} cm⁻¹` }] : []),
    ] : [];

    const absorptionRows = ab ? [
        { label: 'Peak wavelength (λmax)', value: `${one(ab.peakWavelength)} ± ${one(ab.peakUncertainty)} nm` },
        { label: 'Molar absorptivity at the peak', value: `${scientific(ab.peakEpsilon)} M⁻¹ cm⁻¹` },
        { label: 'Band width (FWHM)', value: ab.fwhm === null ? 'not closed inside the scan' : `${one(ab.fwhm)} ± ${one(ab.fwhmUncertainty ?? 0)} nm` },
        { label: 'Bands in the file', value: `${ab.bands.length + 1}` },
        ...(ab.emissionPeak !== null ? [{ label: 'Emission peak (from the emission file)', value: `${one(ab.emissionPeak)} nm` }] : []),
        ...(stokes
            ? [{ label: 'Stokes shift (emission peak minus absorption peak)', value: `${one(stokes.nm)} ± ${one(stokes.uncertainty)} nm · ${stokes.cm.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm⁻¹` }]
            : []),
    ] : [];

    return (
        <>
            <div className="rep-head">
                <div>
                    <div className="rep-kicker">Spectrum report</div>
                    <h1 className="rep-title">{name}</h1>
                    <div className="rep-sub">
                        {[compound?.category ?? null, compound?.cas ? `CAS ${compound.cas}` : null].filter(Boolean).join(' · ') || 'Loaded from the device'}
                    </div>
                </div>
                <div className="rep-stamp">
                    {new Date().toLocaleDateString('en-GB', { day: 'numeric', month: 'long', year: 'numeric' })}
                    {sources.map((line) => (<React.Fragment key={line}><br />{line}</React.Fragment>))}
                </div>
            </div>

            <div className="rep-section">
                <div className="rep-h">Peaks</div>
                <div className="rep-hero">
                    {em ? (<span className="rep-hero-part"><strong>{one(em.lambdaMax)}</strong><span>nm emission</span></span>) : null}
                    {ab ? (<span className="rep-hero-part"><strong>{one(ab.peakWavelength)}</strong><span>nm absorption</span></span>) : null}
                </div>
                {em && ab && stokes ? (
                    <p className="rep-body">{`Stokes shift ${one(stokes.nm)} ± ${one(stokes.uncertainty)} nm (${stokes.cm.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })} cm⁻¹): the emission peak minus the absorption peak, both as measured here, with the two peak uncertainties added together${ab.differs.length ? `. The traces were not recorded under the same conditions (${ab.differs.join(' and ')}), so treat the shift as approximate` : ''}.`}</p>
                ) : null}
                {em && !ab ? (
                    <p className="rep-body">
                        {compound
                            ? 'The library holds an emission spectrum for this compound and no absorption spectrum, so no Stokes shift is computed here.'
                            : 'No absorption spectrum is paired with this file, so no Stokes shift is computed here.'}
                    </p>
                ) : null}
                {ab && !em ? (
                    <p className="rep-body">
                        {compound
                            ? 'The library holds an absorption spectrum for this compound and no emission spectrum, so no Stokes shift is computed here.'
                            : 'No emission spectrum is paired with this file, so no Stokes shift is computed here.'}
                    </p>
                ) : null}
            </div>

            {em ? (
                <>
                    <div className="rep-section">
                        <div className="rep-h">Emission measurements</div>
                        <table className="rep-metrics">
                            <tbody>
                                {emissionRows.map((row) => (
                                    <tr key={row.label}><th scope="row">{row.label}</th><td>{row.value}</td></tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">Emission conditions</div>
                        <div className="rep-conditions">
                            {(emission!.entry
                                ? [
                                    ['Solvent', emission!.entry.solvent ?? 'not stated'],
                                    ['Excitation', emission!.entry.excitation ? `${emission!.entry.excitation} nm` : emission!.excitation ? `${emission!.excitation} nm (typed)` : 'not stated'],
                                    ['Instrument', emission!.entry.instrument ?? 'not stated'],
                                    ['Bandpass', emission!.entry.bandpass ? `${emission!.entry.bandpass} nm` : 'not stated'],
                                    ['Step', `${emission!.entry.step} nm`],
                                    ['Integration', emission!.entry.integration ?? 'not stated'],
                                    ['Recorded', emission!.entry.date ?? 'not stated'],
                                    ['Source', emission!.entry.dataset ?? 'not stated'],
                                ]
                                : [
                                    ['Spectrum', 'loaded from the device'],
                                    ['Excitation', emission!.excitation ? `${emission!.excitation} nm` : 'not stated'],
                                    ['Points', `${em.pointCount}`],
                                    ['Step', `${em.step} nm`],
                                ]
                            ).map(([label, value]) => (
                                <div key={label}><span>{label}</span><b>{value}</b></div>
                            ))}
                            {processing ? <div><span>Processing</span><b>{processing}</b></div> : null}
                        </div>
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">What limits the emission numbers</div>
                        {em.notes.map((note) => <p key={note} className="rep-body">{note}</p>)}
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">Emission curve</div>
                        <div className="rep-chart"><SpectrumChart result={emission!.analysis} /></div>
                    </div>
                </>
            ) : null}

            {absorption ? (
                <>
                    <div className="rep-section">
                        <div className="rep-h">Absorption measurements</div>
                        <table className="rep-metrics">
                            <tbody>
                                {absorptionRows.map((row) => (
                                    <tr key={row.label}><th scope="row">{row.label}</th><td>{row.value}</td></tr>
                                ))}
                            </tbody>
                        </table>
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">Absorption conditions</div>
                        <div className="rep-conditions">
                            {([
                                ['Solvent', absorption.record.solvent ?? 'not stated'],
                                ['Instrument', absorption.record.instrument ?? 'not stated'],
                                ['Recorded', absorption.record.date ?? 'not stated'],
                                ['Recorded by', absorption.record.by ?? 'not stated'],
                                ['Category', absorption.record.category],
                                ['Scan range', `${ab!.rangeStart}–${ab!.rangeEnd} nm`],
                                ['Step', `${ab!.step} nm`],
                                ['Source', absorption.record.dataset || 'supplied'],
                            ] as [string, string][]).map(([label, value]) => (
                                <div key={label}><span>{label}</span><b>{value}</b></div>
                            ))}
                        </div>
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">What limits the absorption numbers</div>
                        {ab!.notes.map((note) => <p key={note} className="rep-body">{note}</p>)}
                    </div>
                    <div className="rep-section">
                        <div className="rep-h">Absorption curve</div>
                        <div className="rep-chart"><CombinedChart record={absorption.record} twin={absorption.twin} /></div>
                        <p className="rep-cap">
                            {absorption.twin
                                ? 'Solid: molar absorptivity (left axis). Dashed: the emission spectrum of the same compound (right axis, scaled to its own peak). Two separate measurements, not one scan.'
                                : 'Absorption only: the library holds no emission spectrum for this compound.'}
                        </p>
                    </div>
                </>
            ) : null}

            {em ? (
                <div className="rep-section">
                    <div className="rep-h">Emission checks: {emission!.analysis.checks.filter((check) => !check.clear).length} of five flagged</div>
                    <CheckList checks={emission!.analysis.checks} decisions={decisions} />
                </div>
            ) : null}

            {absorption ? (
                <div className="rep-section">
                    <div className="rep-h">Absorption checks: {absorption.analysis.checks.filter((check) => !check.clear).length} of five flagged</div>
                    <CheckList checks={absorption.analysis.checks} decisions={absDecisions} />
                </div>
            ) : null}

            <div className="rep-note">
                <strong>The checks are heuristics, not a diagnosis.</strong> Each is a fixed rule applied to the numbers on this page, with no blank subtraction, no standard and no knowledge of the instrument beyond what the source recorded. A flag is a prompt to look, not a verdict. Where a number is limited by the step, the bandpass or the baseline, that is said beside it; nothing here carries precision the file does not support. The spectra are the work of the PhotochemCAD database, used here privately and not re-measured.
            </div>
        </>
    );
};
