import React, { useEffect, useMemo, useRef, useState } from 'react';
import { analyze, stokesOf, type Analysis, type Spectrum } from './analysis';
import { categories, library, type LibrarySpectrum } from './data/library';
import { compoundCategories, compoundKeyForAbsorptionId, compounds, type Compound } from './data/compounds';
import { CompoundHeader } from './CompoundHeader';
import { CompoundAbout } from './CompoundAbout';
import { SpectrumChart } from './SpectrumChart';
import { rankLibrary } from './match';
import { loadHistory, persistHistory, newId, whenSaved, type SavedCompound } from './history';
import { REPORT_CSS, buildReportDocument, escapeHtml } from './report';
import { absorptionLibrary, type AbsorptionRecord } from './data/absorption';
import { AbsorptionChecks, AbsorptionCurve, AbsorptionReadout, findEmissionTwin } from './AbsorptionCard';
import { CompoundReportBody } from './CompoundReport';
import { analyzeAbsorption, recordPeak, scientific } from './absAnalysis';
import { QyPanel } from './QyPanel';
import { ImportPanel } from './ImportPanel';
import { EemView } from './EemView';
import { LifetimeScreen } from './LifetimeScreen';
import { CalibrationScreen } from './CalibrationScreen';
import { ProcessingCard } from './ProcessingCard';
import { defaultSettings, processSpectrum, type ProcessingSettings } from './processing';
import type { DecayImport, MatrixImport } from './importing';

type Decision = { status: 'accepted' | 'edited' | 'rejected'; note?: string };

// A saved absorption record keeps the trace, so its peak is measured again from that
// same trace; the number in the saved list is then the one the readout showed.
const savedAbsorptionPeak = (record: AbsorptionRecord): number =>
    analyzeAbsorption(record, findEmissionTwin(record, library)).metrics.peakWavelength;

const compact = (value: number): string => {
    const abs = Math.abs(value);
    if (abs >= 1e9) return `${(value / 1e9).toFixed(2)} × 10⁹`;
    if (abs >= 1e6) return `${(value / 1e6).toFixed(2)} × 10⁶`;
    if (abs >= 1e4) return `${(value / 1e3).toFixed(1)} × 10³`;
    return Math.round(value).toLocaleString('en-US');
};

const one = (value: number): string => value.toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });

// A value and its uncertainty in the same power of ten, so an area never reads
// 5.71 × 10⁹ ± 38.08 × 10⁶.
const compactPair = (value: number, uncertainty: number): string => {
    const abs = Math.abs(value);
    const exponent = abs >= 1e9 ? 9 : abs >= 1e6 ? 6 : abs >= 1e4 ? 3 : 0;
    if (!exponent) return `${Math.round(value).toLocaleString('en-US')} ± ${Math.round(uncertainty).toLocaleString('en-US')}`;
    const divisor = 10 ** exponent;
    const suffix = exponent === 9 ? ' × 10⁹' : exponent === 6 ? ' × 10⁶' : ' × 10³';
    // When the uncertainty is far smaller than the value, keeping it in the value's power
    // of ten would round it to 0.00; print it in plain digits instead.
    if (Math.abs(uncertainty) / divisor < 0.01) return `${(value / divisor).toFixed(2)}${suffix} ± ${Math.round(uncertainty).toLocaleString('en-US')}`;
    return `${(value / divisor).toFixed(2)} ± ${(uncertainty / divisor).toFixed(2)}${suffix}`;
};

const spectrumOf = (entry: { start: number; step: number; values: number[] }): Spectrum => ({ start: entry.start, step: entry.step, values: entry.values });
// A fresh clone ships no library, so there is no default compound and no spectrum.
// Both stand-ins keep the screens mounted: the app opens on the import panel and the
// empty-library notice instead of throwing on an undefined record.
const EMPTY_SPECTRUM: Spectrum = { start: 0, step: 1, values: [0, 0] };

const EMPTY_COMPOUND: Compound = {
    key: '__none',
    id: 'none',
    name: 'No compound',
    category: '-',
    cas: null,
    emission: null,
    absorption: null,
    emissionSource: null,
    absorptionSource: null,
};

const libraryEmpty = compounds.length === 0;

const defaultCompound =
    compounds.find((entry) => /quinine/i.test(entry.name) && entry.emission && entry.absorption)
    ?? compounds.find((entry) => entry.emission && entry.absorption)
    ?? compounds[0]
    ?? EMPTY_COMPOUND;

const arabic = [
    'دوّر بالاسم أو اختار فئة، واضغط على اسم المركب عشان تحمّل طيفه.',
    'أو الصق عمودين من الأرقام (الطول الموجي، والشدة) واضغط Load، وينفع ترفع ملف CSV أو TXT.',
    'اكتب طول موجة الإثارة لو عرفه، عشان تطلع إزاحة ستوكس.',
    'تحت هتلاقي λmax و FWHM والمساحة والمركز، والرسم وفيه العلامات.',
    'كل ملاحظة ليها Accept أو Edit أو Reject. عدّلها أو ارفضها زي ما تشوف.',
    'الرأي الثاني مبني على نفس القواعد، مش حكم على العينة ولا قياس معتمد.',
];

