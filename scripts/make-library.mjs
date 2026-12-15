#!/usr/bin/env node
// Build src/data/local/library.ts from a JSON file you supply.
//
//   npm run library -- --from path/to/library.json [--out path/to/library.ts]
//
// The schema is in docs/DATA.md. This script contains no data and downloads nothing:
// it validates what you give it, fills the structural fields the app expects, and
// writes the module the app loads. Your data stays under whatever terms its source
// sets; it is not covered by this repository's licence.

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { basename, dirname, resolve } from 'node:path';

const args = process.argv.slice(2);
const flag = (name) => {
    const at = args.indexOf(name);
    return at === -1 ? null : args[at + 1] ?? null;
};

const from = flag('--from');
if (!from) {
    console.error('usage: npm run library -- --from path/to/library.json [--out path/to/library.ts]');
    process.exit(2);
}
const inputPath = resolve(from);
const outPath = resolve(flag('--out') ?? 'src/data/local/library.ts');

let raw;
try {
    raw = JSON.parse(readFileSync(inputPath, 'utf8'));
} catch (error) {
    console.error(`cannot read ${inputPath}: ${error.message}`);
    process.exit(1);
}
if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    console.error(`${inputPath} must contain a JSON object`);
    process.exit(1);
}

const problems = [];
const isNum = (value) => typeof value === 'number' && Number.isFinite(value);
const isStr = (value) => typeof value === 'string' && value.trim().length > 0;
const list = (value) => (Array.isArray(value) ? value : []);

function checkSeries(where, item) {
    if (!Array.isArray(item.values) || item.values.length < 2) {
        problems.push(`${where}: "values" must be an array of at least two numbers`);
        return false;
    }
    if (!item.values.every(isNum)) {
        problems.push(`${where}: "values" must contain numbers only`);
        return false;
    }
    if (!isNum(item.start)) {
        problems.push(`${where}: "start" is the first wavelength in nm and must be a number`);
        return false;
    }
    if (!isNum(item.step) || item.step <= 0) {
        problems.push(`${where}: "step" is nm per point and must be a positive number`);
        return false;
    }
    return true;
}

const peakOf = (item) => {
    let best = 0;
    for (let i = 1; i < item.values.length; i += 1) if (item.values[i] > item.values[best]) best = i;
    return Number((item.start + best * item.step).toFixed(2));
};

const absorption = list(raw.absorption).map((item, index) => {
    const where = `absorption[${index}]`;
    if (!isStr(item.id)) problems.push(`${where}: "id" is required`);
    if (!isStr(item.name)) problems.push(`${where}: "name" is required`);
    if (!isStr(item.category)) problems.push(`${where}: "category" is required`);
    checkSeries(where, item);
    return {
        id: item.id,
        name: item.name,
        category: item.category,
        slug: item.slug ?? String(item.name ?? '').toLowerCase().replace(/[^a-z0-9]+/g, '-'),
        solvent: item.solvent ?? null,
        instrument: item.instrument ?? null,
        date: item.date ?? null,
        by: item.by ?? null,
        lambdaMax: item.lambdaMax ?? null,
        epsilon: item.epsilon ?? null,
        qy: item.qy ?? null,
        emSolvent: item.emSolvent ?? null,
        start: item.start,
        step: item.step,
        values: item.values,
        page: item.page ?? '',
        dataset: item.dataset ?? null,
        ...(item.derived ? { derived: item.derived } : {}),
    };
});

const emission = list(raw.emission).map((item, index) => {
    const where = `emission[${index}]`;
    if (!isStr(item.id)) problems.push(`${where}: "id" is required`);
    if (!isStr(item.name)) problems.push(`${where}: "name" is required`);
    if (!isStr(item.compound)) problems.push(`${where}: "compound" is the compound name and is required`);
    if (!isStr(item.category)) problems.push(`${where}: "category" is required`);
    checkSeries(where, item);
    const unit = item.unit === 'relative' ? 'relative' : 'counts';
    return {
        id: item.id,
        name: item.name,
        compound: item.compound,
        solvent: item.solvent ?? null,
        category: item.category,
        categoryLabel: item.categoryLabel ?? item.category,
        excitation: item.excitation ?? null,
        start: item.start,
        step: item.step,
        values: item.values,
        count: Array.isArray(item.values) ? item.values.length : 0,
        peak: isNum(item.peak) ? item.peak : Array.isArray(item.values) && item.values.length ? peakOf(item) : 0,
        dataset: item.dataset ?? 'supplied',
        unit,
        cas: item.cas ?? null,
        instrument: item.instrument ?? null,
        bandpass: item.bandpass ?? null,
        interval: item.interval ?? null,
        integration: item.integration ?? null,
        date: item.date ?? null,
        qy: item.qy === null || item.qy === undefined ? null : String(item.qy),
        missing: list(item.missing),
        resampled: Boolean(item.resampled),
        page: item.page ?? '',
        dataFile: item.dataFile ?? '',
    };
});

const profiles = {};
for (const [key, value] of Object.entries(raw.profiles ?? {})) {
    if (!value || !isStr(value.description)) {
        problems.push(`profiles["${key}"]: "description" is required`);
        continue;
    }
    profiles[key] = {
        title: value.title ?? key,
        kind: value.kind === 'parent' ? 'parent' : 'exact',
        url: value.url ?? '',
        description: value.description,
        uses: value.uses ?? null,
        fluorescence: value.fluorescence ?? null,
    };
}

const forensic = {};
for (const [key, value] of Object.entries(raw.forensic ?? {})) {
    if (!value || !isStr(value.text)) {
        problems.push(`forensic["${key}"]: "text" is required`);
        continue;
    }
    forensic[key] = { text: value.text, source: value.source ?? '', url: value.url ?? '' };
}

const seen = new Set();
for (const [kind, records] of [['absorption', absorption], ['emission', emission]]) {
    for (const record of records) {
        const id = `${kind}:${record.id}`;
        if (seen.has(id)) problems.push(`${kind}: duplicate id "${record.id}"`);
        seen.add(id);
    }
}

if (problems.length) {
    console.error(`\n${problems.length} problem${problems.length === 1 ? '' : 's'} in ${inputPath}:\n`);
    for (const problem of problems) console.error(`  - ${problem}`);
    console.error('\nNothing was written. See docs/DATA.md for the schema.');
    process.exit(1);
}

const bundle = { absorption, emission, profiles, forensic };
const today = new Date().toISOString().slice(0, 10);
const module = `// Generated by scripts/make-library.mjs from ${basename(inputPath)} on ${today}.
// Do not edit by hand: change the JSON and run the script again.
// The records below belong to whoever supplied them and are not covered by this
// repository's Apache licence. This file is git-ignored on purpose.

import type { LibraryBundle } from '../bundle';

const data: Partial<LibraryBundle> = ${JSON.stringify(bundle, null, 4)};

export default data;
`;

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, module);

const withQy = emission.filter((record) => record.qy !== null).length;
console.log(`read ${inputPath}`);
console.log(`  absorption: ${absorption.length} records`);
console.log(`  emission:   ${emission.length} records (${withQy} with a quantum yield)`);
console.log(`  profiles:   ${Object.keys(profiles).length}`);
console.log(`  forensic:   ${Object.keys(forensic).length}`);
console.log(`wrote ${outPath}`);
console.log('Run `npm run typecheck` to check it against the app, then `npm run dev`.');
