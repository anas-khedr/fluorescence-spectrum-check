# Supplying your own spectra

This repository ships the code and nothing else. The library the hosted build displayed is
not here, because the spectra in it belong to the databases that measured them. You give
the app data yourself, in one of two ways.

## 1. One spectrum at a time

Open the app, use **Use my own file**, and load a CSV or TXT export from your instrument
(Cary, Shimadzu, Horiba, or any two-column text). The parser shows what it read before
anything is analysed. This path needs no setup at all and works in a fresh clone.

## 2. A browsable library

Write a JSON file in the schema below, then run:

```
npm run library -- --from path/to/library.json
npm run dev
```

The script validates the file, fills the structural fields the app expects, and writes
`src/data/local/library.ts`, which the app loads at build time. That file is git-ignored:
data that belongs to someone else should not end up in a public repository. Without it the
app still runs and shows an empty library.

Useful flags: `--out path/to/library.ts` writes somewhere else.

## Schema

`library.json` is an object with four optional keys: `absorption`, `emission`, `profiles`,
`forensic`. Every key may be absent or empty.

### `absorption[]`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Unique within `absorption` |
| `name` | string | yes | Compound name as the source states it |
| `category` | string | yes | Grouping label |
| `start` | number | yes | First wavelength, nm |
| `step` | number | yes | nm per point, > 0 |
| `values` | number[] | yes | Molar absorptivity at each wavelength |
| `slug` | string | no | URL slug; derived from the name if absent |
| `solvent` | string or null | no | Solvent the source states |
| `instrument` | string or null | no | Spectrometer the source states |
| `date` | string or null | no | Measurement date the source states |
| `by` | string or null | no | Who measured it |
| `lambdaMax` | number or null | no | Peak wavelength the source states |
| `epsilon` | number or null | no | Peak molar absorptivity the source states |
| `qy` | number or null | no | Quantum yield the source states |
| `emSolvent` | string or null | no | Emission solvent the source states |
| `page` | string | no | Where this record came from; shown in the interface |
| `dataset` | string or null | no | Dataset name; shown as the provenance label |
| `derived` | string | no | Note such as "resampled to a 1 nm grid" |

### `emission[]`

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `id` | string | yes | Unique within `emission` |
| `name` | string | yes | Label for this spectrum, for example "Rhodamine 6G in ethanol" |
| `compound` | string | yes | Compound name, used to pair it with an absorption record |
| `category` | string | yes | Grouping label |
| `start` | number | yes | First wavelength, nm |
| `step` | number | yes | nm per point, > 0 |
| `values` | number[] | yes | Emission intensity at each wavelength |
| `categoryLabel` | string | no | Display label; falls back to `category` |
| `solvent`, `instrument`, `bandpass`, `interval`, `integration`, `date` | string or null | no | Conditions the source states |
| `excitation` | number or null | no | Excitation wavelength, nm |
| `qy` | number or string or null | no | Quantum yield the source states |
| `unit` | `"counts"` or `"relative"` | no | Default `counts` |
| `missing` | string[] | no | Conditions the source does not state |
| `resampled` | boolean | no | True if you resampled an uneven grid |
| `page` | string | no | Where this record came from |
| `dataFile` | string | no | File name at the source, if any |
| `dataset` | string | no | Dataset name; default `supplied` |
| `peak` | number | no | Peak wavelength; computed from `values` if absent |

### `profiles`

An object keyed by the compound name with punctuation and spaces removed, lowercased (for
example `rhodamine6g`). The repository already ships 260 descriptions taken from Wikipedia in
`src/data/wikipedia-profiles.ts`; anything you put here wins on a key collision, which is the
way to replace a description you would rather write yourself. Each value:

| Field | Type | Required | Meaning |
| --- | --- | --- | --- |
| `description` | string | yes | What the compound is |
| `title` | string | no | Heading for the note |
| `kind` | `"exact"` or `"parent"` | no | Whether the note is about this compound or a parent |
| `url` | string | no | Where the text came from |
| `uses` | string or null | no | Applications |
| `fluorescence` | string or null | no | Fluorescence properties |

### `forensic`

An object keyed the same way, each value `{ "text": string, "source": string, "url": string }`.
These are notes about use in latent-fingerprint work; leave the key out if you have none.

## Worked example

Invented numbers, so the shape is clear and nothing real is claimed:

```json
{
  "absorption": [
    {
      "id": "D01",
      "name": "Example dye",
      "category": "Other dyes",
      "start": 400,
      "step": 1,
      "values": [0, 1200, 4800, 1200, 0],
      "lambdaMax": 402,
      "epsilon": 4800,
      "solvent": "water",
      "page": "https://example.org/example-dye",
      "dataset": "Example lab, 2026"
    }
  ],
  "emission": [
    {
      "id": "D01",
      "name": "Example dye in water",
      "compound": "Example dye",
      "category": "other",
      "categoryLabel": "Other dyes",
      "start": 420,
      "step": 1,
      "values": [0, 900, 3600, 900, 0],
      "excitation": 400,
      "qy": 0.42,
      "solvent": "water",
      "page": "https://example.org/example-dye",
      "dataset": "Example lab, 2026"
    }
  ]
}
```

## Rights

What you put here is yours to account for. If you copy a spectrum out of a database or a
paper, that source's terms decide whether you may redistribute it; this repository's Apache
licence covers the code, not your data, and says so in `NOTICE`.

Two facts worth knowing before you copy anything from PhotochemCAD, the largest public
collection of this kind. Its site publishes no terms of use and no redistribution grant: the
only licence-like text on photochemcad.com is a warranty disclaimer on the download page,
and the program archive itself carries no licence file. The Oregon Medical Laser Center
mirror (omlc.org) republishes PhotochemCAD 2.1a data and states no terms either. Free to
download is not the same as free to redistribute. If you want their spectra in a public
build, ask the authors in writing first.
