# Methods

Every quantity the app computes, the formula it uses, the defaults it starts with, and where
the numbers it shows come from. Written for a reader who wants to check the arithmetic rather
than trust the screen.

The code that implements each section is named so the two can be read side by side:

| Area | File |
| --- | --- |
| Import and parsing | `src/importing.ts` |
| Smoothing, baseline, peak detection | `src/processing.ts` |
| Steady-state emission quantities, checks | `src/analysis.ts` |
| Absorption quantities | `src/absAnalysis.ts` |
| Quantum yield | `src/QyPanel.tsx` |
| Excitation-emission maps | `src/EemView.tsx` |
| Lifetime fitting | `src/lifetime.ts`, `src/LifetimeScreen.tsx` |
| Multivariate calibration | `src/calibration.ts`, `src/CalibrationScreen.tsx` |
| Library data | `src/data/*.ts` |

Nothing in the app is fitted to a reference spectrum, and no result is compared against a
stored "expected" value. Every number is computed from the trace on screen.

---

## 1. The library

> **What this repository ships.** The code only. The library described in this section is
> not included: the spectra, the compound descriptions and the fingerprint notes belong to
> the databases and encyclopaedia they were read from, and their terms do not allow this
> repository to redistribute them. The counts below describe the library the hosted build
> was checked against. In a fresh clone the library is empty, and every quantity in
> sections 4 to 8 that reads a library value stays blank until you supply your own data
> (schema and loader: `docs/DATA.md`). Nothing in the arithmetic changes.

Three data files, joined at build time into one list of compounds.

**Absorption — `src/data/absorption.ts`, 339 records.** Measured absorption spectra from the
PhotochemCAD 3 common-compounds database (Taniguchi & Lindsey, *Photochem. Photobiol.* 2018),
photochemcad.com. Values are **molar absorptivity** (ε, M⁻¹ cm⁻¹), resampled to a 1 nm grid and
rounded to the nearest whole unit. The file holds ε, not absorbance: there is no blank, no
bandpass, no concentration and no path length, so the app never computes an absorbance-based
quantum yield from this side and never applies a slit correction to it.

**Emission — `src/data/library.ts`, 268 records.** 149 from PhotochemCAD 3 (photochemcad.com)
and 119 from PhotochemCAD 2.1a as mirrored by the Oregon Medical Laser Center. Values are
instrument-corrected emission counts, or relative intensity where the source gives no counts.
265 of the 268 carry a quantum yield from their source. Each record keeps the conditions its
source page states — solvent, instrument, bandpass, step, integration time, date — and lists
whatever the source does not state in `missing`, which the interface prints as "not available"
rather than leaving a blank.

**Compounds — `src/data/compounds.ts`, 393 entries.** One record per compound, holding whichever
of the two spectra exist: 214 have both, 339 have absorption, 268 have emission. The join key is
the `compound` field of an emission record, not its display name, so two entries of the same dye
in different solvents resolve to one compound. When only one side exists, the app says so and
computes no Stokes shift.

**Descriptions — `src/data/profiles.ts`, 260 entries.** Taken from the Wikipedia article named on
each entry and read on 14 December 2026. Where the article covers a parent compound rather than
the exact substance, the entry says so. Compounds without a sourced description show none.

**Fingerprint notes — `src/data/forensic.ts`, 3 entries.** Kept only where a source read for this
build names the compound itself; the source and URL travel with each note.

Every record keeps `page` (the source page it came from) and `dataFile` (the file it was read
from), both shown as a link in the interface.

---

## 2. Importing a file

`importText(text, fileName)` returns one of four things: a two-column spectrum, a matrix, a
decay, or an error with a sentence explaining what is wrong. It never guesses silently.

**Separator.** Tab, semicolon, comma, pipe, or runs of spaces. The choice is the one that gives
the most consistent column count across the longest block of lines, weighted by how many of the
cells parse as numbers.

