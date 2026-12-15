import React, { useMemo, useRef, useState } from 'react';
import { describeImport, importText, spectrumFromPoints, type ImportResult, type MatrixImport, type DecayImport } from './importing';
import type { Spectrum } from './analysis';

type Props = {
    onSpectrum: (spectrum: Spectrum, name: string, meta: ImportResult) => void;
    onMatrix: (matrix: MatrixImport, name: string) => void;
    onDecay: (decay: DecayImport, name: string) => void;
    decayReady: boolean;
};

const line = (points: { x: number; y: number }[], width = 300, height = 96): string => {
    if (!points.length) return '';
    const xs = points.map((point) => point.x);
    const ys = points.map((point) => point.y);
    const x0 = Math.min(...xs);
    const x1 = Math.max(...xs);
    const y0 = Math.min(...ys, 0);
    const y1 = Math.max(...ys);
    const sx = (value: number) => ((value - x0) / (x1 - x0 || 1)) * (width - 8) + 4;
    const sy = (value: number) => height - 6 - ((value - y0) / (y1 - y0 || 1)) * (height - 12);
    const stride = Math.max(1, Math.ceil(points.length / 600));
    return points
        .filter((_, index) => index % stride === 0)
        .map((point, index) => `${index === 0 ? 'M' : 'L'}${sx(point.x).toFixed(1)},${sy(point.y).toFixed(1)}`)
        .join(' ');
};

const MatrixThumb = ({ matrix }: { matrix: MatrixImport }) => {
    const canvas = useRef<HTMLCanvasElement | null>(null);
    const cells = useMemo(() => matrix.z.flat(), [matrix]);
    const min = Math.min(...cells);
    const max = Math.max(...cells);
    React.useEffect(() => {
        const element = canvas.current;
        if (!element) return;
        const context = element.getContext('2d');
        if (!context) return;
        const w = element.width;
        const h = element.height;
        context.clearRect(0, 0, w, h);
        const cw = w / matrix.ex.length;
        const ch = h / matrix.em.length;
        for (let row = 0; row < matrix.em.length; row += 1) {
            for (let column = 0; column < matrix.ex.length; column += 1) {
                const value = matrix.z[row][column];
                const t = (value - min) / (max - min || 1);
                const r = Math.round(10 + 240 * t * t);
                const g = Math.round(20 + 190 * t);
                const b = Math.round(40 + 170 * (1 - t) * t * 2);
                context.fillStyle = `rgb(${r},${g},${b})`;
                context.fillRect(column * cw, h - (row + 1) * ch, cw + 0.6, ch + 0.6);
            }
        }
    }, [matrix, min, max]);
    return <canvas ref={canvas} width={300} height={150} className="import-thumb" aria-label="Preview of the excitation-emission matrix" />;
};