export function App() {
    const [mode, setMode] = useState<'library' | 'custom' | 'eem'>('library');
    // The screen is part of the URL, so Back and Forward move between screens, a reload
    // lands on the same one, and a shared link opens where it was copied from.
    const screenFromUrl = (): 'spectrum' | 'lifetime' | 'calibration' => {
        if (typeof window === 'undefined') return 'spectrum';
        const value = new URLSearchParams(window.location.search).get('screen');
        return value === 'lifetime' || value === 'calibration' ? value : 'spectrum';
    };
    const [screen, setScreenState] = useState<'spectrum' | 'lifetime' | 'calibration'>(screenFromUrl);
    const setScreen = (next: 'spectrum' | 'lifetime' | 'calibration', replace = false) => {
        if (typeof window !== 'undefined') {
            const url = new URL(window.location.href);
            if (next === 'spectrum') url.searchParams.delete('screen');
            else url.searchParams.set('screen', next);
            if (url.href !== window.location.href) {
                const state = { screen: next };
                if (replace) window.history.replaceState(state, '', url.href);
                else window.history.pushState(state, '', url.href);
            }
        }
        setScreenState(next);
        // A report or a help sheet belongs to the screen it was opened from; leaving that
        // screen (by button or by Back) closes it instead of leaving it over another screen.
        setReportOpen(false);
        setHelpOpen(false);
    };
    const [compoundKey, setCompoundKey] = useState<string>(defaultCompound.key);
    const [excitation, setExcitation] = useState<string>(defaultCompound.emission?.excitation ? String(defaultCompound.emission.excitation) : '');
    const [custom, setCustom] = useState<{ spectrum: Spectrum; name: string } | null>(null);
    const [eem, setEem] = useState<{ matrix: MatrixImport; name: string } | null>(null);
    const [decay, setDecay] = useState<{ data: DecayImport; name: string } | null>(null);
    const [showRaw, setShowRaw] = useState(false);
    const [settings, setSettings] = useState<ProcessingSettings>(() => defaultSettings(spectrumOf(defaultCompound.emission ?? EMPTY_SPECTRUM)));
    const [paste, setPaste] = useState('');
    const [error, setError] = useState('');
    const [busy, setBusy] = useState('');
    const [decisions, setDecisions] = useState<Record<string, Decision>>({});
    const [editing, setEditing] = useState<string | null>(null);
    const [draftNote, setDraftNote] = useState('');
    const [query, setQuery] = useState('');
    const [category, setCategory] = useState('All');
    const [visible, setVisible] = useState(12);
    const [helpOpen, setHelpOpen] = useState(false);
    const [showCustom, setShowCustom] = useState(false);
    const [pickerOpen, setPickerOpen] = useState(false);
    const [openFindings, setOpenFindings] = useState<Record<string, boolean>>({});
    const [openChecks, setOpenChecks] = useState<Record<string, boolean>>({});
    const [history, setHistory] = useState<SavedCompound[]>(() => loadHistory((id) => (id ? library.find((entry) => entry.id === id) ?? null : null), compoundKeyForAbsorptionId));
    const [saveOpen, setSaveOpen] = useState(false);
    const [saveName, setSaveName] = useState('');
    const [saveNote, setSaveNote] = useState('');
    const [renaming, setRenaming] = useState<string | null>(null);
    const [renameValue, setRenameValue] = useState('');
    const [historyMsg, setHistoryMsg] = useState('');
    const [savedView, setSavedView] = useState<{ name: string; savedAt: string } | null>(null);
    const [view, setView] = useState<'all' | 'absorption' | 'emission'>('all');
    const [absDecisions, setAbsDecisions] = useState<Record<string, Decision>>({});
    const [absOpenedNote, setAbsOpenedNote] = useState<string | null>(null);
    const [reportOpen, setReportOpen] = useState(false);
    const compound = useMemo(() => compounds.find((entry) => entry.key === compoundKey) ?? defaultCompound, [compoundKey]);
    const absRecord = compound.absorption;
    // The Stokes shift on the absorption card must use the emission part this compound
    // actually shows, not another record of the same name from a different dataset.
    const absTwin = useMemo(() => {
        if (!absRecord) return null;
        return compound.emission ?? findEmissionTwin(absRecord, library);
    }, [absRecord, compound]);
    const absAnalysisBase = useMemo(() => (absRecord ? analyzeAbsorption(absRecord, absTwin) : null), [absRecord, absTwin]);
    const qyStandards = useMemo(() => library.filter((entry) => {
        if (!entry.qy) return false;
        const parsed = Number(String(entry.qy).replace(/[^0-9.eE+-]/g, ''));
        return Number.isFinite(parsed) && parsed > 0;
    }), []);
    const reportRef = useRef<HTMLDivElement | null>(null);

    const selected = mode === 'eem' ? null : compound.emission;
    const chipRow = useRef<HTMLDivElement | null>(null);

    useEffect(() => {
        if (!reportOpen) return undefined;
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setReportOpen(false); };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [reportOpen]);

    useEffect(() => {
        const onPop = () => {
            setScreenState(screenFromUrl());
            setReportOpen(false);
            setHelpOpen(false);
        };
        window.addEventListener('popstate', onPop);
        return () => window.removeEventListener('popstate', onPop);
    }, []);

    useEffect(() => {
        if (!helpOpen) return undefined;
        const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setHelpOpen(false); };
        window.addEventListener('keydown', onKey);
        document.body.style.overflow = 'hidden';
        return () => { window.removeEventListener('keydown', onKey); document.body.style.overflow = ''; };
    }, [helpOpen]);

    // The list, the readouts, the report and the saved records must print the same
    // peak for the same compound, so the list runs the same analysis the readout runs
    // rather than taking the largest point on the raw grid.
    const peaksByKey = useMemo(() => {
        const map = new Map<string, { absorption: number | null; emission: number | null }>();
        for (const entry of compounds) {
            let absorption: number | null = null;
            if (entry.absorption) {
                const twin = entry.emission ?? findEmissionTwin(entry.absorption, library);
                absorption = analyzeAbsorption(entry.absorption, twin).metrics.peakWavelength;
            }
            let emission: number | null = null;
            if (entry.emission) {
                // Same pipeline the readout uses at its default settings: process, then
                // measure the peak without smoothing a second time.
                const trace = spectrumOf(entry.emission);
                const prepared = processSpectrum(trace, defaultSettings(trace)).spectrum;
                const measured = analyze(prepared, entry.emission.excitation ?? null, entry.emission.bandpass ?? null, { smooth: false });
                if (!('error' in measured)) emission = measured.metrics.lambdaMax;
            }
            map.set(entry.key, { absorption, emission });
        }
        return map;
    }, []);

    const filtered = useMemo(() => {
        const needle = query.trim().toLowerCase();
        return compounds.filter((entry) => {
            if (view === 'absorption' && !entry.absorption) return false;
            if (view === 'emission' && !entry.emission) return false;
            if (category !== 'All' && entry.category !== category) return false;
            if (!needle) return true;
            return `${entry.name} ${entry.category} ${entry.absorption?.solvent ?? ''} ${entry.emission?.solvent ?? ''}`.toLowerCase().includes(needle);
        });
    }, [query, category, view]);

    const rawSpectrum: Spectrum | null = mode === 'custom'
        ? custom?.spectrum ?? null
        : mode === 'library' && selected
            ? spectrumOf(selected)
            : null;
    const processed = useMemo(() => (rawSpectrum ? processSpectrum(rawSpectrum, settings) : null), [rawSpectrum, settings]);
    const spectrum: Spectrum | null = processed ? processed.spectrum : null;
    const result = useMemo(
        () => (spectrum ? analyze(spectrum, Number(excitation) || null, mode === 'library' ? selected?.bandpass ?? null : null, { smooth: false }) : null),
        [spectrum, excitation, mode, selected],
    );
    const analysis: Analysis | null = result && !('error' in result) ? result : null;
    const analysisError = result && 'error' in result ? result.error : '';
    const metrics = analysis?.metrics;

    // When the emission trace on the page is this compound's own twin, the absorption
    // card must print the same emission peak the emission readout prints. Otherwise the
    // two smoothings differ and the page shows two Stokes shifts a tenth of a nanometre apart.
    const absAnalysis = useMemo(() => {
        if (!absAnalysisBase) return null;
        const sameTwin = mode === 'library' && absTwin && selected && absTwin.id === selected.id && metrics?.lambdaMax != null;
        if (!sameTwin) return absAnalysisBase;
        const peak = Number((metrics as { lambdaMax: number }).lambdaMax.toFixed(1));
        const stokes = stokesOf(absAnalysisBase.metrics.peakWavelength, peak);
        return {
            ...absAnalysisBase,
            metrics: {
                ...absAnalysisBase.metrics,
                emissionPeak: peak,
                stokesNm: stokes ? stokes.nm : null,
                stokesCm: stokes ? stokes.cm : null,
            },
        };
    }, [absAnalysisBase, absTwin, mode, selected, metrics]);

    // The compound header prints both peaks, so the Stokes shift it shows is the
    // difference between those same two measured numbers. The source files' stated
    // maxima stay in the readouts where they belong.
    const headerStokes = (() => {
        const absorptionPeak = absAnalysis?.metrics.peakWavelength ?? null;
        const emissionPeak = metrics?.lambdaMax ?? null;
        if (absorptionPeak === null || emissionPeak === null) return null;
        return stokesOf(absorptionPeak, emissionPeak);
    })();
    const findings = analysis?.findings ?? [];
    const unit = mode === 'custom' ? 'counts' : selected?.unit ?? 'counts';
    const title = mode === 'custom' ? custom?.name ?? 'Your own file' : selected?.compound ?? compound.name;

    // Same rule for the similar-spectra list: the peak it prints is the measured one,
    // so a candidate never shows a different number from its own readout.
    const matches = useMemo(() => {
        const raw = spectrum ? rankLibrary(spectrum, mode === 'library' ? selected?.id ?? null : null, 5) : [];
        const mine = metrics?.lambdaMax ?? null;
        return raw.map((match) => {
            const target = compounds.find((entry) => entry.emission?.id === match.id);
            const peak = target ? peaksByKey.get(target.key)?.emission ?? match.peak : match.peak;
            return { ...match, peak, peakDiff: mine !== null && peak !== null ? peak - mine : null };
        });
    }, [spectrum, mode, selected, peaksByKey, metrics]);

    const storeHistory = (items: SavedCompound[]) => {
        setHistory(items);
        if (!persistHistory(items)) setHistoryMsg('This device refused to store the measurement (private mode or full storage).');
    };

    const openSave = () => {
        setSaveName(mode === 'custom' ? title : compound.name);
        setSaveNote('');
        setHistoryMsg('');
        setSaveOpen(true);
    };

    const commitSave = () => {
        if (!compound) return;
        const emissionPart = spectrum && metrics && (mode === 'custom' || selected)
            ? { spectrum, metrics, entry: mode === 'library' ? selected : null }
            : null;
        const absorptionPart = mode === 'library' ? absRecord : null;
        if (!emissionPart && !absorptionPart) return;
        const item: SavedCompound = {
            kind: 'compound',
            id: newId(),
            savedAt: new Date().toISOString(),
            name: saveName.trim() || (mode === 'custom' ? title : compound.name),
            note: saveNote.trim(),
            compoundKey: mode === 'library' ? compound.key : null,
            emission: emissionPart,
            absorption: absorptionPart,
            decisions: decisions as Record<string, { status: 'accepted' | 'edited' | 'rejected'; note?: string }>,
            absDecisions,
        };
        storeHistory([item, ...history]);
        setSaveOpen(false);
        setHistoryMsg(`Saved "${item.name}" on this device.`);
    };

    const decideAbs = (id: string, status: Decision['status'], note?: string) => {
        setAbsDecisions((current) => ({ ...current, [id]: { status, note } }));
    };

    const undoAbs = (id: string) => {
        setAbsDecisions((current) => {
            const next = { ...current };
            delete next[id];
            return next;
        });
    };

    const openSaved = (item: SavedCompound) => {
        const target = item.compoundKey ? compounds.find((entry) => entry.key === item.compoundKey) ?? null : null;
        if (target) {
            setCompoundKey(target.key);
            setMode('library');
        } else if (item.emission) {
            setCustom({ spectrum: item.emission.spectrum, name: item.name });
            setMode('custom');
        }
        setDecisions(item.decisions ?? {});
        setAbsDecisions(item.absDecisions ?? {});
        setAbsOpenedNote(item.note || '');
        setEditing(null);
        setOpenFindings({});
        setOpenChecks({});
        setPickerOpen(false);
        setSavedView({ name: item.name, savedAt: item.savedAt });
        setHistoryMsg(`Opened "${item.name}".`);
        if (typeof window !== 'undefined') window.scrollTo({ top: 0, behavior: 'smooth' });
    };

    const removeSaved = (id: string) => {
        storeHistory(history.filter((item) => item.id !== id));
        setHistoryMsg('Deleted from this device.');
    };

    const reportName = mode === 'custom' ? title : compound.name;

    const downloadReport = () => {
        const node = reportRef.current;
        if (!node) return;
        const html = buildReportDocument(`Spectrum report - ${reportName}`, node.outerHTML);
        const blob = new Blob([html], { type: 'text/html' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.href = url;
        link.download = `spectrum-report-${reportName.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'report'}.html`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        window.setTimeout(() => URL.revokeObjectURL(url), 4000);
    };

    const commitRename = (id: string) => {
        const next = renameValue.trim();
        if (!next) { setRenaming(null); return; }
        storeHistory(history.map((item) => (item.id === id ? { ...item, name: next } : item)));
        setRenaming(null);
    };

    const chooseCompound = (entry: Compound) => {
        setMode('library');
        setCompoundKey(entry.key);
        if (entry.emission) setSettings(defaultSettings(spectrumOf(entry.emission)));
        setExcitation(entry.emission?.excitation ? String(entry.emission.excitation) : '');
        setDecisions({});
        setAbsDecisions({});
        setAbsOpenedNote(null);
        setSavedView(null);
        setEditing(null);
        setOpenFindings({});
        setOpenChecks({});
        setError('');
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches) setPickerOpen(false);
    };

    const applySpectrum = (spectrum: Spectrum, name: string) => {
        setCustom({ spectrum, name });
        setMode('custom');
        setExcitation('');
        setDecisions({});
        setEditing(null);
        setError('');
        setSettings(defaultSettings(spectrum));
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches) setPickerOpen(false);
    };

    const applyMatrix = (matrix: MatrixImport, name: string) => {
        setEem({ matrix, name });
        setMode('eem');
        setDecisions({});
        setEditing(null);
        setError('');
        if (typeof window !== 'undefined' && window.matchMedia('(max-width: 899px)').matches) setPickerOpen(false);
    };

    const applyDecay = (data: DecayImport, name: string) => {
        setDecay({ data, name });
        setError('');
        setScreen('lifetime');
        setPickerOpen(false);
    };

    const decide = (id: string, status: Decision['status'], note?: string) => {
        setDecisions((current) => ({ ...current, [id]: { status, note } }));
        setEditing(null);
    };

    const undo = (id: string) => {
        setDecisions((current) => {
            const next = { ...current };
            delete next[id];
            return next;
        });
    };

    const decided = Object.values(decisions);
    const counts = {
        accepted: decided.filter((value) => value.status === 'accepted').length,
        edited: decided.filter((value) => value.status === 'edited').length,
        rejected: decided.filter((value) => value.status === 'rejected').length,
    };

    const rows = metrics
        ? [
            {
                label: 'Intensity at peak',
                value: unit === 'relative' ? `${metrics.intensityAtMax.toFixed(3)}` : compact(metrics.intensityAtMax),
                unit: unit === 'relative' ? 'relative' : 'counts',
            },
            {
                label: 'FWHM',
                value: metrics.fwhm !== null ? `${one(metrics.fwhm)} ± ${one(metrics.fwhmUncertainty ?? 0)}` : 'cut off',
                unit: metrics.fwhm !== null ? 'nm' : 'by the scan range',
            },
            {
                label: 'Integrated area',
                value: metrics.areaReliable
                    ? (unit === 'relative'
                        ? `${metrics.area.toFixed(2)}${metrics.areaUncertainty ? ` ± ${metrics.areaUncertainty.toFixed(2)}` : ''}`
                        : (metrics.areaUncertainty ? compactPair(metrics.area, metrics.areaUncertainty) : compact(metrics.area)))
                    : '—',
                unit: metrics.areaReliable
                    ? `${unit === 'relative' ? 'relative·nm' : 'counts·nm'}${metrics.areaWindowStart !== null ? `, ${metrics.areaWindowStart.toFixed(0)}–${metrics.areaWindowEnd!.toFixed(0)} nm` : ''}`
                    : 'not usable on this scan',
            },
            {
                label: 'Centroid',
                value: metrics.centroidReliable ? `${one(metrics.centroid)} ± ${one(metrics.centroidUncertainty ?? 0)}` : '—',
                unit: metrics.centroidReliable ? 'nm' : 'not usable on this scan',
            },
            {
                label: 'Peak minus typed excitation',
                value: metrics.stokesShiftNm !== null ? one(metrics.stokesShiftNm) : '—',
                unit: metrics.stokesShiftNm !== null && metrics.stokesShiftCm !== null
                    ? `nm · ${Math.round(metrics.stokesShiftCm).toLocaleString('en-US')} cm⁻¹`
                    : 'enter an excitation wavelength',
            },
        ]
        : [];

    const flagged = analysis ? analysis.checks.filter((check) => !check.clear).length : 0;

    const opinion = (() => {
        if (!analysis) return '';
        if (!findings.length) {
            return 'All five checks came back clear: the peak sits inside the scan range, nothing looks clipped, the baseline is flat, there is one band, and the signal stands far above the noise. On these numbers the scan is usable for reading λmax and width.';
        }
        const lead = findings[0];
        const start = `${flagged} of the five checks flagged something. Read first: ${lead.title.toLowerCase()}. ${lead.detail.replace(/\s+/g, ' ')}`;
        const tally = counts.accepted + counts.edited + counts.rejected;
        const response = tally === 0
            ? ' Nothing is accepted or rejected yet; each finding is still open for you to judge.'
            : ` You have accepted ${counts.accepted}, edited ${counts.edited} and rejected ${counts.rejected}.`;
        return start + response;
    })();

    const conditionParts = [
        selected?.instrument ? `on a ${selected.instrument}` : null,
        selected?.bandpass ? `${selected.bandpass} nm bandpass` : null,
        selected?.interval ? `${selected.interval} nm step` : null,
        selected?.integration ? `${selected.integration} s integration` : null,
        selected?.date ?? null,
    ].filter(Boolean) as string[];

    return (
        <div className="app">
            <header className="topbar">
                <div className="topbar-inner">
                    <div className="brand">
                        <span className="brand-mark" aria-hidden="true">λ</span>
                        <span className="brand-name">Spectrum check</span>
                    </div>
                    {screen === 'spectrum' ? <div className="topbar-title" title={title}>{title}</div> : <div className="topbar-title" />}
                    <div className="screen-switch" role="group" aria-label="Screen">
                        <button
                            type="button"
                            className={`screen-btn${screen === 'spectrum' ? ' is-on' : ''}`}
                            aria-pressed={screen === 'spectrum'}
                            onClick={() => setScreen('spectrum')}
                        >
                            Spectra
                        </button>
                        <button
                            type="button"
                            className={`screen-btn${screen === 'lifetime' ? ' is-on' : ''}`}
                            aria-pressed={screen === 'lifetime'}
                            onClick={() => setScreen('lifetime')}
                        >
                            Lifetimes
                        </button>
                        <button
                            type="button"
                            className={`screen-btn${screen === 'calibration' ? ' is-on' : ''}`}
                            aria-pressed={screen === 'calibration'}
                            onClick={() => setScreen('calibration')}
                        >
                            Calibration
                        </button>
                    </div>
                    <button type="button" className="icon-btn" onClick={() => setHelpOpen(true)} aria-label="How to use this app">?</button>
                </div>
            </header>

            {libraryEmpty ? (
                <div className="shell" style={{ paddingBottom: 0 }}>
                    <section className="card" aria-label="No library loaded">
                        <div className="card-head">
                            <span className="eyebrow">Library</span>
                        </div>
                        <p className="fine">
                            This build ships no spectral library. The code is here; the spectra are not, because they
                            belong to the databases that measured them. Load your own copy with{' '}
                            <code>npm run library -- --from your-library.json</code> (schema in{' '}
                            <code>docs/DATA.md</code>), or open the import panel below and work on a file from your own
                            instrument.
                        </p>
                    </section>
                </div>
            ) : null}

            {screen === 'lifetime' ? (
                <main className="shell shell-life">
                    <LifetimeScreen
                        initial={decay?.data ?? null}
                        initialName={decay?.name ?? ''}
                        onBack={() => setScreen('spectrum')}
                    />
                </main>
            ) : null}

            {screen === 'calibration' ? (
                <main className="shell shell-life">
                    <CalibrationScreen onBack={() => setScreen('spectrum')} />
                </main>
            ) : null}

            <main className="shell" hidden={screen !== 'spectrum'}>
                <div className="col-pick">
                    <section className={`card picker${pickerOpen ? '' : ' is-collapsed'}`} aria-label="Choose a spectrum">
                        <div className="card-head">
                            <span className="eyebrow">Spectrum</span>
                            <span className="head-right">
                                <span className="counter">
                                    {filtered.length === compounds.length ? `${compounds.length} compounds` : `${filtered.length} of ${compounds.length}`}
                                </span>
                                {!pickerOpen ? (
                                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setPickerOpen(true)}>Change</button>
                                ) : null}
                            </span>
                        </div>

                        <div className="picker-expanded">
                        <div className="dataset-toggle" role="group" aria-label="Show">
                            <button type="button" className={`seg${view === 'all' ? ' is-active' : ''}`} aria-pressed={view === 'all'} onClick={() => { setView('all'); setVisible(12); }}>
                                {`All · ${compounds.length}`}
                            </button>
                            <button type="button" className={`seg${view === 'absorption' ? ' is-active' : ''}`} aria-pressed={view === 'absorption'} onClick={() => { setView('absorption'); setVisible(12); }}>
                                {`Absorption · ${compounds.filter((entry) => entry.absorption).length}`}
                            </button>
                            <button type="button" className={`seg${view === 'emission' ? ' is-active' : ''}`} aria-pressed={view === 'emission'} onClick={() => { setView('emission'); setVisible(12); }}>
                                {`Emission · ${compounds.filter((entry) => entry.emission).length}`}
                            </button>
                        </div>

                        <div className="search">
                            <svg viewBox="0 0 20 20" aria-hidden="true" className="search-icon">
                                <circle cx="8.5" cy="8.5" r="5.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
                                <line x1="12.8" y1="12.8" x2="17" y2="17" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
                            </svg>
                            <input
                                type="search"
                                value={query}
                                onChange={(event) => { setQuery(event.target.value); setVisible(12); }}
                                placeholder="Search compounds or solvents"
                                aria-label="Search the library"
                            />
                        </div>

                        <div className="cat-select">
                            <select
                                value={category}
                                onChange={(event) => { setCategory(event.target.value); setVisible(12); }}
                                aria-label="Category"
                            >
                                {['All', ...compoundCategories].map((label) => (
                                    <option key={label} value={label}>{label === 'All' ? 'All categories' : label}</option>
                                ))}
                            </select>
                            <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                        </div>

                        <div className="chips" ref={chipRow} role="group" aria-label="Category">
                            {['All', ...compoundCategories].map((label) => (
                                <button
                                    key={label}
                                    type="button"
                                    className={`chip${category === label ? ' is-active' : ''}`}
                                    onClick={() => { setCategory(label); setVisible(12); }}
                                    aria-pressed={category === label}
                                >
                                    {label}
                                </button>
                            ))}
                        </div>

                        <div className="list" role="listbox" aria-label="Compounds">
                            {filtered.slice(0, visible).map((entry) => {
                                const peaks = peaksByKey.get(entry.key);
                                const a = peaks?.absorption ?? null;
                                const e = peaks?.emission ?? null;
                                const meta = entry.absorption && entry.emission
                                    ? `A ${a === null ? '—' : one(a)} · E ${e === null ? '—' : one(e)} nm`
                                    : entry.absorption
                                        ? `absorption only · ${a === null ? '—' : one(a)} nm`
                                        : `emission only · ${e === null ? '—' : one(e)} nm`;
                                return (
                                    <button
                                        key={entry.key}
                                        type="button"
                                        role="option"
                                        aria-selected={entry.key === compoundKey && mode === 'library'}
                                        className={`row${entry.key === compoundKey && mode === 'library' ? ' is-active' : ''}`}
                                        onClick={() => chooseCompound(entry)}
                                    >
                                        <span className="row-name">{entry.name}</span>
                                        <span className="row-meta">
                                            {`${entry.absorption?.solvent ?? entry.emission?.solvent ?? 'solvent not stated'} · ${meta}`}
                                        </span>
                                    </button>
                                );
                            })}
                        </div>

                        {filtered.length === 0 ? (
                            <div className="empty">
                                {compounds.length === 0 ? (
                                    <>
                                        <p className="empty-title">No library loaded</p>
                                        <p className="empty-body">This build has no spectra to browse. Load a file of your own, or add a library as described in docs/DATA.md.</p>
                                    </>
                                ) : (
                                    <>
                                        <p className="empty-title">Nothing matches “{query.trim()}”</p>
                                        <p className="empty-body">Try part of a name, a solvent such as ethanol, or clear the category.</p>
                                        <button type="button" className="btn btn-quiet" onClick={() => { setQuery(''); setCategory('All'); setView('all'); }}>Clear the search</button>
                                    </>
                                )}
                            </div>
                        ) : null}

                        {filtered.length > visible ? (
                            <button type="button" className="btn btn-quiet btn-wide" onClick={() => setVisible((count) => count + 24)}>
                                {`Show ${Math.min(24, filtered.length - visible)} more`}
                            </button>
                        ) : null}

                        <div className="divider" />

                        <button type="button" className="btn btn-quiet btn-wide" onClick={() => setShowCustom((open) => !open)} aria-expanded={showCustom}>
                            {showCustom ? 'Hide my own file' : 'Use my own file'}
                        </button>

                        {showCustom ? (
                            <div className="custom">
                                {mode !== 'library' ? (
                                    <button type="button" className="btn btn-quiet btn-wide" onClick={() => { setMode('library'); setExcitation(compound.emission?.excitation ? String(compound.emission.excitation) : ''); setDecisions({}); setError(''); }}>
                                        Back to the library
                                    </button>
                                ) : null}
                                <ImportPanel
                                    onSpectrum={applySpectrum}
                                    onMatrix={applyMatrix}
                                    onDecay={applyDecay}
                                    decayReady
                                />
                                {error ? <p className="alert" role="status">{error}</p> : null}
                            </div>
                        ) : null}

                        <button type="button" className="btn btn-quiet btn-wide picker-done" onClick={() => setPickerOpen(false)}>Done</button>
                        </div>
                    </section>
                </div>

                <div className="col-read">
                    {mode === 'eem' && eem ? (
                        <EemView
                            matrix={eem.matrix}
                            name={eem.name}
                            onSaveSlice={(slice) => applySpectrum(slice.spectrum, `${eem.name}, ${slice.excitation} nm excitation`)}
                        />
                    ) : null}

                    {mode === 'library' ? (
                        <CompoundHeader
                            compound={compound}
                            absorptionPeak={absAnalysis?.metrics.peakWavelength ?? null}
                            emissionPeak={metrics?.lambdaMax ?? null}
                            stokes={headerStokes}
                            savedNote={absOpenedNote}
                            savedView={savedView}
                            actions={saveOpen ? (
                                <div className="save-form">
                                    <label className="field">
                                        <span className="field-label">Name</span>
                                        <span className="field-input">
                                            <input
                                                type="text"
                                                value={saveName}
                                                onChange={(event) => setSaveName(event.target.value)}
                                                aria-label="Name for this saved measurement"
                                            />
                                        </span>
                                    </label>
                                    <label className="field">
                                        <span className="field-label">Your note</span>
                                        <textarea
                                            className="textarea"
                                            rows={2}
                                            value={saveNote}
                                            onChange={(event) => setSaveNote(event.target.value)}
                                            placeholder="Sample, cuvette, anything you want to remember"
                                            aria-label="Note for this saved measurement"
                                        />
                                    </label>
                                    <div className="actions">
                                        <button type="button" className="btn btn-primary" onClick={commitSave}>Save on this device</button>
                                        <button type="button" className="btn btn-quiet" onClick={() => setSaveOpen(false)}>Cancel</button>
                                    </div>
                                </div>
                            ) : (
                                <div className="readout-actions">
                                    <button type="button" className="btn btn-secondary" onClick={openSave}>Save this measurement</button>
                                    <button type="button" className="btn btn-secondary" onClick={() => setReportOpen(true)}>Report</button>
                                </div>
                            )}
                        />
                    ) : null}

                    {mode === 'library' ? (
                        <CompoundAbout
                            compound={compound}
                            absorptionStated={compound.absorption?.lambdaMax ?? null}
                            absorptionEpsilon={absAnalysis?.metrics.peakEpsilon ?? null}
                            emissionStated={compound.emission?.peak && compound.emission.peak > 0 ? compound.emission.peak : null}
                        />
                    ) : null}

                    {mode !== 'eem' && rawSpectrum ? (
                        <ProcessingCard
                            settings={settings}
                            onChange={setSettings}
                            processed={processed}
                            onReset={() => setSettings(defaultSettings(rawSpectrum))}
                        />
                    ) : null}

                    {mode === 'library' && absRecord && absAnalysis ? (
                        <>
                            <AbsorptionReadout record={absRecord} twin={absTwin} analysis={absAnalysis} />
                            <AbsorptionCurve record={absRecord} twin={absTwin} analysis={absAnalysis} />
                            <AbsorptionChecks analysis={absAnalysis} decisions={absDecisions} onDecide={decideAbs} onUndo={undoAbs} />
                        </>
                    ) : null}
                    {(mode === 'custom' || selected) ? (
                    <>
                    <section className="card readout" aria-label="Measurements">
                        <div className="card-head">
                            <span className="eyebrow">Emission</span>
                            {mode === 'library' ? <a className="source-link" href={selected!.page} target="_blank" rel="noreferrer">Source</a> : null}
                        </div>

                        <p className="conditions">
                            {mode === 'custom'
                                ? 'Loaded from your device. Nothing is uploaded.'
                                : [
                                    selected!.categoryLabel,
                                    selected!.solvent ? `${selected!.solvent}` : 'solvent not stated',
                                    selected!.excitation ? `excited at ${selected!.excitation} nm` : 'excitation not stated',
                                ].join(' · ')}
                            {mode === 'library' && conditionParts.length ? (
                                <span className="conditions-2">{conditionParts.join(' · ')}</span>
                            ) : null}
                        </p>

                        {processed ? <p className="proc-line">{processed.description}</p> : null}

                        {busy ? <p className="busy">{busy}</p> : null}

                        {analysisError ? (
                            <div className="alert alert-block" role="alert">
                                <strong>This scan could not be read.</strong>
                                <span>{analysisError}</span>
                            </div>
                        ) : null}

                        {analysis && metrics ? (
                            <>
                                <div className="hero">
                                    <span className="hero-num">{one(metrics.lambdaMax)}</span>
                                    <span className="hero-unit">nm</span>
                                </div>
                                <p className="hero-label">{`Peak wavelength (λmax), ± ${one(metrics.lambdaMaxUncertainty)} nm`}</p>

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

                                <label className="field">
                                    <span className="field-label">Excitation wavelength</span>
                                    <span className="field-input">
                                        <input
                                            type="number"
                                            inputMode="numeric"
                                            value={excitation}
                                            onChange={(event) => setExcitation(event.target.value)}
                                            placeholder="nm"
                                            aria-label="Excitation wavelength in nanometres"
                                        />
                                        <span className="field-suffix">nm</span>
                                    </span>
                                </label>

                                {selected!.missing && selected!.missing.length && mode === 'library' ? (
                                    <p className="fine">Not stated by the source: {selected!.missing.join(', ')}.</p>
                                ) : null}
                                {selected!.resampled && mode === 'library' ? (
                                    <p className="fine">The source file is unevenly spaced; this copy was resampled to an even grid.</p>
                                ) : null}

                                {mode === 'custom' ? (saveOpen ? (
                                    <div className="save-form">
                                        <label className="field">
                                            <span className="field-label">Name</span>
                                            <span className="field-input">
                                                <input
                                                    type="text"
                                                    value={saveName}
                                                    onChange={(event) => setSaveName(event.target.value)}
                                                    aria-label="Name for this saved measurement"
                                                />
                                            </span>
                                        </label>
                                        <label className="field">
                                            <span className="field-label">Your note</span>
                                            <textarea
                                                className="textarea"
                                                rows={2}
                                                value={saveNote}
                                                onChange={(event) => setSaveNote(event.target.value)}
                                                placeholder="Sample, cuvette, anything you want to remember"
                                                aria-label="Note for this saved measurement"
                                            />
                                        </label>
                                        <div className="actions">
                                            <button type="button" className="btn btn-primary" onClick={commitSave}>Save on this device</button>
                                            <button type="button" className="btn btn-quiet" onClick={() => setSaveOpen(false)}>Cancel</button>
                                        </div>
                                    </div>
                                ) : (
                                    <div className="readout-actions">
                                        <button type="button" className="btn btn-secondary" onClick={openSave}>Save this measurement</button>
                                        <button type="button" className="btn btn-secondary" onClick={() => setReportOpen(true)}>Report</button>
                                    </div>
                                )) : null}
                            </>
                        ) : null}
                    </section>

                    {analysis && metrics ? (
                        <section className="card chart-card" aria-label="Spectrum curve">
                            <div className="card-head">
                                <span className="eyebrow">Curve</span>
                                <span className="counter">{`${metrics.rangeStart}–${metrics.rangeEnd} nm`}</span>
                            </div>
                            {rawSpectrum && processed ? (
                                <div className="chart-switch" role="group" aria-label="Which trace the chart draws">
                                    <button type="button" className={`btn btn-sm${showRaw ? ' btn-quiet' : ' btn-primary'}`} onClick={() => setShowRaw(false)}>Processed</button>
                                    <button type="button" className={`btn btn-sm${showRaw ? ' btn-primary' : ' btn-quiet'}`} onClick={() => setShowRaw(true)}>With raw trace</button>
                                </div>
                            ) : null}
                            <SpectrumChart
                                result={analysis}
                                showRaw={showRaw}
                                rawCurve={rawSpectrum ? rawSpectrum.values.map((value, index) => ({ wavelength: rawSpectrum.start + index * rawSpectrum.step, intensity: value })) : null}
                            />
                            <p className="fine">
                                {`${metrics.pointCount} points, ${metrics.step} nm apart. Dashed line: fitted baseline.`}
                                {metrics.areaReliable ? '' : ' This scan never settles to a baseline on both sides, so area and centroid are left blank.'}
                            </p>
                        </section>
                    ) : null}

                    {analysis && matches.length ? (
                        <section className="card match-card" aria-label="Similar spectra">
                            <div className="card-head">
                                <span className="eyebrow">Similar in the library</span>
                                <span className="pill">{matches[0] ? `${Math.round(matches[0].score * 100)}% best` : ''}</span>
                            </div>
                            <p className="fine">Cosine similarity of the two traces, each divided by its own maximum and resampled to a shared 1 nm grid over the wavelengths both cover. 1.00 means the same shape. Shape similarity is not identification: two compounds can share a band and differ in brightness, lifetime or chemistry.</p>
                            <ul className="match-list">
                                {matches.map((match) => (
                                    <li key={match.id}>
                                        <button type="button" className="match-row" onClick={() => { const target = compounds.find((entry) => entry.emission?.id === match.id); if (target) chooseCompound(target); }}>
                                            <span className="match-name">{match.compound}</span>
                                            <span className="match-meta">
                                                {match.solvent ? `${match.solvent} · ` : ''}
                                                peak {one(match.peak)} nm
                                                {match.peakDiff !== null ? ` · ${match.peakDiff >= 0 ? '+' : ''}${one(match.peakDiff)} nm vs yours` : ''}
                                            </span>
                                            <span className="match-score">{Math.round(match.score * 100)}%</span>
                                        </button>
                                    </li>
                                ))}
                            </ul>
                        </section>
                    ) : null}

                    {analysis ? (
                        <section className="block" aria-label="Findings">
                            <div className="block-head">
                                <h2 className="h2">Findings</h2>
                                <span className={`pill${flagged ? ' is-warn' : ' is-clear'}`}>{flagged ? `${flagged} to look at` : 'all clear'}</span>
                            </div>
                            <p className="lede">Five fixed rules run on the numbers above. A flag is a prompt to look, not a verdict on the sample.</p>

                            {findings.length ? (
                                <div className="findings">
                                    {findings.map((finding) => {
                                        const decision = decisions[finding.id];
                                        const status = decision?.status;
                                        const open = openFindings[finding.id] ?? (finding.severity === 'warning' && !status);
                                        return (
                                            <article key={finding.id} className={`finding${status ? ` is-${status}` : ''}${open ? ' is-open' : ''}`}>
                                                <button
                                                    type="button"
                                                    className="finding-head"
                                                    aria-expanded={open}
                                                    onClick={() => setOpenFindings((prev) => ({ ...prev, [finding.id]: !open }))}
                                                >
                                                    <span className={`tag is-${finding.severity}`}>{finding.severity === 'warning' ? 'Check' : 'Note'}</span>
                                                    <span className="finding-title">{finding.title}</span>
                                                    {status ? (
                                                        <span className={`status-chip is-${status}`}>
                                                            {status === 'accepted' ? 'Accepted' : status === 'edited' ? 'Edited' : 'Rejected'}
                                                        </span>
                                                    ) : null}
                                                    <span className="finding-chev" aria-hidden="true">
                                                        <svg viewBox="0 0 16 16" width="14" height="14" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                                                    </span>
                                                </button>
                                                {open ? (
                                                <>
                                                <p className="finding-detail">{finding.detail}</p>
                                                <p className="finding-next"><span>Suggested step</span>{finding.reading}</p>
                                                {status === 'edited' && decision?.note ? (
                                                    <p className="finding-note"><span>Your note</span>{decision.note}</p>
                                                ) : null}
                                                {editing === finding.id ? (
                                                    <div className="finding-edit">
                                                        <textarea
                                                            className="textarea"
                                                            value={draftNote}
                                                            onChange={(event) => setDraftNote(event.target.value)}
                                                            aria-label={`Your note on ${finding.title}`}
                                                            rows={3}
                                                        />
                                                        <div className="actions">
                                                            <button type="button" className="btn btn-primary" onClick={() => decide(finding.id, 'edited', draftNote.trim() || finding.detail)}>Save</button>
                                                            <button type="button" className="btn btn-quiet" onClick={() => setEditing(null)}>Cancel</button>
                                                        </div>
                                                    </div>
                                                ) : status ? (
                                                    <div className="actions">
                                                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => undo(finding.id)}>Undo decision</button>
                                                    </div>
                                                ) : (
                                                    <div className="actions">
                                                        <button type="button" className="btn btn-secondary" onClick={() => decide(finding.id, 'accepted')}>Accept</button>
                                                        <button type="button" className="btn btn-secondary" onClick={() => { setEditing(finding.id); setDraftNote(finding.detail); }}>Edit</button>
                                                        <button type="button" className="btn btn-secondary" onClick={() => decide(finding.id, 'rejected')}>Reject</button>
                                                    </div>
                                                )}
                                                </>
                                                ) : null}
                                            </article>
                                        );
                                    })}
                                </div>
                            ) : (
                                <div className="empty is-clear">
                                    <p className="empty-title">Nothing flagged on this scan</p>
                                    <p className="empty-body">All five checks passed on these numbers. That means the scan looks tidy, not that the measurement is right: a blank, a standard and a repeat scan still decide that.</p>
                                </div>
                            )}

                            <p className="checks-label">All five rules</p>
                            <div className="checks">
                                {analysis.checks.map((check) => {
                                    const openCheck = openChecks[check.id] ?? false;
                                    return (
                                        <div key={check.id} className={`check${check.clear ? '' : ' is-flagged'}${openCheck ? ' is-open' : ''}`}>
                                            <button
                                                type="button"
                                                className="check-head"
                                                aria-expanded={openCheck}
                                                onClick={() => setOpenChecks((prev) => ({ ...prev, [check.id]: !openCheck }))}
                                            >
                                                <span className="check-name">{check.title}</span>
                                                <span className={`check-mark${check.clear ? '' : ' is-flagged'}`}>{check.clear ? 'clear' : 'flagged'}</span>
                                                <span className="finding-chev" aria-hidden="true">
                                                    <svg viewBox="0 0 16 16" width="13" height="13" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round"><path d="M4 6.5 8 10.5 12 6.5" /></svg>
                                                </span>
                                            </button>
                                            {openCheck ? <p className="check-detail">{check.detail}</p> : null}
                                        </div>
                                    );
                                })}
                            </div>
                        </section>
                    ) : null}

                    <QyPanel
                        analysis={analysis}
                        sampleName={title}
                        sampleSolvent={mode === 'library' ? selected!.solvent : null}
                        standards={qyStandards}
                    />


                    {analysis ? (
                        <section className="card opinion" aria-label="Second opinion">
                            <div className="card-head">
                                <span className="eyebrow">Second opinion</span>
                                <span className="pill">Heuristic</span>
                            </div>
                            <p className="opinion-body">{opinion}</p>
                            <p className="fine">Written by the same five fixed rules from the numbers on this page. It cannot see your sample, instrument, blank or standard. Not a diagnosis, not a validated measurement, not a substitute for a supervisor reading the scan.</p>
                        </section>
                    ) : null}

                    </>
                    ) : null}

                    <section className="card saved-card" aria-label="Saved measurements">
                        <div className="card-head">
                            <span className="eyebrow">Saved measurements</span>
                            <span className="pill">{history.length}</span>
                        </div>
                        <p className="fine">Emission and absorption records share this one list, each marked with its type. Kept in this browser on this device only, nothing is uploaded, and it works offline. Clearing site data removes them.</p>
                        {historyMsg ? <p className="fine is-strong" role="status">{historyMsg}</p> : null}
                        {history.length ? (
                            <ul className="saved-list">
                                {history.map((item) => (
                                    <li key={item.id} className="saved-row">
                                        {renaming === item.id ? (
                                            <div className="saved-rename">
                                                <input
                                                    type="text"
                                                    value={renameValue}
                                                    onChange={(event) => setRenameValue(event.target.value)}
                                                    aria-label="New name"
                                                />
                                                <button type="button" className="btn btn-primary btn-sm" onClick={() => commitRename(item.id)}>Save</button>
                                                <button type="button" className="btn btn-quiet btn-sm" onClick={() => setRenaming(null)}>Cancel</button>
                                            </div>
                                        ) : (
                                            <>
                                                <div className="saved-head">
                                                    <span className="saved-name">{item.name}</span>
                                                    <span className="saved-when">{whenSaved(item.savedAt)}</span>
                                                </div>
                                                <p className="saved-meta">
                                                    {item.absorption ? <span className="type-chip is-absorption">Absorption</span> : null}
                                                    {item.emission ? <span className="type-chip is-emission">Emission</span> : null}
                                                    {[
                                                        item.emission ? `emission λmax ${one(item.emission.metrics.lambdaMax)} nm` : null,
                                                        item.absorption
                                                            ? `absorption λmax ${one(savedAbsorptionPeak(item.absorption))} nm · ε ${scientific(recordPeak(item.absorption).epsilon)}`
                                                            : null,
                                                    ].filter(Boolean).join(' · ')}
                                                    {item.note ? ` · ${item.note}` : ''}
                                                </p>
                                                <div className="saved-actions">
                                                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => openSaved(item)}>Open</button>
                                                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => { setRenaming(item.id); setRenameValue(item.name); }}>Rename</button>
                                                    <button type="button" className="btn btn-quiet btn-sm" onClick={() => removeSaved(item.id)}>Delete</button>
                                                </div>
                                            </>
                                        )}
                                    </li>
                                ))}
                            </ul>
                        ) : (
                            <p className="fine">Nothing saved yet. Use "Save this measurement" above to keep a spectrum, its conditions, the numbers and your decisions.</p>
                        )}
                    </section>

                    <details className="card sources">
                        <summary>Where the spectra come from</summary>
                        <div className="sources-body">
                            <p>
                                {compounds.length
                                    ? `${compounds.length} compounds are listed, each carrying whichever parts of a spectrum you supplied for it: ${library.length} emission spectra and ${absorptionLibrary.length} absorption spectra. Every entry names the dataset and the page it came from, and each part keeps its own provenance.`
                                    : 'No compound library is loaded in this build. The repository ships the code only: the spectra belong to the databases that measured them and are not redistributed here. Add your own data as described in docs/DATA.md, or use the import panel for a single file.'}
                            </p>
                            <p>
                                Where a value is quoted from a source rather than measured on this page, the interface names that source; where the source is silent it prints "not available" rather than a number.
                            </p>
                                                        <p className="fine">
                                The hosted build drew on the PhotochemCAD databases and on the Oregon Medical Laser
                                Center mirror of PhotochemCAD 2.1a. This repository ships neither: their terms do not
                                permit redistribution, so the data is not here and the licence on this code does not
                                cover it. If you supply your own copy, cite the database and the paper behind it:
                            </p>
                            <ul>
                                <li><a href="https://photochemcad.com" target="_blank" rel="noreferrer">PhotochemCAD</a>, the database itself</li>
                                <li><a href="https://omlc.org/spectra/PhotochemCAD/index.html" target="_blank" rel="noreferrer">PhotochemCAD 2.1a data</a> at the Oregon Medical Laser Center</li>
                                <li><a href="https://onlinelibrary.wiley.com/doi/10.1111/php.12860" target="_blank" rel="noreferrer">Taniguchi and Lindsey, 2018</a> in Photochemistry and Photobiology, describing the common-compounds database</li>
                            </ul>
                        </div>
                    </details>

                    <footer className="foot">
                        A working research tool, not a validated instrument and not a clinical one. Every number it shows comes from a spectrum you loaded, except where the interface names a published source. It computes; it does not measure.</footer>
                </div>
            </main>

            {helpOpen ? (
                <div className="sheet-backdrop" onClick={() => setHelpOpen(false)}>
                    <div className="sheet" role="dialog" aria-modal="true" aria-label="How to use it" onClick={(event) => event.stopPropagation()}>
                        <div className="sheet-grip" />
                        <div className="sheet-head">
                            <h2 className="h2">How to use it</h2>
                            <button type="button" className="icon-btn" onClick={() => setHelpOpen(false)} aria-label="Close">×</button>
                        </div>
                        <ol className="sheet-list" dir="rtl" lang="ar">
                            {arabic.map((line) => <li key={line}>{line}</li>)}
                        </ol>
                        <p className="fine">Everything runs in this page. Your own files never leave the device.</p>
                    </div>
                </div>
            ) : null}

            {reportOpen && (mode === 'custom' ? analysis && metrics : true) ? (
                <div className="report-overlay" role="dialog" aria-modal="true" aria-label="Report">
                    <style>{REPORT_CSS}</style>
                    <div className="report-bar">
                        <span className="report-bar-title">Report</span>
                        <div className="report-bar-actions">
                            <button type="button" className="btn btn-primary btn-sm" onClick={() => window.print()}>Print / PDF</button>
                            <button type="button" className="btn btn-secondary btn-sm" onClick={downloadReport}>Save .html</button>
                            <button type="button" className="btn btn-quiet btn-sm" onClick={() => setReportOpen(false)}>Close</button>
                        </div>
                    </div>
                    <div className="report-scroll">
                        <div className="rep-doc" ref={reportRef}>
                            <CompoundReportBody
                                name={reportName}
                                compound={mode === 'library' ? compound : null}
                                emission={analysis && metrics && (mode === 'custom' || selected)
                                    ? { entry: mode === 'library' ? selected : null, analysis, excitation }
                                    : null}
                                absorption={mode === 'library' && absRecord && absAnalysis ? { record: absRecord, twin: absTwin, analysis: absAnalysis } : null}
                                processing={processed ? processed.description : null}
                                decisions={decisions as Record<string, { status: 'accepted' | 'edited' | 'rejected'; note?: string }>}
                                absDecisions={absDecisions}
                            />
                        </div>
                    </div>
                </div>
            ) : null}
        </div>
    );
}
