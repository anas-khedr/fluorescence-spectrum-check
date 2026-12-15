// Reading a spectrum file without guessing. Everything here is text in, a described
// result out: a two-column spectrum, an excitation-emission matrix, a decay, or a
// refusal that says what was found and what would make the file usable.

import type { Spectrum } from './analysis';

export type ImportMeta = {
    delimiter: string;
    headerLines: number;
    rows: number;
    columns: number;
    decimalComma: boolean;
    instrument: string | null;
    notes: string[];
    timeUnit?: string;
};

export type Point = { x: number; y: number };

export type SpectrumImport = { kind: 'spectrum'; points: Point[]; meta: ImportMeta };
export type MatrixImport = {
    kind: 'matrix';
    // Excitation wavelengths run along each row of z; emission wavelengths down each column.
    ex: number[];
    em: number[];
    z: number[][];
    meta: ImportMeta;
};
export type DecayImport = { kind: 'decay'; t: number[]; counts: number[]; meta: ImportMeta };
export type ImportResult = SpectrumImport | MatrixImport | DecayImport | { kind: 'error'; message: string };

const DELIMITERS: { token: string; label: string }[] = [
    { token: '\t', label: 'tab' },
    { token: ';', label: 'semicolon' },
    { token: ',', label: 'comma' },
    { token: '|', label: 'pipe' },
];

