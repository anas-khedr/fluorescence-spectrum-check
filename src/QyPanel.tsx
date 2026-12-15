import React, { useMemo, useState } from 'react';
import type { Analysis } from './analysis';
import type { LibrarySpectrum } from './data/library';

// Refractive indices of common solvents at the sodium D line (589 nm), 20-25 C.
// Sources: standard solvent tables (water 1.3330, ethanol 1.3611, methanol 1.3288,
// cyclohexane 1.4262, n-hexane 1.3749, 1,4-dioxane 1.4224, acetonitrile 1.3441,
// dimethyl sulfoxide 1.4793, chloroform 1.4459, toluene 1.4961, benzene 1.5011,
// acetone 1.3588, dichloromethane 1.4242, ethyl acetate 1.3720, glycerol 1.4746).
const REFRACTIVE: Record<string, number> = {
    water: 1.333,
    '0.5 m h2so4': 1.34,
    '0.1 m naoh': 1.334,
    'sulfuric acid': 1.34,
    ethanol: 1.361,
    methanol: 1.329,
    cyclohexane: 1.426,
    hexane: 1.375,
    'n-hexane': 1.375,
    '1,4-dioxane': 1.422,
    dioxane: 1.422,
    acetonitrile: 1.344,
    dmso: 1.479,
    'dimethyl sulfoxide': 1.479,
    chloroform: 1.446,
    toluene: 1.496,
    benzene: 1.501,
    acetone: 1.359,
    dichloromethane: 1.424,
    'ethyl acetate': 1.372,
    glycerol: 1.475,
    'ethylene glycol': 1.432,
    isopropanol: 1.377,
    '2-propanol': 1.377,
    'isopropyl alcohol': 1.377,
    butanol: 1.399,
    '1-butanol': 1.399,
    thf: 1.407,
    'tetrahydrofuran': 1.407,
    'phosphate buffer': 1.334,
    'pbs': 1.334,
    'buffer': 1.334,
};

export const refractiveIndex = (solvent: string | null | undefined): number | null => {
    if (!solvent) return null;
    const key = solvent.trim().toLowerCase();
    if (REFRACTIVE[key] !== undefined) return REFRACTIVE[key];
    const stripped = key.replace(/\(.*?\)/g, '').trim();
    if (REFRACTIVE[stripped] !== undefined) return REFRACTIVE[stripped];
    const withoutModifier = stripped.replace(/^(basic|acidic|aqueous|neutral|dilute|concentrated|pure|dry)\s+/, '');
    if (REFRACTIVE[withoutModifier] !== undefined) return REFRACTIVE[withoutModifier];
    const first = withoutModifier.split(/[\s,+]/)[0];
    if (REFRACTIVE[first] !== undefined) return REFRACTIVE[first];
    return null;
};

const trapezoid = (values: number[], step: number): number => {
    let total = 0;
    for (let i = 1; i < values.length; i += 1) total += ((values[i] + values[i - 1]) / 2) * step;
    return total;
};

export const integratedArea = (entry: LibrarySpectrum): number => trapezoid(entry.values, entry.step);

export type QyInputs = {
    phiStandard: number;
    intensitySample: number;
    intensityStandard: number;
    absorbanceSample: number;
    absorbanceStandard: number;
    nSample: number;
    nStandard: number;
};

export const relativeQuantumYield = (inputs: QyInputs): number =>
    inputs.phiStandard
    * (inputs.intensitySample / inputs.intensityStandard)
    * (inputs.absorbanceStandard / inputs.absorbanceSample)
    * ((inputs.nSample ** 2) / (inputs.nStandard ** 2));

const superscript = (exponent: number): string => {
    const map: Record<string, string> = { '0': '⁰', '1': '¹', '2': '²', '3': '³', '4': '⁴', '5': '⁵', '6': '⁶', '7': '⁷', '8': '⁸', '9': '⁹', '-': '⁻', '+': '' };
    return String(exponent).split('').map((character) => map[character] ?? character).join('');
};