export const ImportPanel = ({ onSpectrum, onMatrix, onDecay, decayReady }: Props) => {
    const [text, setText] = useState('');
    const [name, setName] = useState('Pasted data');
    const [result, setResult] = useState<ImportResult | null>(null);
    const [busy, setBusy] = useState('');
    const [fileName, setFileName] = useState('');

    const read = (raw: string, label: string) => {
        setBusy('Reading the file…');
        setFileName(label);
        window.setTimeout(() => {
            const parsed = importText(raw, label);
            setResult(parsed);
            setBusy('');
        }, 20);
    };

    const onFile = (event: React.ChangeEvent<HTMLInputElement>) => {
        const file = event.target.files?.[0];
        if (!file) return;
        setName(file.name.replace(/\.[^.]+$/, ''));
        file.text()
            .then((raw) => read(raw, file.name))
            .catch(() => { setBusy(''); setResult({ kind: 'error', message: 'That file could not be read. Save it as CSV or TXT and try again.' }); });
    };

    const apply = () => {
        if (!result) return;
        if (result.kind === 'spectrum') {
            const built = spectrumFromPoints(result.points);
            if ('error' in built) {
                setResult({ kind: 'error', message: built.error });
                return;
            }
            onSpectrum(built.spectrum, name || fileName || 'My scan', result);
        }
        if (result.kind === 'matrix') onMatrix(result, name || fileName || 'My matrix');
        if (result.kind === 'decay') onDecay(result, name || fileName || 'My decay');
    };

    const preview = result && result.kind !== 'error' ? result : null;
    const firstRows = preview && preview.kind === 'spectrum' ? preview.points.slice(0, 6) : [];

    return (
        <div className="custom">
            <label className="drop">
                <span className="drop-title">Upload a file</span>
                <span className="drop-hint">Cary, Shimadzu and Horiba exports, or any CSV/TXT with wavelength and intensity, or an excitation-emission matrix.</span>
                <input type="file" accept=".csv,.txt,.asc,.dat,.prn,text/csv,text/plain" onChange={onFile} />
            </label>
            <textarea
                className="textarea"
                value={text}
                onChange={(event) => setText(event.target.value)}
                placeholder={'450,1200\n451,1580\n452,2010'}
                aria-label="Paste spectrum data"
                rows={4}
            />
            <button type="button" className="btn btn-secondary btn-wide" onClick={() => { setName('Pasted data'); read(text, 'Pasted data'); }} disabled={!text.trim()}>
                Read pasted data
            </button>

            {busy ? <p className="fine" role="status">{busy}</p> : null}

            {result && result.kind === 'error' ? (
                <p className="alert" role="status">{result.message}</p>
            ) : null}

            {preview ? (
                <div className="import-preview">
                    <div className="import-head">
                        <span className="eyebrow">What was read</span>
                        <span className="pill">{preview.kind === 'spectrum' ? 'Spectrum' : preview.kind === 'matrix' ? 'Matrix' : 'Decay'}</span>
                    </div>
                    <p className="import-summary">{describeImport(preview)}</p>
                    {preview.meta.instrument ? <p className="fine">{preview.meta.instrument}</p> : null}
                    {preview.meta.notes.length ? (
                        <ul className="import-notes">
                            {preview.meta.notes.map((note) => <li key={note}>{note}</li>)}
                        </ul>
                    ) : null}

                    {preview.kind === 'spectrum' ? (
                        <>
                            <svg viewBox="0 0 300 96" className="import-spark" role="img" aria-label="Preview of the parsed scan">
                                <path d={line(preview.points)} fill="none" stroke="currentColor" strokeWidth="1.6" />
                            </svg>
                            <table className="metrics import-table">
                                <tbody>
                                    {firstRows.map((row) => (
                                        <tr key={`${row.x}-${row.y}`}>
                                            <th scope="row">{`${row.x} nm`}</th>
                                            <td>{row.y.toLocaleString('en-US', { maximumFractionDigits: 3 })}</td>
                                        </tr>
                                    ))}
                                </tbody>
                            </table>
                            <p className="fine">{`First six of ${preview.points.length} rows. Nothing is analysed until you apply it.`}</p>
                        </>
                    ) : null}

                    {preview.kind === 'matrix' ? <MatrixThumb matrix={preview} /> : null}

                    {preview.kind === 'decay' ? (
                        <p className="fine">
                            {`${preview.t.length} points, time ${preview.t[0]} to ${preview.t[preview.t.length - 1]}. `}
                            {decayReady ? 'Open it in the lifetime screen to fit it.' : 'The lifetime screen arrives in the next update; the data stays here.'}
                        </p>
                    ) : null}

                    <div className="actions">
                        <button
                            type="button"
                            className="btn btn-primary"
                            onClick={apply}
                            disabled={preview.kind === 'decay' && !decayReady}
                        >
                            {preview.kind === 'spectrum' ? 'Use this spectrum' : preview.kind === 'matrix' ? 'Open the map' : 'Open in lifetime'}
                        </button>
                        <button type="button" className="btn btn-quiet" onClick={() => setResult(null)}>Discard</button>
                    </div>
                </div>
            ) : null}
        </div>
    );
};