**Decimal commas.** A cell like `400,0` or `1.200,5` is a decimal comma; a cell with exactly
three digits after a comma (`1,200`) is a thousands separator. Decimal commas are adopted when
more than three such cells appear, no cell contradicts them with a thousands separator, and
they make up at least half the numeric cells. A file that mixes separators inside one line
(`500,1200;900`) is refused rather than read with the wrong column.

**Header and preamble.** Lines before the longest uniform block are treated as a header and
skipped; the preview reports how many. A file whose table breaks in the middle (a row of text
between the numbers) is refused, because reading only one side of the break would drop rows
without saying so.

**Which column is which.** With more than two columns, the pair is chosen by behaviour: the
wavelength column must increase strictly and lie inside 150–2500 nm. The intensity column is
the other one with the most numeric cells. With two columns the same test decides the order.

**Matrices.** Four or more columns with a numeric first row read as an excitation-emission
matrix: excitation across the top row, emission down the first column. Both axes are sorted
ascending if the file has them out of order, and the preview says so. A matrix whose header
does not carry a wavelength for every column is refused with the counts named.

**Decays.** A first column that increases, is not a wavelength range, and is followed by counts
that fall below half their peak, reads as a decay for the lifetime screen. The time unit is
taken from the file header when one is written there (`ns`, `ps`, `µs`, `ms`, `channels`), and
the screen says when no unit was stated.

---

## 3. Pre-processing

Applied to a trace before any number is measured. The raw trace is kept in memory, and the
chart can draw it behind the processed one.

### 3.1 Savitzky–Golay smoothing

Weights for a window of `m = 2h + 1` points and a polynomial of order `p` are the row of the
pseudo-inverse of the Vandermonde matrix `A` that corresponds to the centre point:

```
A[k][i] = (k − h)^i,  k = 0 … m−1,  i = 0 … p
c = e₀ᵀ (AᵀA)⁻¹ Aᵀ          →  ŷ_centre = Σ_k c[k] · y[k]
```

solved as `(AᵀA) z = e₀` and then `c[k] = Σ_i z[i] · (k − h)^i`.

Check: window 5, order 2 gives `[−3, 12, 17, 12, −3] / 35`, window 7, order 2 gives
`[−2, 3, 6, 7, 6, 3, −2] / 21`, and smoothing a quadratic returns it unchanged. The solver is
covered by a unit check in section 12.

Controls: window 5 to 31 points (odd), order 1 to 4.
Default: **window 7 for a trace longer than 200 points, otherwise 5; order 2**, smoothing on.

### 3.2 Baseline

A polynomial of the chosen order (1 to 4) fitted through two anchor regions the user types,
by ordinary least squares. Defaults: the left anchor runs from 2% to 10% of the scan span and
the right anchor from 90% to 98%, both in wavelength.

The baseline is drawn on the chart and is **not** subtracted from the curve the user sees; it is
subtracted inside the measurements below, each of which says so.

### 3.3 Peak detection

A point is a peak when it is higher than both neighbours and stands at least the threshold
above the higher of the two neighbouring valleys (prominence). Threshold: 1 to 30% of the
intensity range, default 5%. Used for the peak list and for the "more than one band" check; the
reported λmax is always the global maximum, not a detected peak.

### 3.4 Normalisation

`As exported`, or `To the maximum` (divide by the largest value, after smoothing and baseline).
Normalised traces report intensities and areas in **relative** units, and the interface says so
wherever the unit is printed.

---

## 4. Steady-state emission quantities

Computed by `analyze()` on the processed trace.

Let `y[i]` be the intensity at wavelength `λ[i] = start + i · step`, `n` the number of points.

**Baseline under the band.** The quiet stretches on each side of the peak (at least 8% of the
scan away from it, and below 5% of the peak height) are summarised by their **median**, and the
two medians are joined by a straight line `b(λ)`. Medians rather than a least-squares fit, so one
noisy end cannot tilt the whole baseline. If only one side is quiet, that level is used; if
neither is, the lowest point of the scan is used and the result is marked "baseline uncertain".