// Same shape as the compact formatter the readout and the report use, so one number never
// appears as 6.4231e+9 here and 6.42 × 10⁹ one screen away.
const fmt = (value: number, digits = 4): string => {
    if (!Number.isFinite(value)) return '—';
    const abs = Math.abs(value);
    if (value !== 0 && abs < 0.001) {
        const [mantissa, exponent] = value.toExponential(3).split('e');
        return `${mantissa} × 10${superscript(Number(exponent))}`;
    }
    if (abs >= 1e9) return `${(value / 1e9).toFixed(2)} × 10⁹`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(2)} × 10⁶`;
    if (abs >= 1e4) return `${(value / 1e3).toFixed(1)} × 10³`;
    return value.toFixed(digits);
};

// Five significant figures in plain digits, so an integrated intensity reads 5,853,800
// rather than 5.8538e+6.
const sig = (value: number): string => {
    const abs = Math.abs(value);
    if (abs !== 0 && (abs < 0.001 || abs >= 1e9)) return fmt(value);
    return value.toLocaleString('en-US', { maximumSignificantDigits: 5 });
};

export const QyPanel = ({ analysis, sampleSolvent, standards, sampleName }: {
    analysis: Analysis | null;
    sampleSolvent: string | null;
    sampleName: string;
    standards: LibrarySpectrum[];
}) => {
    const [standardId, setStandardId] = useState('');
    const [absSample, setAbsSample] = useState('');
    const [absStandard, setAbsStandard] = useState('');
    const [nSample, setNSample] = useState('');
    const [nStandardTyped, setNStandardTyped] = useState('');

    const standard = useMemo(() => standards.find((entry) => entry.id === standardId) ?? null, [standards, standardId]);

    const phiStandard = useMemo(() => {
        if (!standard || !standard.qy) return null;
        const parsed = Number(String(standard.qy).replace(/[^0-9.eE+-]/g, ''));
        return Number.isFinite(parsed) && parsed > 0 ? parsed : null;
    }, [standard]);

    const intensitySample = analysis?.metrics.area ?? null;
    const intensityStandard = standard ? integratedArea(standard) : null;
    const nStandard = standard ? (nStandardTyped.trim() ? Number(nStandardTyped) : refractiveIndex(standard.solvent)) : null;
    const nSampleValue = nSample.trim() ? Number(nSample) : refractiveIndex(sampleSolvent);
    const aSample = absSample.trim() ? Number(absSample) : null;
    const aStandard = absStandard.trim() ? Number(absStandard) : null;

    const missing: string[] = [];
    if (!standard) missing.push('a standard with a recorded quantum yield');
    else if (phiStandard === null) missing.push('the standard\'s quantum yield (the entry has no usable value)');
    if (intensitySample === null) missing.push('the integrated intensity of your spectrum (the scan has no usable baseline, so the area is not computed)');
    if (intensityStandard === null) missing.push('the standard\'s spectrum (needed for its integrated intensity)');
    if (aSample === null) missing.push('the absorbance of your sample at the excitation wavelength');
    if (aStandard === null) missing.push('the absorbance of the standard at the excitation wavelength');
    if (nSampleValue === null) missing.push('the refractive index of your solvent (not in the table, type it)');
    if (nStandard === null) missing.push(`the refractive index of the standard's solvent (${standard?.solvent ?? 'not stated'})`);

    const ready = missing.length === 0 && phiStandard !== null && intensitySample !== null && intensityStandard !== null && aSample !== null && aStandard !== null && nSampleValue !== null && nStandard !== null;

    const result = ready
        ? relativeQuantumYield({
            phiStandard: phiStandard as number,
            intensitySample: intensitySample as number,
            intensityStandard: intensityStandard as number,
            absorbanceSample: aSample as number,
            absorbanceStandard: aStandard as number,
            nSample: nSampleValue as number,
            nStandard: nStandard as number,
        })
        : null;

    return (
        <section className="card qy-card" aria-label="Quantum yield">
            <div className="block-head">
                <h2 className="h2">Quantum yield, relative method</h2>
                <span className={`pill${result === null ? '' : ' is-clear'}`}>{result === null ? 'incomplete' : fmt(result)}</span>
            </div>
            <p className="lede">
                Compares your sample against a standard of known quantum yield, using the ratio of integrated emission intensities,
                the ratio of absorbances at the excitation wavelength, and the ratio of the squared refractive indices of the two solvents.
            </p>
            <p className="formula" dir="ltr">{'Φx = Φst × (Ix / Ist) × (Ast / Ax) × (nx² / nst²)'}</p>

            <label className="field">
                <span className="field-label">Standard</span>
                <span className="field-input is-select">
                    <select value={standardId} onChange={(event) => setStandardId(event.target.value)} aria-label="Standard with a known quantum yield">
                        <option value="">Choose a standard</option>
                        {standards.map((entry) => (
                            <option key={entry.id} value={entry.id}>
                                {`${entry.compound} · ${entry.solvent ?? 'solvent not stated'} · Φ ${entry.qy}`}
                            </option>
                        ))}
                    </select>
                </span>
            </label>

            <div className="qy-grid">
                <label className="field">
                    <span className="field-label">Absorbance of your sample at the excitation wavelength</span>
                    <span className="field-input">
                        <input type="number" inputMode="decimal" value={absSample} onChange={(event) => setAbsSample(event.target.value)} placeholder="e.g. 0.048" aria-label="Absorbance of your sample" />
                    </span>
                </label>
                <label className="field">
                    <span className="field-label">Absorbance of the standard at the excitation wavelength</span>
                    <span className="field-input">
                        <input type="number" inputMode="decimal" value={absStandard} onChange={(event) => setAbsStandard(event.target.value)} placeholder="e.g. 0.051" aria-label="Absorbance of the standard" />
                    </span>
                </label>
                <label className="field">
                    <span className="field-label">{`Refractive index of the standard's solvent (${standard?.solvent ?? 'not stated'})`}</span>
                    <span className="field-input">
                        <input type="number" inputMode="decimal" value={nStandardTyped} onChange={(event) => setNStandardTyped(event.target.value)} placeholder={standard && refractiveIndex(standard.solvent) !== null ? String(refractiveIndex(standard.solvent)) : 'type it'} aria-label="Refractive index of the standard's solvent" />
                    </span>
                </label>
                <label className="field">
                    <span className="field-label">{`Refractive index of your solvent (${sampleSolvent ?? 'not stated'})`}</span>
                    <span className="field-input">
                        <input type="number" inputMode="decimal" value={nSample} onChange={(event) => setNSample(event.target.value)} placeholder={refractiveIndex(sampleSolvent) !== null ? String(refractiveIndex(sampleSolvent)) : 'type it'} aria-label="Refractive index of your solvent" />
                    </span>
                </label>
            </div>

            <table className="metrics">
                <tbody>
                    <tr>
                        <th scope="row">Φst, recorded for the standard</th>
                        <td><span className={phiStandard === null ? 'metric-none' : 'metric-value'}>{phiStandard === null ? '—' : fmt(phiStandard)}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">Ix, integrated intensity of your spectrum</th>
                        <td><span className={intensitySample === null ? 'metric-none' : 'metric-value'}>{intensitySample === null ? '—' : sig(intensitySample)}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">Ist, integrated intensity of the standard</th>
                        <td><span className={intensityStandard === null ? 'metric-none' : 'metric-value'}>{intensityStandard === null ? '—' : sig(intensityStandard)}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">Ax, your absorbance</th>
                        <td><span className={aSample === null ? 'metric-none' : 'metric-value'}>{aSample === null ? '—' : aSample}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">Ast, the standard's absorbance</th>
                        <td><span className={aStandard === null ? 'metric-none' : 'metric-value'}>{aStandard === null ? '—' : aStandard}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">nx, your solvent</th>
                        <td><span className={nSampleValue === null ? 'metric-none' : 'metric-value'}>{nSampleValue === null ? '—' : nSampleValue}</span></td>
                    </tr>
                    <tr>
                        <th scope="row">nst, the standard's solvent</th>
                        <td><span className={nStandard === null ? 'metric-none' : 'metric-value'}>{nStandard === null ? '—' : nStandard}</span></td>
                    </tr>
                </tbody>
            </table>

            {result !== null ? (
                <p className="qy-result">
                    <span className="hero-num">{fmt(result)}</span>
                    <span className="hero-label">quantum yield of {sampleName}</span>
                </p>
            ) : (
                <p className="alert alert-note" role="note">
                    {`No number yet. Still needed: ${missing.join('; ')}.`}
                </p>
            )}

            <p className="fine">
                The formula is the standard relative method (Williams, Winfield and Miller, Analyst 1983). Two assumptions sit behind the
                number and neither is checked by the tool: the standard's integrated intensity comes from the library file, so it carries that
                instrument's spectral response and bandpass rather than yours, and both absorbances are assumed to be measured at the same
                excitation wavelength with matched slit widths. Matching the two absorbances to within a few percent is what keeps the
                ratio meaningful. Treat the result as indicative, not a measurement.
            </p>
        </section>
    );
};
