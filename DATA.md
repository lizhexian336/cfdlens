# Example data

The viewer contains derived numerical records from two simplified external-flow exercises computed with Simcenter STAR-CCM+ 2510. FoamLab CFD Workbench 0.10.0 exported the selected histories and fields. The examples were prepared for teaching and software checks. They do not describe certified aircraft or vehicle performance.

## Included records

| Example | Flow condition | Mesh | Saved step | Archived geometry |
| --- | --- | ---: | ---: | --- |
| T17, 4° | Mach 0.20 | 403,945 cells | 360 | 24,418 wall faces and 11,042 cut pieces |
| T17, 6° | Mach 0.20 | 403,945 cells | 360 | 24,418 wall faces and 11,042 cut pieces |
| V1 fastback | 25 m/s | 287,304 cells | 240 | 5,776 wall faces and 3,924 cut pieces |
| Nine other T17 points | Angle or speed sweep | 403,945 cells | 360 | Monitor and summary data only |

The aircraft is an idealized symmetric half-model with an unpowered external-flow approximation. The Mach 0.20 sweep contains 0°, 2°, 4°, 5°, 5.5°, 5.9°, 6°, 6.5° and 8°. Mach 0.15 and 0.25 add two points at 4°. The car is a different simplified geometry, with independent front and rear wheel groups. These examples have no matched wind-tunnel validation. No grid convergence study is included.

The selected plane, wall topology and scalar values come from the saved fields. The viewer carries actual shape and flow data for the illustrated records. It does not include native solver archives, scene files, photographs, original workstation paths, CRM data, installation keys or vendor binaries.

## How to reproduce a check

1. Run `node tests/check.cjs` from the extracted repository. This checks the supplied numerical records and deliberate invalid inputs.
2. Open the aircraft 4° example. The last 50 means are CL 0.5513067257 and CD 0.0575657490. Six normalized residual peaks exceed 0.001.
3. Select **Pressure peak**. Cp is approximately 1.449205 at face 421792. The adjacent volume index is 97938. All 11 aircraft records identify this same face. The cause remains unresolved.
4. For the 4° case select **3D wall → Lift per area → Field CSV** and sum `signed_force_N`. The saved-step half-model lift is approximately 280,203.55693 N. This last-state integral and the monitor window mean have different time definitions.
5. Switch to the car. On the front wheel the saved lift and drag projections sum to approximately 5.223980 N and 23.683528 N. There are 320 faces in the group.

## File layout and reproducibility

`samples.js` assigns a single data object so the local page can work without a server. Each study entry contains the coefficient and normalized residual arrays. The web app loads each field from a separate local script on demand. The single-file release embeds all six scripts. Field payloads are UTF-8 JSON compressed with zlib, base64-encoded and accompanied by an uncompressed byte count and SHA-256 digest. Use `CFDInput.sample(record, 'wall')` or `CFDInput.sample(record, 'cut')` from the loaded page to decode a supplied record. Coordinates use meters. Lift and drag densities use N/m².

The provided CSV files and the browser export preserve the same floating-point values. Text formatting of trailing zeros and exponents can differ. Rebuilding the single-file viewer reproduces the browser package. The supplied data are sufficient to check the displayed numbers and field sums. Reproducing the underlying flow calculation requires additional geometry, meshing and solver inputs outside this release.

## 中文要点

示例保留简化运输机半模与溜背车的原始数值、部分网格几何和选定物理量。可以复算曲线、积分和同网格差值。包内没有原始商业求解器存档、用户历史工程、实机照片或授权密钥。它支持复核已给出的结果，无法在无原始前处理与求解输入的情况下重建计算。
