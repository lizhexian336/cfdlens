## 0.4.1 Aero

- Six primary workspaces keep the case, force coefficients and field visible together. More opens comparisons, engine analysis, methods and the full layout.
- Review raw observations and individual thresholds on demand. The same engineering rules and exports apply in both layouts.
- Compact navigation wraps on phones. Gas constants remain editable in Mesh design.

## 0.4.0 Aero

- Added evidence-based monitor qualification for empty continua and identical duplicate projections, immutable local extensions and read-only large-field processing.
- Added verified 3D fields, mesh queries and fluid trajectories, matched pressure stations and aerodynamic polars.
- Added connected duct sections, isolated rotor review and offline Word, PDF, HTML and project export.
- See [the methods](docs/ARCHITECTURE.md) and [limits](docs/VALIDATION_LIMITS.md).

---

# Release notes

## Web and Desktop 0.3.0-r2

- Recover eligible STAR 2510 histories through a single confirmed `LatestMeshProxyRepresentation` link, including supported Chinese parameter references. Separate missing, excluded, unresolved and unpaired histories. Reopen previously excluded native records without overwriting them.
- Inspect synchronized lift, drag, pitch and drag components by iteration. Verify report projections, residual factors, identities and samples independently of the surface viewer. See [STAR monitors](STAR-MONITORS.md).

- Connect measured or explicitly reconstructed Y⁺ to the existing mesh worksheet. Screen by wall group, distinguish connected patches from isolated points and mark their boundary on the saved 3D wall.
- Preserve the nominal height for a controlled comparison. Show height, count and rate constraints on local trials. Withhold unverified designs. Export a per-face CSV, JSON and a calculation report.
- Reopen eligible previous desktop histories as separate verified supplements. Unavailable or ambiguous evidence stays missing.
- Import a generic SI wall table from other solvers. See [wall feedback](WALL-FEEDBACK.md).

## Web and Desktop 0.3.0

- Added offline flow-state calculations, first-cell sizing, geometric inversion, four-plan comparison and six linked plots. Layer CSV, reusable JSON and HTML reports share the same SI results.
- Linked eligible STAR 2510 mesh defaults to the current case and selected solved Wall Y⁺ distribution. Stored controls and measured wall fields are labeled separately.
- Added local diagnosis with step and face references, hypotheses, recommended checks and verification steps. Read OpenFOAM logs, signed force components and selected STAR solver packages.
- Kept local history and existing engineering checks. The Windows app binds full exports to a matching diagnostic receipt.

## Web and Desktop 0.2.1

Engineering review now presents individual findings and missing evidence. Previous reports remain readable. Historical source records are preserved.

## Web 0.2.0

Desktop download links, on-demand field loading, archived engineering checks, and a self-contained offline HTML file.

## Desktop 0.2.0

Windows x64 desktop reader, local history, batch intake, engineering screening, section extraction and portable distribution. See [desktop notes](desktop/Release.md).

## CFDLens 0.1.0

[Open the live demo](https://cfdlens.lizhexian336.chatgpt.site/) · [中文在线体验](https://cfdlens.lizhexian336.chatgpt.site/?lang=zh)

**Start with CFDLens-0.1.0.html** in the assets below. Save it and open it in a recent Edge or Chrome browser. No installation or solver is required.

- Explore 11 transport half-model runs and a separate fastback example.
- Review force stability and normalized residuals, inspect saved 2D cuts and 3D wall values, and compare matched cases.
- Open your own monitor CSV or compatible FoamLab 0.10.0 report. Export a standalone HTML review or numerical data.

The first example deliberately shows why steady loads alone cannot establish convergence. The defaults are screening criteria for engineering review. Native SIM import, new CFD solves and design approval are outside this browser release.

**中文使用方法**　点击下方 CFDLens-0.1.0.html 下载离线版，双击后在右上角选择中文。也可以直接打开上方在线演示。输入文件由浏览器在本地处理。

The checksums cover the two manually built assets. GitHub also provides its own source archives.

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