**Peak wavelength (λmax).** Index of the maximum of the smoothed trace, refined by a parabola
through the point and its two neighbours:

```
δ = ½ (y[i−1] − y[i+1]) / (y[i−1] − 2y[i] + y[i+1]),   λmax = λ[i] + δ·step
```

δ is clamped to ±0.5 step. Uncertainty: `√((step/2)² + (bandpass/2)²)`, i.e. half a sampling
step combined in quadrature with half the bandpass the source records. With no bandpass stated,
the uncertainty is half a step and the interface says the bandpass is not recorded.

**Peak height.** `y[peak] − b(λmax)`, measured on the smoothed trace against the baseline.

**FWHM.** The two crossings of `b(λmax) + height/2`, each interpolated linearly between the
samples that straddle it. If the band does not come back down inside the scan, FWHM is reported
as "cut off by the scan range" and no width is printed. Uncertainty: one sampling step.

**Integrated area.** Trapezoid rule on the baseline-subtracted trace, restricted to the interval
between the two half-maximum crossings, so a second band or a lamp line cannot land in the area:

```
A = Σ ( (ŷ[i−1] + ŷ[i]) / 2 ) · (λ[i] − λ[i−1]),   ŷ = y − b
```

Uncertainty: `|noise_level · (λ_right − λ_left)|`, where `noise_level` is the MAD-based standard
deviation of the quiet stretches. Reported in counts·nm, or relative·nm after normalisation.
When the width is cut off, area and centroid are reported as not usable rather than guessed.

**Centroid.** Intensity-weighted mean wavelength over the same interval:

```
λ̄ = Σ (slice · λ_mid) / Σ slice
```

Uncertainty: half a sampling step.

**Noise and signal-to-noise.** `σ = 1.4826 · median(|r − median(r)|)` over the residuals
`r = y − smoothed` outside the band (a robust estimate that one spike cannot inflate), and
`SNR = height / σ`.

**Secondary bands.** Local maxima at least 10% of the main peak's height, outside the main band,
with their prominence against the valley between them.

**Stokes shift (within the emission side).** `λmax − excitation` in nm and `10⁷/exc − 10⁷/λmax`
in cm⁻¹, using the excitation wavelength the user types. When no excitation is typed, the field
says so instead of showing a number.

---

## 5. The five checks

Rule-based, not statistical. Each one is a statement about the file, printed with the number that
triggered it:

1. **Peak clipped or saturated** — three or more points in a row at exactly the maximum value.
2. **Peak at the edge of the scan** — λmax within 3% of the scan span from either end.
3. **More than one band** — a secondary maximum of at least 10% of the main height.
4. **Scattering or a sloping baseline** — a band that is still above 10% of its height at either
   end of the scan, or a baseline tilt of more than 5% of the peak height.
5. **Very low signal-to-noise** — SNR below 20.

The checks never accept or reject a measurement. They are shown with the finding that triggered
them and, where the source supports one, a reading of what to do next.

---

## 6. Absorption side

`analyzeAbsorption()` works on the same trace logic but on molar absorptivity.

- **Absorption maximum**: the same parabolic refinement, reported with half a step of uncertainty.
- **Molar absorptivity at the peak**: the value at the maximum, in M⁻¹ cm⁻¹ as the source states it.
- **Band width**: FWHM by the same half-maximum crossing rule.
- **Drift**: the slope of a straight line through the quiet stretches at the edges, over the span
  between them, reported as a fraction of the peak.
- **Stated maximum**: the peak the source page states, shown separately and labelled "as published".
  The app never overwrites it with the measured value, and never uses it in a calculation.

---

## 7. Stokes shift between absorption and emission

One helper, `stokesOf(absorptionPeak, emissionPeak)`, used by the compound header, the absorption
card and the report, so one screen cannot show two values:

```
Δλ = λ_em − λ_abs            (nm, both peaks rounded to 0.1 nm first)
Δν = 10⁷/λ_abs − 10⁷/λ_em    (cm⁻¹, rounded to 0.1)
```

