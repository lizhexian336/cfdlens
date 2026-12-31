# CFDLens 0.4.1 Aero

**Compact view** brings conditions, lift and drag, findings and fields together. Use **Show check details** for individual values. **More** opens polars, engine analysis, comparisons, methods and the full layout.

[Live demo](https://lizhexian336.github.io/cfdlens/) · [Windows x64 ZIP](https://github.com/lizhexian336/cfdlens/releases/download/v0.4.1/CFDLens-Desktop-0.4.1-win-x64.zip) · [Release notes and checksums](https://github.com/lizhexian336/cfdlens/releases/tag/v0.4.1)

Review CFD histories and field data locally. Check signed drag components, inspect verified surfaces, and export engineering reports.

[简体中文](README.zh-CN.md) · [Desktop guide](desktop/START-AERO.md) · [Methods](docs/ARCHITECTURE.md) · [Limitations](docs/VALIDATION_LIMITS.md)

[Download the 61-second walkthrough](https://github.com/lizhexian336/cfdlens/raw/refs/heads/main/docs/CFDLens-Aero-tour-zh.mp4) · Chinese captions, no audio. Inspect T17 surfaces and cuts, then review a synthetic drag case and export the report.

[![T17 surface view](assets/aero-preview.png)](https://github.com/lizhexian336/cfdlens/raw/refs/heads/main/docs/CFDLens-Aero-tour-zh.mp4)

## Try the review workflow

Open index.html from the extracted repository. Explore the bundled aircraft in 3D post, then select Verify → Library. Search for FORCE-013-E-FAULT and replay a pressure and friction cancellation example.

The public suite contains 362 constructed cases and one published numerical reference. Private archives, operator histories and experimental measurements are excluded. Volumetric post-processing and duct analysis require compatible source data.

## Reproduce the public checks

    node tests/run.cjs
    node tests/flight.cjs
    node tools/verify.cjs --cases-only
    node tools/bundle.cjs CFDLens-Aero.html
    py -3.12 -B -X utf8 desktop/build.py . ../CFDLens-Aero-desktop

Use Node.js 24 for public checks. Windows builds require Python 3.12, .NET Framework and WebView2. The build fetches digest-pinned dependencies. The full private suite needs local evidence.

## User guide

# CFDLens

**CFDLens helps CFD engineers size a near-wall mesh before a run and investigate the result afterwards.** Review flow conditions, prism layers, force histories, equation residuals and selected fields on your own machine. The Windows app can open supported STAR-CCM+ archives directly.

Which number belongs in the first layer setting? In the [DLR-F6 worksheet](https://lizhexian336.github.io/cfdlens/?lang=en&page=mesh), the target cell-centre distance is about 1.216 μm. With a midpoint assumption, the full layer is 2.431 μm. Change the full height to 2 μm to predict Y⁺, then compare against a solved wall field when available.

**[Try the live demo](https://lizhexian336.github.io/cfdlens/)** · [简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md)

## Choose your starting point

| What you have | Where to start | What you can review |
| --- | --- | --- |
| Planning a mesh | [Mesh design](MESH.md#english-quick-start) | Estimate local shear, first-cell distance and boundary-layer thickness. Solve layer parameters and compare four plans. |
| No case yet | [Browser demo](https://lizhexian336.github.io/cfdlens/) | Explore 11 aircraft conditions and one fastback case. Three runs include 2D cuts and 3D surfaces. |
| Monitor CSV or full Desktop JSON report | [Web v0.4.1](https://github.com/lizhexian336/cfdlens/releases/tag/web-v0.4.1) | Recalculate force and residual windows. Compatible reports also include saved fields and 20 engineering checks. |
| STAR-CCM+ 2510 `.sim` | [Download Desktop v0.4.1 for Windows x64](https://github.com/lizhexian336/cfdlens/releases/download/v0.4.1/CFDLens-Desktop-0.4.1-win-x64.zip) | Read saved cases locally. Inspect force stability, residuals, mass balance and original field values on compatible external-flow cases. |
| OpenFOAM case directory | [Desktop import guide](#openfoam) | Inspect a static mesh, cut saved volume fields and review existing logs and force histories. |
| VTK / VTU volume mesh | [Desktop guide](desktop/Desktop.md) | Cut compatible cell fields and click a piece to inspect its original value. |

Both editions process your files locally. Review failed checks and missing evidence separately. Meeting a numerical threshold alone does not establish physical accuracy.

[Desktop guide](desktop/Desktop.md) · [Offline HTML](https://github.com/lizhexian336/cfdlens/releases/download/web-v0.4.1/CFDLens-Web-0.4.1.html) · [Methods](METHODS.md) · [Example data](DATA.md) · [All releases](https://github.com/lizhexian336/cfdlens/releases)

![CFDLens reviewing an aircraft half-model. Lift and drag have settled but all six residuals exceed the selected limit.](assets/review.png)

## In v0.4.1

- **Plan by wall region.** Reuse verified surface groups and override local length, wall shear or Y⁺ target while sharing the material state. Locate a solved Wall Y⁺ peak in each eligible group. The workflow supports automated core meshing with local prism controls. Generate the cells in your meshing software.

- **Plan the wall mesh.** With a 2 μm first height, a 2.65 mm total and a maximum growth of 1.2, the smallest count is 31. The adjusted geometric ratio is 1.196715. Inspect individual layers or export the calculation as CSV, JSON and self-contained HTML.
- **Read saved controls.** On Windows, choose **Analyze CFD case**. Inspect eligible STAR 2510 operation defaults and their record numbers. Geometric progression, hyperbolic stretching, surface and volume growth stay separate. Missing solved Wall Y⁺ stays missing.
- **Investigate anomalies.** A diagnostic finding links observations to the relevant steps, threshold, potential effects, ranked hypotheses and recheck instructions. In the transport example at 4°, lift and drag have settled while all six supplied equations exceed the limit in the last 50 steps.
- **Keep the workflow local.** Both editions run the same numerical checks without accounts, tokens or external language models. All transfers to meshing tools are manual. CFDLens leaves source files unchanged and never runs the solver.

![A local mesh design calculation with an editable prism stack.](assets/mesh-en.png)

## Try it in a minute

1. Start with the [live example](https://lizhexian336.github.io/cfdlens/) or download and extract the repository. Open [index.html](index.html) in a recent Edge or Chrome browser. If you have the single-file release, double-click `CFDLens-Web-0.4.1.html` instead. No package installation is required.
2. The first example is a computed transport half-model at Mach 0.20 and 4°. The lift and drag curves have flattened. **All six normalized equations still exceed the screening limit** in steps 311–360.
3. Click **Pressure peak**. Read Cp on face `421792` and note the neighboring volume cell `97938`. The two identifiers use different numbering systems.
4. Select **2D cut** and click the flow near the wing to read the original cell value. **Field CSV** saves the entire selected field or wall group, including values outside the color scale.
5. Open **Compare**. The difference in L/D between 5.90° and 6.00° is about 0.00734% relative to the 5.90° run. Their observed ranges overlap. Try **Mixed inputs** to see why changing both angle and speed prevents a single-variable comparison.

The **中文** button switches the interface without changing the case. Screenshots in this repository are from the running application.

## OpenFOAM

In Desktop, choose **OpenFOAM folder** and select the case root containing `system/controlDict`. To view a section, keep `constant/polyMesh` and at least one numeric time directory with saved fields such as `0.1/U` and `0.1/p`.

| What to inspect | Files to keep |
| --- | --- |
| Velocity, pressure and new sections | A complete static mesh and volume fields in ASCII format |
| Mesh quality and equation residuals | An existing `log.checkMesh` and a recognizable solver log |
| Lift and drag coefficient histories | Compatible `forceCoeffs` output under `postProcessing` |

**If you only have parallel partitions** such as `processor0` and `processor1`, reconstruct the complete mesh and the required time steps in OpenFOAM first. Convert binary mesh and field files to ASCII. The volume reader does not support moving meshes. Desktop reads existing results without starting a solver or running `checkMesh`.

**Tested in v0.2.0** — In a 128-cell channel startup case, the reader identified six time directories including the initial state. The saved cut contained kinematic pressure (p/ρ), all three velocity components and speed. OpenFOAM cases receive individual diagnostics.

## Bring your own data

Select **Open data** or drop one file onto the page. Start with the [aircraft CSV](examples/a40m20.csv) or the [fastback CSV](examples/car.csv).

| Input | What the viewer checks |
| --- | --- |
| Monitor CSV, up to 12 MiB | Step order, window length, CL and CD ranges, half-window drift and each supplied normalized residual |
| OpenFOAM solver or checkMesh log | Review source lines, segments, inner iterations and mesh warnings. UTF-8 or gzip up to 12 MiB after decompression. |
| Mesh worksheet JSON | Recalculate from entered values. Reopen a matching case separately to confirm native controls or solved fields. |
| CFDLens Desktop 0.4.1 full JSON or compatible FoamLab 0.10.0 report JSON, up to 96 MiB | Stored 2D cell cuts and 3D wall fields with internal digest and identity checks where available. Compatible force and residual histories are recalculated. |
| Built-in study | 11 aircraft conditions on one grid, one independent car example, three field records and two exact-grid difference maps |

Use this CSV header pattern. All monitoring data must be numeric. Replace the equation names with your own. Omit residual columns for a load-only review.

```csv
iteration,CL,CD,res:Continuity,res:X-momentum,res:Y-momentum
```

Each `res:` column must already use the intended normalization. Missing equations cannot be inferred from a CSV. Add signed CLp, CLf, CDp, CDf and CM columns if available. To read a saved SIM, use the desktop application. Arbitrary JSON and unrelated solver logs are rejected.

## What you can check

| Question | Where to look |
| --- | --- |
| Have the forces settled? | Compare full and last-50 histories. Read the CL and CD range and drift separately. |
| Where is the peak? | Rotate or pan a wall, choose **Max**, and export face ID, field value, polygon area and signed contribution where applicable. |
| Can I attribute the change to one setting? | Review 55 pairs. There are 36 angle pairs and three speed pairs. The other 16 change both controls. |
| Can another engineer follow the result? | Save the HTML review, original monitor CSV, field CSV or numerical review JSON. Keep the evidence with your case. |

![Comparing two closely spaced angles at the same Mach number.](assets/comparison.png)

### A second geometry

Select **V1 · Fastback**. The recorded loads still vary. Select the front wheel and **Drag per area** to isolate 320 faces. The integral covers only the selected group.

![Pressure coefficient on a simplified fastback.](assets/vehicle.png)

## Run the checks without a browser

The optional scripts use Node.js 24 and built-in modules. Run these commands from the extracted directory.

```sh
node tests/run.cjs
node cli.cjs examples/a40m20.csv
node tools/bundle.cjs CFDLens.html
```

The example command intentionally exits with code `2` because the saved equations miss the threshold. CLI output is JSON. Codes are `0` for supplied windows within limits, `1` for an input error, `2` for an exceeded limit and `3` for incomplete evidence or additional review. A missed limit takes precedence over missing data. The bundler writes a new file and refuses to overwrite an existing one.

## Scope and trust

CFDLens grew out of the FoamLab CFD Workbench project. The Desktop 0.4.1 download adds native archive extraction, new cuts, history and engineering checks. GPU jobs remain outside both releases.

The included calculations are simplified numerical studies. They have no matched wind-tunnel reference. Default limits describe one screening policy. Reading a file successfully or meeting these limits does not establish physical accuracy, mesh independence or design approval.

The page processes files locally. The exported HTML can include numerical histories, fields rendered as images and case data. Review files before sharing them. See [data handling](SECURITY.md).

The examples include numerical outputs from Simcenter STAR-CCM+. This project is independent of Siemens. No solver, vendor library or vendor license is included. No open-source license is granted with this release.
