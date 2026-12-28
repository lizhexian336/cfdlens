# CFDLens

**CFDLens is a local CFD results review tool for students and engineers.** It brings force histories, equation residuals and flow fields together so you can check whether a run has settled, locate anomalies on the mesh and decide which cases you can compare.

In the built-in transport half-model at 4° angle of attack, lift and drag have leveled off. Yet all six normalized residuals exceed the example’s screening limit at least once in the last 50 iterations. Select **Pressure peak** to locate the original face and adjacent cell, then export the readings and plots for a colleague to review offline.

**[Try the live demo](https://lizhexian336.github.io/cfdlens/)** · [简体中文](README.zh-CN.md) · [Changelog](CHANGELOG.md)

## Choose your starting point

| What you have | Where to start | What you can review |
| --- | --- | --- |
| No case yet | [Browser demo](https://lizhexian336.github.io/cfdlens/) | Explore 11 aircraft conditions and one fastback case. Three runs include 2D cuts and 3D surfaces. |
| Monitor CSV or full Desktop JSON report | [Web v0.2.0](https://github.com/lizhexian336/cfdlens/releases/tag/web-v0.2.0) | Recalculate force and residual windows. Compatible reports also include saved fields and 20 engineering checks. |
| STAR-CCM+ 2510 `.sim` | [Download Desktop v0.2.0 for Windows x64](https://github.com/lizhexian336/cfdlens/releases/download/v0.2.0/CFDLens-Desktop-0.2.0-win-x64.zip) | Read saved cases locally. Eligible external-flow records include a 200-point scorecard, individual checks and original field values. |
| OpenFOAM case directory | [Desktop import guide](#openfoam) | Inspect a static mesh, cut saved volume fields and review existing logs and force histories. |
| VTK / VTU volume mesh | [Desktop guide](desktop/Desktop.md) | Cut compatible cell fields and click a piece to inspect its original value. |

Both editions process your files locally. The score helps prioritize further checks. It cannot establish simulation accuracy on its own.

[Desktop guide](desktop/Desktop.md) · [Offline HTML](https://github.com/lizhexian336/cfdlens/releases/download/web-v0.2.0/CFDLens-Web-0.2.0.html) · [Methods](METHODS.md) · [Example data](DATA.md) · [All releases](https://github.com/lizhexian336/cfdlens/releases)

![CFDLens reviewing an aircraft half-model. Lift and drag have settled but all six residuals exceed the selected limit.](assets/review.png)

## Try it in a minute

1. Start with the [live example](https://lizhexian336.github.io/cfdlens/) or download and extract the repository. Open [index.html](index.html) in a recent Edge or Chrome browser. If you have the single-file release, double-click `CFDLens-Web-0.2.0.html` instead. No package installation is required.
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

**Tested in v0.2.0** — In a 128-cell channel startup case, the reader identified six time directories including the initial state. The saved cut contained kinematic pressure (p/ρ), all three velocity components and speed. OpenFOAM cases receive individual diagnostics. The 200-point external-flow score is reserved for eligible STAR-CCM+ cases.

## Bring your own data

Select **Open data** or drop one file onto the page. Start with the [aircraft CSV](examples/a40m20.csv) or the [fastback CSV](examples/car.csv).

| Input | What the viewer checks |
| --- | --- |
| Monitor CSV, up to 12 MiB | Step order, window length, CL and CD ranges, half-window drift and each supplied normalized residual |
| CFDLens Desktop 0.2.0 full JSON or compatible FoamLab 0.10.0 report JSON, up to 96 MiB | Stored 2D cell cuts and 3D wall fields with internal digest and identity checks where available. Compatible force and residual histories are recalculated. |
| Built-in study | 11 aircraft conditions on one grid, one independent car example, three field records and two exact-grid difference maps |

Use this CSV header pattern. All monitoring data must be numeric. Replace the equation names with your own. Omit residual columns for a load-only review.

```csv
iteration,CL,CD,res:Continuity,res:X-momentum,res:Y-momentum
```

Each `res:` column must already use the intended normalization. Missing equations cannot be inferred from a CSV. A generic solver log, arbitrary JSON and native `.sim` files are outside this release's input contract.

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
node tests/check.cjs
node cli.cjs examples/a40m20.csv
node tools/bundle.cjs CFDLens.html
```

The example command intentionally exits with code `2` because the saved equations miss the threshold. CLI output is JSON. Codes are `0` for supplied windows within limits, `1` for an input error, `2` for an exceeded limit and `3` for incomplete evidence. A missed limit takes precedence over missing data. The bundler writes a new file and refuses to overwrite an existing one.

## Scope and trust

CFDLens grew out of the FoamLab CFD Workbench project. The Desktop 0.2.0 download adds native archive extraction, new cuts, history and engineering checks. GPU jobs remain outside both releases.

The included calculations are simplified numerical studies. They have no matched wind-tunnel reference. Default limits describe one screening policy. Reading a file successfully or meeting these limits does not establish physical accuracy, mesh independence or design approval.

The page processes files locally. The exported HTML can include numerical histories, fields rendered as images and case data. Review files before sharing them. See [data handling](SECURITY.md).

The examples include numerical outputs from Simcenter STAR-CCM+. This project is independent of Siemens. No solver, vendor library or vendor license is included. No open-source license is granted with this release.