Both peaks are the ones measured on the page from the two traces, not the values the source
files state. The uncertainty is the two peak uncertainties added. When the absorption and
emission traces were not recorded under the same conditions (solvent, instrument or date
differ), the result says so and the shift is labelled approximate. If the emission peak is not
above the absorption peak, no shift is reported.

---

## 8. Quantum yield, relative method

`relativeQuantumYield()` implements the standard comparative method:

```
Φ_x = Φ_st · (I_x / I_st) · (A_st / A_x) · (n_x² / n_st²)
```

- `I` is the integrated emission intensity over the band, from the area above.
- `A` is the absorbance at the excitation wavelength, typed by the user for both sample and
  standard (the library holds molar absorptivity, not absorbance, so this cannot be taken from it).
- `n` is the refractive index of each solvent; the app carries a small table of common solvents
  and asks the user to type the value when its solvent is not in it.

The standard is chosen from the library entries that carry a recorded quantum yield. (Library data, so absent in a fresh clone.) If any input
is missing the panel lists exactly which ones and shows no number. The result is labelled as
computed by the relative method, with the standard and its recorded yield named beside it.

---

## 9. Excitation-emission maps

A matrix `Z[em][ex]` from the import step. The app draws a filled colour map and a 3D surface,
marks the excitation = emission line (first-order scatter), and reports:

- the ranges of both axes and the brightest cell with its excitation and emission pair;
- a warning when the brightest cells sit on the excitation = emission line;
- a slice reader: one excitation row read as a spectrum, with its emission maximum and, when the
  row has enough points, FWHM and centroid by the same rules as section 4. A row too coarse for a
  width says so and reports only the peak.

---

## 10. Lifetime fits

A tail fit of one to three exponentials with a constant background:

```
y(t) = Σ_i A_i · exp(−t / τ_i) + c
```

**Fit window.** Starts where the decay has fallen to a chosen percentage of its peak (default
80%), and runs to the end of the file.

**Solving.** For any set of lifetimes the amplitudes and the background are linear, so they are
solved exactly by weighted least squares at every trial:

```
minimise χ² = Σ w_k (y_k − ŷ_k)²,   w_k = 1 / max(y_k, 1)  (Poisson),  or 1 (unweighted)
```

The lifetimes themselves are found by a Nelder–Mead search in log τ, started from every
combination of seven fractions of the fit span (three starts for one exponential, twenty-one for
two, thirty-five for three), with τ bounded to span/400 … span×6. Amplitudes below −2% of the
peak and a negative background are rejected during the search.

**Reported.** Each τ with its amplitude and its share of the total amplitude; the
intensity-weighted mean lifetime

```
τ̄ = Σ A_i τ_i² / Σ A_i τ_i
```

χ², the reduced χ² with `dof = N − (2k + 1)` for `k` exponentials plus a background, the number
of points fitted, the fit start, the background, and the total counts in the window.

**Uncertainties.** From the curvature of χ² at the minimum: the Hessian in log τ is built by
central differences and inverted, giving `σ_log τ = √(2 H⁻¹)` and `σ_τ = τ · σ_log τ`; if the
lifetimes are too strongly coupled for the matrix to invert, the curvature of each on its own is
used and the interface says the uncertainty is not separable. Amplitude errors come from the
linear covariance `(AᵀWA)⁻¹ · χ²_red`, scaled back to counts.

**Refusals.** Fewer than eight points; counts that do not fall by 15% from their peak; a fit
window too short for the number of exponentials requested.

**Stated limits.** A tail fit ignores the instrument response, so a lifetime shorter than the
response width cannot be trusted even when the fit converges. A component whose uncertainty is
more than half its own value is reported as not separable. A negative amplitude is described as a
correction term rather than a species. If the time axis is in channels, the screen says a lifetime
in channels is not a time until the nanoseconds per channel are known.

---

## 11. Multivariate calibration

**Input.** One row per sample: a label, a reference value, then the intensity at each wavelength,
with the wavelengths across the first row. Rows are mean-centred, and so is the reference vector.

