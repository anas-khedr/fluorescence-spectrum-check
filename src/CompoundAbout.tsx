import React from 'react';
import type { Compound } from './data/compounds';
import { profiles } from './data/profiles';
import { forensicNotes } from './data/forensic';
import { scientific } from './absAnalysis';

const one = (value: number): string => value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

export const CompoundAbout = ({
    compound,
    absorptionStated,
    absorptionEpsilon,
    emissionStated,
}: {
    compound: Compound;
    absorptionStated: number | null;
    absorptionEpsilon: number | null;
    emissionStated: number | null;
}) => {
    const profile = profiles[compound.key] ?? null;
    const forensic = forensicNotes[compound.key] ?? null;
    const qy = compound.absorption?.qy ?? (compound.emission?.qy ? Number(String(compound.emission.qy).replace(/[^0-9.eE+-]/g, '')) : null);

    const rows: { label: string; value: string; note?: string }[] = [];
    // These two are what the source file states, not what this app measures from it, so
    // they carry the label and a note. The readouts above print the measured peaks.
    if (absorptionStated !== null) {
        rows.push({ label: 'Absorption maximum (as published)', value: `${one(absorptionStated)} nm`, note: 'stated in the source file; the readout shows the peak measured from it' });
    }
    if (emissionStated !== null) {
        rows.push({ label: 'Emission maximum (as published)', value: `${one(emissionStated)} nm`, note: 'stated in the source file; the readout shows the peak measured from it' });
    }
    if (absorptionEpsilon !== null) rows.push({ label: 'Molar absorptivity at the absorption peak', value: `${scientific(absorptionEpsilon)} M⁻¹ cm⁻¹` });
    rows.push({
        label: 'Fluorescence quantum yield',
        value: qy !== null && Number.isFinite(qy) ? String(qy) : 'not stated',
        note: qy !== null ? 'as published by the database, not measured here' : undefined,
    });
    rows.push({ label: 'Fluorescence lifetime', value: 'not available', note: 'no source read for this build states one' });

    return (
        <section className="card about-card" aria-label="About this compound">
            <div className="card-head">
                <span className="eyebrow">About</span>
                {profile ? <a className="source-link" href={profile.url} target="_blank" rel="noreferrer">{profile.kind === 'parent' ? `Article on ${profile.title}` : 'Source'}</a> : null}
            </div>

            {profile ? (
                <>
                    <p className="about-desc">
                        {profile.kind === 'parent' ? <span className="about-lead">{`On ${profile.title}, the parent compound: `}</span> : null}
                        {profile.description}
                    </p>
                    {profile.uses ? <p className="about-line"><span>Uses</span>{profile.uses}</p> : null}
                    {profile.fluorescence ? <p className="about-line"><span>In fluorescence</span>{profile.fluorescence}</p> : null}
                    {/^https?:\/\/en\.wikipedia\.org\//.test(profile.url) ? (
                        <p className="fine">
                            Description from <a href={profile.url} target="_blank" rel="noreferrer">Wikipedia</a>, licensed{' '}
                            <a href="https://creativecommons.org/licenses/by-sa/4.0/" target="_blank" rel="noreferrer">CC BY-SA 4.0</a>.
                            The text may be edited from the article; the rest of this page is not.
                        </p>
                    ) : null}
                </>
            ) : (
                <p className="fine">No description available. No source read for this build describes this compound, so nothing is written here.</p>
            )}

            {forensic ? (
                <div className="about-forensic">
                    <span>Latent fingerprint work</span>
                    <p>{forensic.text}</p>
                    <a href={forensic.url} target="_blank" rel="noreferrer">{forensic.source}</a>
                </div>
            ) : null}

            <table className="metrics about-props">
                <tbody>
                    {rows.map((row) => (
                        <tr key={row.label}>
                            <th scope="row">{row.label}</th>
                            <td>
                                <span className={row.value === 'not available' || row.value === 'not stated' ? 'metric-none' : 'metric-value'}>{row.value}</span>
                                {row.note ? <span className="metric-unit">{row.note}</span> : null}
                            </td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </section>
    );
};
