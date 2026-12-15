import React from 'react';
import type { Compound } from './data/compounds';

const one = (value: number): string => value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

const Part = ({ label, source }: { label: string; source: NonNullable<Compound['emissionSource']> }) => (
    <div className="prov-row">
        <span className="prov-part">{label}</span>
        <span className="prov-body">
            <b>{source.dataset}</b>
            {source.version ? ` · ${source.version}` : ''}
            {source.mirror ? ` · ${source.mirror}` : ''}
            {source.page ? <a href={source.page} target="_blank" rel="noreferrer">source page</a> : null}
        </span>
    </div>
);

export const CompoundHeader = ({
    compound,
    absorptionPeak,
    emissionPeak,
    stokes,
    actions,
    savedNote,
    savedView,
}: {
    compound: Compound;
    absorptionPeak: number | null;
    emissionPeak: number | null;
    stokes: { nm: number; cm: number } | null;
    actions: React.ReactNode;
    savedNote?: string | null;
    savedView?: { name: string; savedAt: string } | null;
}) => {
    const parts: string[] = [];
    if (absorptionPeak !== null) parts.push(`absorption ${one(absorptionPeak)} nm`);
    if (emissionPeak !== null) parts.push(`emission ${one(emissionPeak)} nm`);
    if (stokes) parts.push(`Stokes, absorption to emission, ${one(stokes.nm)} nm · ${stokes.cm.toLocaleString('en-US', { maximumFractionDigits: 1 })} cm⁻¹`);

    return (
        <section className="card compound-card" aria-label="Compound">
            <div className="readout-head">
                <h1 className="compound">{compound.name}</h1>
                <span className="compound-cat">{compound.category}</span>
            </div>
            {savedView ? (
                <p className="finding-note saved-view">
                    <span>Opened from a saved record</span>
                    {`${savedView.name}, saved ${new Date(savedView.savedAt).toLocaleString('en-GB', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}. The numbers below are measured again from the library trace with the settings on this page, so they can differ slightly from the figures stored in the record.`}
                </p>
            ) : null}
            <p className="conditions">
                {[
                    compound.cas ? `CAS ${compound.cas}` : null,
                    compound.absorption?.solvent ?? compound.emission?.solvent ?? 'solvent not stated',
                ].filter(Boolean).join(' · ')}
            </p>
            {parts.length ? <p className="parts-line">{parts.join(' · ')}</p> : null}

            <div className="prov">
                {compound.absorptionSource ? <Part label="Absorption" source={compound.absorptionSource} /> : null}
                {compound.emissionSource ? <Part label="Emission" source={compound.emissionSource} /> : null}
            </div>

            {savedNote !== undefined && savedNote !== null ? (
                <p className="finding-note"><span>Your note</span>{savedNote || 'No note was saved with this measurement.'}</p>
            ) : null}

            {actions}
        </section>
    );
};