**PLS-1 (NIPALS, with deflation).** For each component:

```
w = Xᵀy / ‖Xᵀy‖
t = X w
p = Xᵀt / (tᵀt)
q = yᵀt / (tᵀt)
X ← X − t pᵀ,   y ← y − t q
```

The regression vector after `k` components is `b = W (PᵀW)⁻¹ q`, and a prediction is
`ŷ = ȳ + (x − x̄)ᵀ b`.

**PCR.** Principal components of `X` by the same NIPALS iteration without the `y` step, then
ordinary least squares of `y` on the scores; the loadings map the result back to the original
wavelengths.

**Choosing the number of components.** Leave-one-out cross-validation: each sample is predicted
by a model built without it, for every component count from 1 to `min(samples − 2, wavelengths,
10)`. The count with the lowest cross-validated error is used, unless the user sets one by hand.

**Reported.** R² (`1 − SS_res / SS_tot`), RMSEC (`√(Σr²/N)`), RMSECV, the per-sample table of
reference, prediction and residual, the predicted-against-reference plot with the identity line,
and the cross-validated error against component count with the chosen count marked. A prediction
of a new sample is `ŷ` from the fitted vector.

**Stated limits.** Fewer than eight samples is called a rough guide rather than a validated
method; a component count that is still falling at the ceiling is described as a limit rather
than a minimum; low R² is called out.

---

## 12. Validation performed

Run against analytic cases with known answers, on the code in this repository:

| Case | Expected | Result |
| --- | --- | --- |
| Savitzky–Golay (5, 2) | [−3, 12, 17, 12, −3]/35 | matches to 5.6 × 10⁻¹⁷ |
| Savitzky–Golay (7, 2) | [−2, 3, 6, 7, 6, 3, −2]/21 | matches exactly |
| Smoothing a quadratic, window 7 order 2 | unchanged | max interior error 1.1 × 10⁻¹³ |
| Gaussian σ = 4, 8, 15 nm | FWHM = 2√(2 ln 2)·σ | within 0.01 nm; centroid exact |
| Lorentzian γ = 5, 12, 30 nm | FWHM = 2γ | within 2% (see limitations); centroid exact |
| Quantum yield, worked example | 0.2750 | 0.2750 |
| Quantum yield, second example | 3.4979 | 3.4979 |
| PLS-1 on y = 2x + 1 | slope 2, intercept 1 | 2.0000, 1.0000 |
| Two-exponential decay 2.2 / 6.5 ns with noise | 2.2, 6.5 ns | 2.224 ± 0.049, 6.864 ± 0.482 ns |
| One exponential on the same data | — | reduced χ² 6.0, flagged |
| Decay with a 900-count background, fitted without one | biased | τ 8.0 ns, reduced χ² 139, flagged |

---

## 13. Known limitations

- **Lorentzian widths.** FWHM is measured on the baseline-corrected band, and a heavy-tailed
  band's own tails are read as part of the baseline. For Gaussian-like emission bands the error is
  under 0.1%; for a Lorentzian it reaches about 2% (23.58 nm measured against 24.00 nm at γ = 12).
  The convention is the standard one and is left alone rather than biased for the common case.
- **Tail fits without an instrument response.** Lifetimes shorter than the response width, or two
  lifetimes within a factor of about two of each other, are not reliably separable from a tail
  fit alone.
- **No slit correction on absorption.** The library holds molar absorptivity, so the absorption
  side has no bandpass to correct with. The emission side applies a slit correction only when the
  source states a bandpass and the measured width is larger than it.
- **Absorbance is typed, not measured.** The quantum-yield panel cannot read absorbance from the
  library, because the library holds molar absorptivity.
- **Calibration takes a pasted table.** There is no multi-file import on the calibration screen yet.
- **Empty library by default.** A fresh clone carries no spectra, so the compound picker, the
  library standard in the quantum-yield panel and the similar-spectrum ranking have nothing to
  read until you supply data. The import path, the arithmetic and the reports work regardless.
