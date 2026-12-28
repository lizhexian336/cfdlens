# Release notes

## 0.1.0-preview.1

First technical preview of the independent CFDLens browser viewer.

- English and Simplified Chinese interfaces with a shared evidence model.
- A computed transport sweep and a separate fastback example, including cases that miss the screening thresholds.
- Local monitor CSV import and a command-line window checker.
- Compatible FoamLab 0.10.0 report imports, immutable example records on disk and field digest checks.
- Signed per-face load integration, wall groups, original cell picking, archived 2D cuts and 3D force surfaces.
- An angle and speed comparison with mixed-input rejection and paired difference maps at 4° and 6°.
- Offline HTML review, monitor CSV, field CSV and a review JSON summary.

### Limits

The browser version depends on modern JavaScript, Web Crypto and DecompressionStream for compressed fields. Validation was performed on Windows with Microsoft Edge. Other browser and OS combinations may behave differently. The optional command-line checks were tested with Node.js 24.

The reviewer opens a stored plane and selected fields. It does not open native solver archives, solve new conditions, recover missing monitors or perform general cross-grid mapping. The desktop FoamLab version and the CFDLens version use separate numbering.


