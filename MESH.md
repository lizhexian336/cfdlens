# 网格设计与边界层计算 / Mesh design and boundary layers

[打开计算页](https://lizhexian336.github.io/cfdlens/?lang=zh&page=mesh) · [English quick start](#english-quick-start) · [Desktop](desktop/Desktop.md) · [工程复核](METHODS.md)

在 **网格设计** 中选择 **新建**，或打开 **DLR-F6 验算例**。示例专门用于核对公式。实际 SIM 的物性和参考量可能不同。所有计算在本机运行，既不调用外部模型，也不启动求解器。

## 从已知量到建议参数

1. **工况**　只填已知量，清空需要反算的输入。长短单位在数值框右侧切换。所有代入值以 SI 为准。绝对静压用 P。已知静表压时，另填 Pg 和参考压 Pref。T 指静温，总温单独填入。定密度模式不套理想气体状态方程。
2. **首层与 Y⁺**　选择流态与摩擦依据。确认局部发展长度 x 是否等于特征长度 L。填写工程目标 Y⁺ 和中心距占比 f。若已知网格首层完整厚度，可输入它并查看预计 Y⁺。已有总厚度 H 也可单独与理论 δ₉₉ 对照。
3. **棱柱层**　选 A、B、C 或 D，每套方案单独指定三个几何参数，第四项自动计算。勾选“首层完整厚度跟随目标 Y⁺”可跟随来流和壁面假设变化。固定增长率求 N 时，保留 r 并列出实际总厚度。要固定 H 且限制 r，选择 **限 r · 最少层数**。
4. **校核设置**　根据项目修改提示线。输入局部核心网格法向尺寸、实际铺层壁面面数与可选的内存开销。没有壁面面数时，单元数保留为空。选择已有表面面数前，确认它对应需要铺层的完整范围。
5. **核实与导出**　图中可切换线性和对数刻度、查读各层尺寸。点击 **复制 STAR-CCM+ 建议参数** 可获得手动核对清单。使用 Wall Thickness 控制时，应填首层完整高度。清单中的 r 仅用于复核。还需核实单位、几何级数模式、局部覆盖与生成质量。
6. **复算**　计算单 JSON 保存输入和过程，重开时仅从输入重算。原生设置和实测标签须重新从原案核对。CSV 导出四套方案的完整逐层表。HTML 为带公式和六类图表的独立工程计算报告，超长表只显示首段和末段。报告可能包含工程名、参数和摘要，请在分享前检查。

## 工况模型与资料来源

量 | 关系与使用条件
--- | ---
声速、马赫数、总温 | a = √(γRT)，Ma = V/a，Tₜ = T [1 + (γ−1)Ma²/2]。声速使用静温。总温换算假定定比热理想气体和绝热减速。[NASA Glenn · Isentropic Flow Equations](https://www.grc.nasa.gov/www/k-12/airplane/isentrop.html)
状态方程 | P = ρRT。P = Pref + Pg，须为正绝对静压。R 建议起点为 287.05 J/(kg·K)，γ 为 1.4，可按实际材料设置修改。[NASA Glenn · Equation of State](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/equation-of-state/)
动压 | q = ρV²/2，单位为 Pa。可压缩条件下不能把总压减静压直接作为 q。[NASA Glenn · Dynamic Pressure](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/dynamic-pressure-2/)
黏度 | 允许常动力黏度，或采用 μ = μref (T/Tref)^1.5 (Tref + S)/(T + S)。空气默认 μref = 1.716 × 10⁻⁵ Pa·s，Tref = 273.15 K，S = 110.4 K。高温、多组分或真实气体需核实物性适用范围。[B. J. Cantwell · Stanford AA283, 2024, `1.3](https://web.stanford.edu/~cantwell/AA283_Course_Material/AA283_Course_BOOK/AA283_Aircraft_and_Rocket_Propulsion_BOOK_Brian_J_Cantwell_May_28_2024.pdf#page=25)
雷诺数 | ν = μ/ρ，Re = ρVL/μ = VL/ν。局部 Reₓ 用 x 替代 L。[Caltech · AE101 Guide, `5, p.59](https://shepherd.caltech.edu/T5/resources/AE101_Guide.pdf#page=63)

程序依次代入可解关系并复算多余约束。需要联立时对正值乘幂关系取自然对数消元，只使用能确定的独立变量。Sutherland 反算按指定关系做正根二分。缺少独立输入时保留可用部分。无法确定的量不参与后续估算。默认相对一致性容差为 10⁻⁵，按较大绝对值归一化。冲突会暂停相关推算和复制。相对容差只用于处理输入精度。

## 首层距离及边界层

光滑、零压力梯度、平板局部估算。选择层流或充分发展的湍流，转捩位置需要单独判断。

流态 | 局部 Cf | δ₉₉ 近似 | 资料
--- | --- | --- | ---
层流 | 0.664/√Reₓ | 5x/√Reₓ | [Caltech · AE101 Guide, `5, p.59](https://shepherd.caltech.edu/T5/resources/AE101_Guide.pdf#page=63)
湍流 | 0.0592 Reₓ⁻⁰·² | 0.37x Reₓ⁻⁰·² | [B. J. Cantwell · Stanford AA210, Ch. 8, Eqs. 8.250–8.254](https://web.stanford.edu/~cantwell/AA210A_Course_Material/AA210A_Course_BOOK/AA210_Fundamentals_of_Compressible_Flow_BOOK_Brian_J_Cantwell_Jan_2022.pdf#page=232)

按给定来流基准，壁面剪应力大小为 |τw| = q Cf，摩擦速度为 uτ = √(|τw|/ρ)。采用手动输入时，应使用同一参考速度、密度与局部壁面状态。根据 y⁺ = y uτ/ν，可反推法向中心距 y = Y⁺ μ/(ρuτ)。[Stanford AA210 · 壁面单位定义](https://web.stanford.edu/~cantwell/AA210A_Course_Material/AA210A_Course_BOOK/AA210_Fundamentals_of_Compressible_Flow_BOOK_Brian_J_Cantwell_Jan_2022.pdf#page=232)

完整首层厚度 h₁ = y/f，0 < f < 1。默认 f = 0.5 表示近似位于中点。代入摩擦系数及雷诺数得到 h₁ = Y⁺x/(f Reₓ √(Cf/2))。当 x = L 且 f = 0.5 时，h₁ = 2Y⁺L/(Re √(Cf/2))。反算预计 Y⁺ = f h₁ uτ/ν。曲面、歪斜网格和较强热效应会改变有效距离及壁面物性。

跨声速、激波、强压力梯度、分离、曲面、转捩及发动机内部流动需单独复核。平板估算只能确定设计起点。实际状态应依据相应壁面处理、局部剪应力、求解后 Wall Y⁺ 以及生成网格质量判断。

## 几何级数与取整

令第 i 层的完整厚度 hᵢ = h₁ rⁱ⁻¹。总厚度为各层相加。以下变形来自[有限几何级数](https://mathworld.wolfram.com/FiniteGeometricSeries.html)。

- r = 1 时 H = Nh₁。其他情况 H = h₁(rᴺ−1)/(r−1)，h₁ = H(r−1)/(rᴺ−1)。
- 连续层数 N* = ln[1 + (H/h₁)(r−1)]/ln r。程序使用 `log1p` 与 `expm1` 保留接近 1 的差值，并用 N−1 和 N 的总厚度复核整数边界。
- 固定 h₁、H、N 时，N > 1 的正比级数和随 r 单调增加。通过二分求根，随后回代和逐层累加。H = h₁ 且 N = 1 时只有一层，无相邻增长率。0 < r < 1 时必须满足 H < h₁/(1−r)。
- 最大增长率模式要求 1 ≤ r ≤ rmax。先按上限求能达到 H 的最少整数 N，再根据实际 N 反求 r。若 Nh₁ > H，非递减层厚下该组合不可行。软件对单方案限 100,000 层，超限或精度不足时停止生成逐层表。
- 每层累计 Hᵢ = Σⱼ₌₁ⁱ hⱼ。法向中心位置约为 Hᵢ₋₁ + f hᵢ。覆盖比例为 H/δ₉₉。核心过渡比为 Δcore/hₙ，双向跳变按该比和倒数中的较大值检查。
- 名义棱柱单元数 Nprism ≈ Nwall × N。若输入每个单元的字节开销 B，棱柱部分估算为 Nprism × B / 2²⁰ MiB。局部棱柱削减、截断、拓扑及并行分区会改变实际数量和开销。

## 原生读取范围

直接读取经过核验的 STAR-CCM+ 2510（20.06.007）存档。程序查找活动自动网格操作、默认参数和适用的物性。表面、核心体积和棱柱层增长率单独列示。未激活设置、表达式缓存、多义操作或无依据的单位不直接用于设计。待更新标识表示存档设置与已生成网格可能不同。力矩报告参考长度只有经确认后才用于 Re，网格基础尺寸不自动代替它。

STAR-CCM+ 使用 Geometric Progression、Hyperbolic Tangent 等不同分布。选择拉伸因子、近壁厚度或首末层厚度比时，实际参与计算的字段不同。未知模式和双曲正切不会触发几何级数反算。参阅 Siemens Simcenter STAR-CCM+ 2510 随附用户指南 **Prism Layer Mesher Reference**（GUID-4C8A4324-A030-42AB-8726-FD0B5EC80D79）和 **Default Controls**（GUID-CFB54523-C59A-45D5-8DB7-A3FBA50355C8）。

求解后的 Wall Y⁺ 分布只统计已核实的选定壁面。分位数采用按面数的最近秩，均值按面积加权。分箱用于展示。检查最大值时可返回原面定位。缺失的实际场不会被估计值替代。

## 复杂几何与壁面分区

使用自动表面网格、核心体网格和局部棱柱层控制时，可以从已有面组进行分区设计。这里不要求逐件搭建 O 型或 C 型拓扑。网格实际生成仍在前处理软件中完成。

1. 进入 **壁面分区设计**。支持的原档会列出已核实壁面，例如车身、前轮和后轮。原始数据只有一个壁面组时，软件只显示这一组。整机、车辆和内流道模板只添加区名。
2. 输入共享物性和目标 Y⁺。逐区填写局部发展长度 x，或者明确勾选共用 x。分区可以另填局部速度、剪应力大小、目标 Y⁺、完整首层、总厚度、最大增长率、核心尺寸及面数。局部速度只改变本区的参考速度，密度和黏度仍共用。温差或密度变化较大时请另建工况。
3. 保持几何级数设计。已知首层时可以直接采用，否则从目标估算。未指定总厚度时使用区内 δ₉₉ 与可调设计比例相乘。初始比例 1 和增长率上限 1.2 是可编辑的设计假设。原生分布无法确认或为双曲正切时，应另选一个独立的几何设计方案。
4. 比对每个面组的实算 Wall Y⁺ 分位数和最大值。若存在尖峰，先点 **定位该区实算 Y⁺ 峰值**，再查铺层削减、拐角、间隙和局部加密。平板初估值只能作参照，不能充当该区域实测值。
5. 手动增加的面区可能与已选壁面重叠。仅在所有参与的面组来自同一已核实壁面、范围互不重叠、面数未改、每组层数可算时才自动合计。层数不同的邻区仍需检查过渡。

上述工作流参考 Siemens Simcenter STAR-CCM+ 2510 **Prism Layer Mesher**（GUID-4B9B4787-0BEF-4DC6-834D-59346F0C8316），它说明了自动网格操作中的核心网格、近壁棱柱层和局部控制。表面拓扑、间隙与几何可用性需在原软件中复核。

## 可复算例

给定 Ma = 0.75、Re = 3,000,000、L = x = 0.1412 m、静温 300 K、常 μ = 1.85508 × 10⁻⁵ Pa·s、R = 287.05 J/(kg·K)、γ = 1.4、湍流平板、Y⁺ = 1、f = 0.5。理论结果为 V = 260.41421 m/s，ρ = 1.5135073 kg/m³，P = 130335.6803 Pa，q = 51319.6741 Pa，Cf = 0.00299845445，uτ = 10.08320 m/s，y = 1.215569 μm，h₁ = 2.431139 μm，δ₉₉ = 2.646136 mm。

下列四组另给 h₁ = 2 μm，因此预计 Y⁺ ≈ 0.82266。机型名称仅说明参考工况。没有使用风洞实测值替代计算值。

方案 | 给定值 | 计算结果
--- | --- | ---
A | N = 18，H = 1.2 mm | r = 1.345233
B | N = 27，H = 2.65 mm | r = 1.237570
C | H = 2.65 mm，rmax = 1.2 | N = 31，r = 1.196715
D | N = 20，r = 1.2 | H = 0.373376 mm

## English quick start

For complex geometry, open **Wall regions**. Reuse the available wall groups, share the material state and override only local quantities. Templates provide names without fabricated sizes. Set x per group or explicitly share the worksheet value. Group-level Wall Y⁺ statistics come only from the solved surface. Compare local peaks before changing controls in the meshing application. CFDLens does not require manual O- or C-grid construction and does not create cells.

Open **Mesh design** for an editable DLR-F6 reference case or choose **New worksheet**. Specify the independent flow inputs. Set a local development length and wall-distance target, select a flat-plate correlation or supply Cf or wall shear. Verify that the computed centre distance and full first height refer to the intended wall. The default fraction is 0.5. The incompressible flat-plate equations are initial estimates. Validate near-wall resolution against the solved field and selected wall treatment.

Use **Layers** to solve for H, N, r or h₁. A fixed rate rounds the layer count upward. The **Minimum N** mode keeps H fixed and recomputes the rate subject to its upper bound. Compare A–D at the same flow state, adjust project-specific guides and inspect all six plots. Reopen exported JSON to recalculate from the input cells, or use the complete layer CSV and self-contained HTML report. The desktop reader can attach eligible STAR 2510 settings and independent solved Wall Y⁺ statistics. Local overrides, stale defaults and missing source records require review. Hyperbolic tangent settings are excluded from geometric inversion. The application never edits an archive or runs a solver.