const clean = (cell: string): string => cell.replace(/^["'\s]+|["'\s]+$/g, '').replace(/\u00a0/g, '');

const INSTRUMENT_HINTS: { pattern: RegExp; name: string }[] = [
    { pattern: /cary\s*(3500|60|100|300|4000|5000|50|14)?/i, name: 'Agilent Cary export' },
    { pattern: /shimadzu|rf-?6000|rf-?5301/i, name: 'Shimadzu RF export' },
    { pattern: /fluoromax|fluorolog|horiba|jobin/i, name: 'Horiba Fluorolog export' },
    { pattern: /varian|perkin\s*elmer|ls\s*55|ls\s*45/i, name: 'Perkin Elmer / Varian export' },
    { pattern: /edinburgh|fls\s*9|fs5/i, name: 'Edinburgh Instruments export' },
];

const splitCells = (line: string, token: string): string[] => {
    if (token === '\t') return line.split('\t').map(clean);
    return line.split(token).map(clean);
};

type Frame = {
    token: string;
    label: string;
    rows: string[][];
    columnCount: number;
    score: number;
};

const buildFrame = (lines: string[], token: string, label: string): Frame | null => {
    const rows = lines.map((line) => splitCells(line, token));
    const counts = new Map<number, number>();
    for (const row of rows) {
        if (row.length < 2) continue;
        counts.set(row.length, (counts.get(row.length) ?? 0) + 1);
    }
    if (!counts.size) return null;
    let columnCount = 0;
    let best = 0;
    for (const [count, frequency] of counts) {
        if (frequency > best || (frequency === best && count > columnCount)) {
            best = frequency;
            columnCount = count;
        }
    }
    if (columnCount < 2) return null;
    // A frame is good when most lines agree on one column count and most cells are numbers.
    const agreeing = rows.filter((row) => row.length === columnCount);
    const cells = agreeing.flat();
    const numeric = cells.filter((cell) => cell !== '' && Number.isFinite(Number(cell.replace(',', '.')))).length;
    const score = (agreeing.length / rows.length) * (numeric / Math.max(1, cells.length));
    return { token, label, rows, columnCount, score };
};

const detectFrame = (lines: string[]): Frame | null => {
    const candidates: Frame[] = [];
    for (const delimiter of DELIMITERS) {
        const frame = buildFrame(lines, delimiter.token, delimiter.label);
        if (frame) candidates.push(frame);
    }
    // Whitespace as a fallback for plain ASCII exports that use runs of spaces.
    const spaced = lines.map((line) => line.trim().split(/\s+/).map(clean));
    const spacedCounts = new Map<number, number>();
    for (const row of spaced) if (row.length >= 2) spacedCounts.set(row.length, (spacedCounts.get(row.length) ?? 0) + 1);
    if (spacedCounts.size) {
        let columnCount = 0;
        let best = 0;
        for (const [count, frequency] of spacedCounts) {
            if (frequency > best || (frequency === best && count > columnCount)) {
                best = frequency;
                columnCount = count;
            }
        }
        const agreeing = spaced.filter((row) => row.length === columnCount);
        const cells = agreeing.flat();
        const numeric = cells.filter((cell) => Number.isFinite(Number(cell.replace(',', '.')))).length;
        candidates.push({
            token: ' ',
            label: 'whitespace',
            rows: spaced,
            columnCount,
            score: (agreeing.length / spaced.length) * (numeric / Math.max(1, cells.length)),
        });
    }
    candidates.sort((a, b) => b.score - a.score || b.columnCount - a.columnCount);
    return candidates[0] ?? null;
};

const looksDecimalComma = (frame: Frame): boolean => {
    if (frame.token === ',') return false;
    let comma = 0;
    let plain = 0;
    let thousands = 0;
    for (const row of frame.rows) {
        for (const cell of row) {
            // 400,0 and 1.200,5 are both decimal commas; 1.200 alone is not.
            // A decimal comma carries one or two decimals in practice; a comma with exactly
            // three digits after it is a thousands separator, not a decimal mark.
            if (/^-?\d+,\d{1,2}$/.test(cell) || /^-?\d{1,3}(\.\d{3})+,\d{1,2}$/.test(cell)) comma += 1;
            else if (/^-?\d+(\.\d+)?$/.test(cell)) plain += 1;
            if (/^-?\d{1,3}(\.\d{3})+$/.test(cell) || /^-?\d{1,3}(,\d{3})+$/.test(cell)) thousands += 1;
        }
    }
    // A two-column export has as many plain wavelengths as decimal intensities, so the
    // test cannot demand more commas than plain numbers; a thousands separator would
    // contradict decimal commas and is checked separately.
    return comma > 3 && thousands === 0 && comma * 2 >= plain;
};

const numberOf = (cell: string, decimalComma: boolean): number | null => {
    const text = decimalComma ? cell.replace(/\./g, '').replace(',', '.') : cell.replace(/,/g, '');
    if (!text || !/^-?\d*\.?\d+(e[-+]?\d+)?$/i.test(text)) return null;
    const value = Number(text);
    return Number.isFinite(value) ? value : null;
};

const isNumericRow = (row: string[], decimalComma: boolean): boolean =>
    row.every((cell) => cell === '' || numberOf(cell, decimalComma) !== null) &&
    row.filter((cell) => cell !== '').length >= 2;

const findBlock = (frame: Frame, decimalComma: boolean): { start: number; end: number } | null => {
    let best: { start: number; end: number } | null = null;
    let index = 0;
    while (index < frame.rows.length) {
        if (frame.rows[index].length !== frame.columnCount) {
            index += 1;
            continue;
        }
        const start = index;
        while (index < frame.rows.length && frame.rows[index].length === frame.columnCount) index += 1;
        const length = index - start;
        if (!best || length > best.end - best.start) best = { start, end: index };
    }
    return best;
};

const instrumentOf = (lines: string[]): string | null => {
    const head = lines.slice(0, 40).join('\n');
    for (const hint of INSTRUMENT_HINTS) if (hint.pattern.test(head)) return hint.name;
    return null;
};

const finite = (value: number | null): value is number => value !== null && Number.isFinite(value);

export const importText = (text: string, fileName?: string): ImportResult => {
    const raw = text.replace(/^\uFEFF/, '').replace(/\r\n?/g, '\n');
    const allLines = raw.split('\n').map((line) => line.replace(/\s+$/, ''));
    const lines = allLines.filter((line) => line.trim() !== '');
    if (lines.length < 3) {
        return { kind: 'error', message: 'That file has fewer than three non-empty lines, so there is nothing to read.' };
    }

    const frame = detectFrame(lines);
    if (!frame || frame.score < 0.25) {
        return {
            kind: 'error',
            message: 'No table found in this file. A spectrum export needs at least two columns of numbers, one row per wavelength; a matrix export needs excitation wavelengths across the top row and emission wavelengths down the first column.',
        };
    }

    const decimalComma = looksDecimalComma(frame);
    if (frame.token === ',' && /;\s*-?\d+,\d+/.test(raw)) {
        return {
            kind: 'error',
            message: 'This file mixes commas as both separators and decimal marks. Re-export it with dots for decimals, or with semicolons between columns, and load it again.',
        };
    }

    // A cell that still carries another separator between digits means the file mixes
    // separators (1200;900 next to commas). Reading it would silently pick the wrong column.
    // With decimal commas the comma is a decimal mark, not a separator, so it is not a
    // sign of a mixed file.
    const others = [',', ';', '\t', '|'].filter((token) => token !== frame.token && token !== ' ' && !(token === ',' && decimalComma));
    for (const other of others) {
        const pattern = new RegExp(`\\d\\s*${other === '|' ? '\\|' : other === '\t' ? '\\t' : other}\\s*-?\\d`);
        for (const row of frame.rows) {
            if (row.some((cell) => pattern.test(cell))) {
                const nameOf = (token: string) => (token === ',' ? 'commas' : token === ';' ? 'semicolons' : token === '\t' ? 'tabs' : 'pipes');
                return {
                    kind: 'error',
                    message: `This file mixes ${nameOf(frame.token)} with ${nameOf(other)} inside the same line, so the columns cannot be trusted. Re-export it with one separator and load it again.`,
                };
            }
        }
    }

    const block = findBlock(frame, decimalComma);
    if (!block) {
        return { kind: 'error', message: 'The file has no block of rows with a steady number of columns. Check that no line is cut short or padded.' };
    }

    const blockRows = frame.rows.slice(block.start, block.end);
    const headerLines = block.start;
    // Rows of numbers outside the block that was read would be dropped without a word.
    const strays = frame.columnCount > 2 ? 0 : frame.rows.filter((row, index) => (index < block.start || index >= block.end)
        && row.length === frame.columnCount
        && row.filter((cell) => numberOf(cell, decimalComma) !== null).length >= 2).length;
    if (strays > 0) {
        return {
            kind: 'error',
            message: `The table breaks in the middle: ${strays} row${strays === 1 ? '' : 's'} of numbers sit outside the block that could be read. Remove the break (a blank line, a comment or a row of text) and load the file again.`,
        };
    }
    const instrument = instrumentOf(allLines);
    const notes: string[] = [];
    if (decimalComma) notes.push('Decimal commas were read as decimal points.');
    if (frame.token === ' ') notes.push('Columns are separated by runs of spaces.');
    if (instrument) notes.push(`Recognised as a ${instrument}.`);

    // A matrix export carries its excitation wavelengths in the row above the data.
    const headerRow = blockRows[0];
    const headerNumbers = headerRow.map((cell) => numberOf(cell, decimalComma));
    const headerIsAxis = headerNumbers.slice(1).filter(finite).length >= 3 && !finite(headerNumbers[0] ?? null);

    const dataRows = (headerIsAxis ? blockRows.slice(1) : blockRows).filter((row) => isNumericRow(row, decimalComma));
    if (!dataRows.length) {
        return { kind: 'error', message: 'No row of numbers was found under the header. Check the file is not a picture or a PDF export.' };
    }

    const columns = frame.columnCount;

    if (columns >= 4) {
        const ex = headerIsAxis ? headerNumbers.slice(1).map((value) => (finite(value) ? value : Number.NaN)) : [];
        const em = dataRows.map((row) => numberOf(row[0], decimalComma));
        if (!headerIsAxis || ex.some((value) => !Number.isFinite(value))) {
            const headerCount = headerNumbers.slice(1).filter(finite).length;
            return {
                kind: 'error',
                message: `This looks like a matrix with ${columns} columns, but the top row does not hold an excitation wavelength for every column${headerCount > 0 ? ` (it holds ${headerCount}, and ${columns - 1} are needed)` : ''}. Put the excitation wavelengths across the first row, one per column, and the emission wavelength in the first column of every row.`,
            };
        }
        if (em.some((value) => !finite(value))) {
            return { kind: 'error', message: 'The first column of the matrix is not a column of emission wavelengths.' };
        }
        const z = dataRows.map((row) => row.slice(1).map((cell) => numberOf(cell, decimalComma)));
        if (z.some((line) => line.length !== ex.length || line.some((value) => !finite(value)))) {
            return { kind: 'error', message: 'Some cells in the matrix are empty or not numbers. Fill them or export the matrix again; the map cannot be drawn with holes.' };
        }
        const emSorted = [...(em as number[])].sort((a, b) => a - b);
        const exSorted = [...ex].sort((a, b) => a - b);
        const rowsInOrder = emSorted.every((value, index) => value === (em as number[])[index]);
        const colsInOrder = exSorted.every((value, index) => value === ex[index]);
        const ordered = dataRows
            .map((row, index) => ({ row, em: (em as number[])[index] }))
            .sort((a, b) => a.em - b.em)
            .map((item) => item.row);
        const columnOrder = ex
            .map((value, index) => ({ value, index }))
            .sort((a, b) => a.value - b.value)
            .map((item) => item.index);
        const zz = ordered.map((row) => {
            const numbers = row.slice(1).map((cell) => numberOf(cell, decimalComma) as number);
            return columnOrder.map((index) => numbers[index]);
        });
        if (!rowsInOrder) notes.push('Rows were sorted by emission wavelength.');
        if (!colsInOrder) notes.push('Columns were sorted by excitation wavelength.');
        if (ex.length < 3 || em.length < 3) {
            return { kind: 'error', message: 'The matrix needs at least three excitation and three emission wavelengths to draw a map.' };
        }
        return {
            kind: 'matrix',
            ex: [...ex].sort((a, b) => a - b),
            em: [...(em as number[])].sort((a, b) => a - b),
            z: zz,
            meta: {
                delimiter: frame.label,
                headerLines,
                rows: dataRows.length,
                columns: ex.length + 1,
                decimalComma,
                instrument,
                notes,
            },
        };
    }

    // Two columns are the common case, but instrument exports often carry an extra
    // index or sample column. Pick the pair that behaves like wavelength and intensity
    // instead of trusting the column order.
    const grid: (number | null)[][] = dataRows.map((row) => row.map((cell) => numberOf(cell, decimalComma)));
    const columnAt = (index: number): number[] => grid.map((row) => row[index]).filter(finite) as number[];
    const monotonic = (index: number): boolean => {
        const column = columnAt(index);
        return column.length === dataRows.length && column.every((value, at) => at === 0 || value > column[at - 1]);
    };
    const inNanometres = (index: number): boolean => {
        const column = columnAt(index);
        return column.length > 0 && Math.min(...column) >= 150 && Math.max(...column) <= 2500;
    };

    let xColumn = -1;
    for (let index = 0; index < columns; index += 1) {
        if (monotonic(index) && inNanometres(index)) { xColumn = index; break; }
    }
    let yColumn = -1;
    if (xColumn >= 0) {
        let best = 0;
        for (let index = 0; index < columns; index += 1) {
            if (index === xColumn) continue;
            const count = columnAt(index).length;
            if (count > best) { best = count; yColumn = index; }
        }
    }

    if (xColumn >= 0 && yColumn >= 0) {
        if (columns > 2) notes.push(`Read column ${xColumn + 1} as wavelength and column ${yColumn + 1} as intensity; the file holds ${columns} columns.`);
        const points: Point[] = [];
        for (const row of grid) {
            const x = row[xColumn];
            const y = row[yColumn];
            if (finite(x) && finite(y)) points.push({ x, y });
        }
        if (points.length < 12) {
            return {
                kind: 'error',
                message: `Found ${points.length} usable rows of two numbers. A scan needs at least twelve wavelength and intensity pairs.`,
            };
        }
        const xs = points.map((point) => point.x);
        const sorted = xs.every((value, index) => index === 0 || value > xs[index - 1]);
        if (!sorted) notes.push('Rows were sorted by the first column.');
        points.sort((a, b) => a.x - b.x);
        return {
            kind: 'spectrum',
            points,
            meta: {
                delimiter: frame.label,
                headerLines,
                rows: points.length,
                columns,
                decimalComma,
                instrument,
                notes,
            },
        };
    }

    // A decay: time in the first numeric column that increases, counts falling after the peak.
    let timeColumn = -1;
    for (let index = 0; index < columns; index += 1) {
        if (monotonic(index)) { timeColumn = index; break; }
    }
    if (timeColumn >= 0) {
        let countsColumn = -1;
        let best = 0;
        for (let index = 0; index < columns; index += 1) {
            if (index === timeColumn) continue;
            const count = columnAt(index).length;
            if (count > best) { best = count; countsColumn = index; }
        }
        const times = columnAt(timeColumn);
        const counts = countsColumn >= 0 ? columnAt(countsColumn) : [];
        if (times.length >= 8 && counts.length === times.length) {
            const peak = Math.max(...counts);
            const falls = counts[counts.length - 1] < peak * 0.5;
            const notWavelengths = times[times.length - 1] > 150 && times[times.length - 1] < 2500 && times[0] > 150;
            if (falls && !notWavelengths) {
                const unitHit = text.match(/(?:^|[^a-z])(nanoseconds?|ns|picoseconds?|ps|microseconds?|[µu]s|milliseconds?|ms|channels?)\b/i);
                const unitRaw = unitHit ? unitHit[1].toLowerCase() : '';
                const timeUnit = /nano|^ns$/.test(unitRaw) ? 'ns'
                    : /pico|^ps$/.test(unitRaw) ? 'ps'
                    : /micro|^[µu]s$/.test(unitRaw) ? 'µs'
                    : /milli|^ms$/.test(unitRaw) ? 'ms'
                    : /channel/.test(unitRaw) ? 'channel'
                    : undefined;
                return {
                    kind: 'decay',
                    t: times,
                    counts,
                    meta: {
                        delimiter: frame.label,
                        headerLines,
                        rows: times.length,
                        columns,
                        decimalComma,
                        instrument,
                        notes: [
                            ...notes,
                            'The first column is not in nanometres and the counts fall, so this reads as a decay for the lifetime screen.',
                            timeUnit
                                ? `The time axis is labelled in ${timeUnit === 'channel' ? 'channels' : timeUnit}.`
                                : 'No time unit was written in the file; check the unit on the lifetime screen before trusting a lifetime.',
                        ],
                        timeUnit,
                    },
                };
            }
        }
    }

    // Two columns that look like a scan but whose first column does not increase: say so
    // plainly instead of falling through to the generic "neither a scan nor a matrix".
    if (columns === 2) {
        for (let index = 0; index < columns; index += 1) {
            const column = columnAt(index);
            if (column.length === dataRows.length && inNanometres(index) && !monotonic(index)) {
                let where = 0;
                for (let at = 1; at < column.length; at += 1) if (!(column[at] > column[at - 1])) { where = at; break; }
                return {
                    kind: 'error',
                    message: `The wavelength column repeats or steps backwards at ${column[where]} nm, so the scan cannot be put in order. Remove the repeated wavelength and load it again.`,
                };
            }
        }
    }

    if (columnAt(0).length && !inNanometres(0)) {
        const first = columnAt(0);
        return {
            kind: 'error',
            message: `The first column runs ${first[0]} to ${first[first.length - 1]}, which is not a wavelength range in nanometres. Put wavelength in nm in a column of its own, or load a decay in the lifetime screen.`,
        };
    }

    return {
        kind: 'error',
        message: `This file has ${columns} columns and no excitation header row, so it is neither a two-column scan nor a matrix. Export two columns (wavelength, intensity) or a matrix with excitation wavelengths across the top.`,
    };
};

export const spectrumFromPoints = (points: Point[]): { spectrum: Spectrum } | { error: string } => {
    if (points.length < 12) return { error: `Found ${points.length} usable rows. A scan needs at least twelve wavelength and intensity pairs.` };
    const gaps: number[] = [];
    for (let index = 1; index < points.length; index += 1) gaps.push(points[index].x - points[index - 1].x);
    const sortedGaps = [...gaps].sort((a, b) => a - b);
    const step = sortedGaps[Math.floor(sortedGaps.length / 2)];
    if (!(step > 0)) return { error: 'The wavelength column does not increase. Put wavelength in the first column, smallest first.' };
    const uneven = gaps.filter((gap) => Math.abs(gap - step) > step * 0.2).length;
    const skipped = gaps.some((gap) => gap > step * 2);
    if (skipped || uneven > gaps.length * 0.1) {
        return {
            error: 'The wavelength steps are uneven: some rows skip ahead or repeat. Export an evenly spaced scan, or resample it first, because width, area and centroid assume even spacing.',
        };
    }
    return {
        spectrum: {
            start: points[0].x,
            step,
            values: points.map((point) => point.y),
        },
    };
};

export const describeImport = (result: ImportResult): string => {
    if (result.kind === 'error') return result.message;
    const meta = result.meta;
    const parts = [`${meta.rows} rows`, `${meta.delimiter}-separated`];
    if (meta.headerLines) parts.push(`${meta.headerLines} line${meta.headerLines === 1 ? '' : 's'} of header skipped`);
    if (result.kind === 'spectrum') {
        const first = result.points[0].x;
        const last = result.points[result.points.length - 1].x;
        parts.push(`${first} to ${last} nm`);
    }
    if (result.kind === 'matrix') {
        parts.push(`${result.ex.length} excitation by ${result.em.length} emission wavelengths`);
    }
    if (result.kind === 'decay') parts.push('time against counts');
    return parts.join(' · ');
};
