[![DOI](https://zenodo.org/badge/DOI/10.5281/zenodo.25218970.svg)](https://doi.org/10.5281/zenodo.25218970)

# Fluorescence spectrum check

A browser tool for reading fluorescence spectra and the numbers around them: emission peak,
width, area, centroid, Stokes shift, quantum yield by the relative method, excitation-emission
maps, lifetime fits and PLS/PCR calibration. Everything runs in the page. A file you load is
never uploaded anywhere.

**This repository ships the code and the compound descriptions, but no spectra.** The
descriptions are 260 short notes from Wikipedia, under CC BY-SA 4.0. The spectra the hosted
build displayed are not here, so the app opens with an empty library and works on spectra you
supply.

## What it does

- **Your own files.** Cary, Shimadzu and Horiba exports, any CSV or TXT, decimal commas, tabs,
  semicolons, whitespace, 2D matrices and decays. The parser shows what it read before anything
  is analysed, and refuses an ambiguous file with a reason instead of guessing.
- **Processing.** Savitzky-Golay smoothing (window and order), polynomial baseline through two
  anchor regions, prominence-based peak detection, normalisation. Every number names the
  settings that produced it, and the raw trace stays one switch away.
- **Steady-state analysis.** Peak wavelength with an uncertainty, FWHM, integrated area, centroid,
  signal-to-noise, secondary bands, five rule-based checks, and a Stokes shift computed from the
  two peaks actually measured on the page.
- **Quantum yield.** The relative method against a standard, with every input named and missing
  inputs listed rather than filled in.
- **Excitation-emission maps.** Filled colour map, 3D surface, first-order scatter warning, and a
  slice reader that turns one excitation row into a spectrum.
- **Lifetimes.** A tail fit of one to three exponentials with a constant background, chi-square,
  residuals, and uncertainties from the curvature of the fit.
- **Calibration.** PLS-1 and PCR with leave-one-out cross-validation, R², RMSEC, RMSECV, and a
  prediction box.
- **A browsable library, if you supply one.** See below.

## Running it

```
npm install
npm run dev        # development server
npm run build      # static build in dist/
npm run typecheck  # tsc --noEmit
```

Node 18 or newer. React 18 and Vite 5; no other runtime dependencies.

## Supplying your own spectra

Two ways, and the first needs no setup:

1. **A single file.** Open the app and use **Use my own file**. Works in a fresh clone.
2. **A browsable library.** Write a JSON file in the schema in `docs/DATA.md`, then:

   ```
   npm run library -- --from path/to/library.json
   npm run dev
   ```

   The script validates the file and writes `src/data/local/library.ts`, which is git-ignored.
   Each record carries the dataset name and page you give it, and the interface shows them
   beside the compound.

Without a library the app still runs: the picker shows zero compounds, a notice explains why,
and every import, analysis, report and calibration path works.

## What is not in this repository

- **The spectra.** The 339 absorption and 268 emission traces belong to the PhotochemCAD
  databases and to the Oregon Medical Laser Center mirror of PhotochemCAD 2.1a, and neither
  source permits redistribution: photochemcad.com publishes a warranty disclaimer and no
  grant, and the mirror states no terms. `THIRD-PARTY.md` records what each source says, with
  URLs.
- **The fingerprint notes.** Two of the three rest on a thesis with no stated licence.
- The service worker and the password gate used by the hosted build. Both are deployment
  wrappers around the same static bundle; the app needs neither.
- Build output, screenshots and deployment credentials.

## Citing it

Cite the version you used. The archived releases are:

> Khedr, A. *Fluorescence spectrum check*, version 0.1.1. Zenodo. https://doi.org/10.5281/zenodo.25218970

`10.5281/zenodo.25218970` always resolves to the latest version; each release also gets its own
version DOI (v0.1.0 is `10.5281/zenodo.25218971`). `CITATION.cff` holds the same metadata and
carries the all-versions DOI, so it stays correct for every future release. GitHub renders a
"Cite this repository" button from it.

Zenodo archives each GitHub release and mints a DOI for it, reading the licence from
`.zenodo.json`, then `CITATION.cff`, then the licence set on the repository. A DOI can only be
reserved before publication on a manual Zenodo upload, not through the GitHub integration.

If you use data from another database as well, cite that database too: the tool computes, it
does not measure.

## Licence, by part

| Part | Licence |
| --- | --- |
| The code, this README, `METHODS.md`, `docs/` | Apache-2.0, copyright 2026 Anas Khedr (`LICENSE`, `NOTICE`) |
| `src/data/wikipedia-profiles.ts` (260 compound descriptions from Wikipedia) | CC BY-SA 4.0, attribution to Wikipedia, share-alike on that text |
| Spectra | Not in this repository, and not licensed by it |

The app shows the attribution and the article link beside every description. If you reuse the
descriptions, keep both. Data you add yourself stays under its own source's terms, and
`src/data/local/library.ts` is git-ignored so it cannot be committed by accident.

## Layout

```
index.html
src/
  main.tsx              mount point
  App.tsx               screens, routing (?screen=lifetime, ?screen=calibration), state
  importing.ts          file parsing: spectrum, matrix, decay, or an explained refusal
  processing.ts         Savitzky-Golay, baseline, peak detection, normalisation
  analysis.ts           emission quantities, checks, Stokes helper
  absAnalysis.ts        absorption quantities, emission twin matching
  QyPanel.tsx           relative-method quantum yield
  EemView.tsx           excitation-emission map and slice reader
  lifetime.ts           exponential fitting
  LifetimeScreen.tsx    the lifetime screen
  calibration.ts        PLS-1, PCR, cross-validation
  CalibrationScreen.tsx the calibration screen
  ImportPanel.tsx       the import and preview panel
  CompoundReport.tsx    the printable report
  report.ts             report text
  history.ts            saved measurements in localStorage
  match.ts              similar-spectrum ranking
  style.css             the whole stylesheet
  data/
    bundle.ts           loads src/data/local/library.ts if you supplied one, else nothing
    absorption.ts       absorption record type and the (empty) list
    library.ts          emission record type and the (empty) list
    compounds.ts        joins the two into one record per compound
    wikipedia-profiles.ts the 260 Wikipedia descriptions, CC BY-SA 4.0
    profiles.ts         merges those with any descriptions you supply
    forensic.ts         fingerprint-note type and the (empty) list
    local/              where your spectra go; git-ignored
scripts/make-library.mjs validates a JSON library and writes src/data/local/library.ts
docs/DATA.md            the library schema, a worked example, and the rights question
METHODS.md              every computed quantity, its formula, its defaults and its sources
THIRD-PARTY.md          third-party code and the data that is deliberately absent
CITATION.cff            citation metadata
```

## Status

The arithmetic is checked against analytic cases with known answers; `METHODS.md` section 12
lists them and section 13 lists what the tool knowingly does not do. It is a research tool,
not a clinical one, and not a replacement for instrument software.
