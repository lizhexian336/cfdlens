# How the checks work

[Overview](README.md) · [中文入口](README.zh-CN.md) · [Data notes](DATA.md)

The defaults are explicit screening choices for steady external-flow examples. Confirm the force axes, area, dynamic pressure, wall selection, model and residual normalization before applying them to another case. A valid input can still describe an unsuitable calculation.

## Evidence and diagnosis

The local diagnosis is deterministic. No API call, model key or solver process participates in a check. For mesh planning, see [Mesh design](MESH.md).

- **L1** identifies an input problem. **L2** checks available evidence or records a gap. **L3** describes supported anomalies with measured evidence, location, possible effects, competing explanations and verification instructions. These are project conventions. A diagnosis leaves automatic changes and design approval disabled.
- A pulse, step change, repeated extremum, plateau or growing residual changes the order of inspection. The program treats these shapes as hypotheses. A passing window can still require review, for example when force components cancel. Inspect raw values, restarts and reference definitions before changing the model. [NASA Glenn · Iterative convergence](https://www.grc.nasa.gov/www/wind/valid/tutorial/iterconv.html)
- The component closure allowance is 10⁻⁷ + 10⁻⁵ times the largest absolute term on each step. Supported STAR exports can provide two adjacent 100-step means and a 1% change guide. The final 50-step screen remains separate. A log-only tail cannot establish the existence of a later saved field.
- Pressure candidates sharing a mesh edge are grouped to distinguish an isolated maximum from a patch. A static temperature above the perfect-gas stagnation estimate requires separate inspection of energy sources, operating frame and wall conditions. [NASA Glenn · Isentropic relations](https://www.grc.nasa.gov/www/k-12/airplane/isentrop.html)
- For eligible p solves, compare final residual with max(tolerance, relTol × initial). Report iteration caps separately. A linear residual from an inner solve has a different interpretation from a normalized outer equation. For saved OpenFOAM boundary flux, use absolute net divided by one half the sum of inflow and outflow magnitudes. Inspect flux dimensions, storage and sources before interpretation. [OpenFOAM Foundation · Solution and algorithm control](https://doc.cfd.direct/openfoam/user-guide-v13/fvsolution)
- On eligible section reports, interpolate on each side separately within the range of the supplied cell centres. Report the root mean square difference over paired taps and count uncovered taps. Position matching alone cannot establish equivalent test conditions, transition or tunnel corrections.

### Command line

```sh
node cli.cjs --zh examples/a40m20.csv
node cli.cjs --batch examples/a40m20.csv examples/car.csv
node cli.cjs --log log.simpleFoam
```

A CSV, supported OpenFOAM log or full compatible archive produces a JSON record. Use up to 12 files with `--batch`. Forced `--log` applies to all supplied files. In order of precedence the return codes are 1 for invalid input, 2 for failure, 3 for incomplete or review-required evidence and 0 for the supplied numerical screen. Read the issues and `monitorStatus` separately. Nonpositive drag suppresses lift-to-drag interpretation without rewriting the force window. Reopen mesh JSON in the worksheet.

## Monitor contract

Use comma-separated UTF-8. Use `iteration`, `CL` and `CD` in any order. Signed CLp, CLf, CDp, CDf and CM are optional. Normalized residuals are accepted, each named `res:Name`. The prefix is lowercase. Names start with an ASCII letter followed by up to 37 letters, digits, hyphens, underscores or periods. Names are unique ignoring case. A simple quoted cell is supported. Embedded commas, multiline fields and thousands separators are outside this format.

The maximum is 100,000 rows and 27 total columns including up to 24 residuals. Steps are consecutive nonnegative integers, with no restarts or gaps. Use a single continuous segment from one solver run. Every row must contain the same number of finite decimal values. The reader limits field length, magnitude and input size. Export normalized residual histories from the solver before creating the file. For load-only data omit all residual columns. The CLI never reconstructs unknown normalization constants.

Let `n` be the last recorded step. For each coefficient, take the final 50 values, `n−49` through `n` inclusive. Range is maximum minus minimum. Drift is the absolute difference between the first 25 and last 25 means. A history needs at least 150 rows before the force check can pass.

| Quantity | Pass condition |
| --- | --- |
| CL range | ≤ 0.002 |
| CD range | ≤ 0.0005 |
| CL drift | ≤ 0.0005 |
| CD drift | ≤ 0.00015 |
| Each supplied normalized residual | Maximum absolute value over the last 50 steps ≤ 0.001 |
| Reported boundary mass fraction | Absolute net boundary flow divided by total inflow ≤ 0.001 |

A residual column needs 50 values. Fewer produce a missing result. Equation windows are independent of the 150-row force-history requirement. A CSV cannot establish which equations are active. A solver can stop on entirely different criteria. The mass fraction comes from the packaged record or desktop export. A full control-volume balance also needs storage and sources.

The headline lift-to-drag ratio is `mean(CL) / mean(CD)`. The displayed interval is the minimum and maximum of the 50 individual step ratios. Every CD in that interval must be positive. Overlap is a warning against ranking by an insignificant difference. The interval is not a statistical confidence bound.

## Field data

The sample contains selected fields on the original wall faces and a single recorded cut. A cut piece inherits the original cell value. Flat scalar colors avoid interpolation. Local file digests check the selected bytes against their own records. Only the desktop reader can inspect a native SIM. A digest cannot identify its author.

Wall view uses an orthographic camera, triangle fans and a depth buffer. Cut polygons use even-odd coverage. Click a visible pixel to inspect the selected original face or cell. Wall probes use an area-weighted triangular-fan centroid. The cut view uses the vertex average as a marker. It may be occluded after rotation. Narrow features can be smaller than a pixel. The CSV remains the reference for numerical review.

By default, remove `floor(0.015 × count)` values at each end to choose the color scale, then expand a signed range symmetrically when appropriate. A degenerate trimmed range falls back to the full extent. The legend reports the number of values outside the display interval. The **Full scale** button includes every value. Press **0** to fit the view. Use the mouse wheel or **+** and **−** to zoom. Shift-drag pans. Arrow keys rotate a 3D surface or move a cut.

For an ordered polygon with vertices `p₀ … pₖ`, the area vector is half the sum of successive cross products `(pᵢ − p₀) × (pᵢ₊₁ − p₀)`. The viewer multiplies the vector magnitude by the signed lift or drag per area and sums the selected faces with compensated summation. The stored projection includes pressure and shear on the selected force axis. This is a check of the supplied projected field. It does not recover an independent flow solution. A half-model is never doubled.

The pressure alert uses a gate recorded with the example. For the ideal-gas transport case it is 1.01 times the isentropic stagnation coefficient calculated from the free-stream Mach number with γ = 1.4. For the constant-density car example it is 1.01. Local peaks prompt a check of reference pressure, stagnation regions, reconstruction and local resolution. A peak does not determine the cause.

## Case comparisons

The 11 aircraft conditions were checked for common geometry, grid, force surfaces and physical settings before packaging. There are 9 angles at Mach 0.20 and 3 speeds at 4°, with one shared point. The study has 55 unordered pairs, 36 angle pairs, 3 speed pairs and 16 mixed-input pairs. Speed changes also change Reynolds number.

Compare uses this fixed study. For field differences the viewer additionally checks the IDs, coordinates, connectivity and recorded plane metadata exactly. The sign is 6° minus 4°. Only the field switches to a difference. The summary and history continue to show the 4° run.

## Handling incomplete evidence

- Missing residuals, references and spatial data remain missing.
- An inconsistent digest, grid structure or incompatible report fails the relevant import. After an input error the previous displayed record keeps its label.
- CSV checks stop at the available columns. A flat coefficient trace cannot confirm physical correctness.
- The HTML review is an export for people. The review JSON is a numerical summary. Neither one can restore unrecorded geometry.

## 中文要点

使用连续非负整数步号。载荷至少 150 步，取末 50 步看极差与半窗均值差。每个已归一化方程至少 50 步，单独取绝对峰值。通量检查不含储存项与体源。

三维原面的面积向量取三角扇叉积之和的一半。对其模长乘带符号的升力或阻力面密度，按所选分组求和。显示范围不裁掉 CSV 数值。壁面读点按三角扇面积加权定位，截面片的标记采用顶点均值。

内置工况仅用于同条件趋势观察。攻角与来流速度同时改变时不作单因素差值。比较 4° 和 6° 必须逐项匹配原始网格，差值始终取 6° 减 4°。
