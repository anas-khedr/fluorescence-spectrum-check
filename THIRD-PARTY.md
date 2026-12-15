# Third-party code and data

Two different things could ship here, with two different sets of terms: the **code** (React
and the build tools, all permissively licensed) and the **data** (which is not in this
repository at all).

Nothing in this file is legal advice. It records what each item is, where it came from, and
what its source actually says about reuse, with the URLs those statements were read at.

---

## 1. Code dependencies

| Package | Version | Licence | Source |
| --- | --- | --- | --- |
| react | ^18.3.1 | MIT | https://github.com/facebook/react |
| react-dom | ^18.3.1 | MIT | https://github.com/facebook/react |
| vite | ^5.4.0 | MIT | https://github.com/vitejs/vite |
| @vitejs/plugin-react | ^4.3.1 | MIT | https://github.com/vitejs/vite-plugin-react |
| typescript | ^5.5.3 | Apache-2.0 | https://github.com/microsoft/TypeScript |
| @types/react | ^18.3.3 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |
| @types/react-dom | ^18.3.0 | MIT | https://github.com/DefinitelyTyped/DefinitelyTyped |

No fonts, icons or images are bundled: the interface uses system fonts and unicode glyphs.

## 2. Data

Two things could ship as data. One does.

**Included: compound descriptions.** `src/data/wikipedia-profiles.ts` holds 260 short
descriptions taken from Wikipedia, each entry carrying the article URL it came from. Wikipedia
text is CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/, so that file is under
CC BY-SA 4.0 and not under the Apache License: reuse needs attribution to Wikipedia and
share-alike on the text. The interface links the article and names the licence beside each
description.

**Not included: spectra and fingerprint notes.** The hosted build also displayed absorption
and emission spectra and three notes on latent-fingerprint work. None of that is in this tree,
and the Apache licence over the code does not extend to it.

What the hosted build contained, and what each source says, as read on 15 December 2026:

### PhotochemCAD spectra (absorption and emission)

- **Source:** https://photochemcad.com, and its per-compound pages such as
  https://www.photochemcad.com/databases/common-compounds
- **Reference:** Taniguchi, M.; Lindsey, J. S. "Database of Absorption and Fluorescence
  Spectra of >300 Common Compounds for Use in PhotochemCAD." *Photochem. Photobiol.* **2018**,
  94, 290–327. https://doi.org/10.1111/php.12860
- **Terms as published:** none that grant redistribution. photochemcad.com has no terms,
  licence, copyright or privacy page (all such paths return 404), and the only licence-like
  text is a warranty disclaimer under the heading "License Agreement" on
  https://photochemcad.com/download, with no permission clause and no named copyright holder.
  The downloadable program archive contains no LICENSE, README or NOTICE file.
- **Consequence:** the spectra are not redistributed here.

### Oregon Medical Laser Center mirror (PhotochemCAD 2.1a data)

- **Source:** https://omlc.org/spectra/PhotochemCAD/index.html
- **Terms as published:** none for the spectra. The site carries a general copyright notice
  ("Copyright 2018 Scott Prahl & Steve Jacques") and no licence or terms page.
- **Consequence:** the mirror grants nothing either, so nothing from it is redistributed here.

### Compound descriptions

- **Source:** Wikipedia, one article per compound, URL recorded on each entry.
- **Licence:** CC BY-SA 4.0, https://creativecommons.org/licenses/by-sa/4.0/. Reuse needs
  attribution to Wikipedia and share-alike on the adapted text.
- **Consequence:** not included. If you add descriptions of your own from Wikipedia, the
  attribution and share-alike terms travel with that text, not with this licence.

### Fingerprint notes

- **Sources:** a review article in PubMed Central
  (https://pmc.ncbi.nlm.nih.gov/articles/PMC7680903/) and a PhD thesis
  (https://opus.lib.uts.edu.au/bitstream/10453/24092/2/02whole.pdf).
- **Terms:** PubMed Central articles vary between CC BY and more restrictive publisher terms;
  the article's own statement governs. The thesis is an institutional deposit; assume all
  rights reserved unless its page says otherwise.
- **Consequence:** not included.

## 3. If you add data of your own

`src/data/local/library.ts` is git-ignored so that a local library cannot be committed by
accident. Whatever you put there is governed by the terms of its source, and the app shows
the `dataset` and `page` you give each record so a reader can follow it back. See
`docs/DATA.md`.
