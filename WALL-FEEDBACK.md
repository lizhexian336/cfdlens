# Wall Y⁺ feedback / 近壁诊断与网格设计联动

[中文演示](https://lizhexian336.github.io/cfdlens/?lang=zh&page=wall) · [English demo](https://lizhexian336.github.io/cfdlens/?lang=en&page=wall) · [Mesh formulas](MESH.md) · [Desktop](desktop/Desktop.md)

## 操作

1. Windows 版点击 **一键工程分析** 打开符合条件的已保存 SIM，或点 **重开记录**。网页和桌面均可用 **打开数据** 导入完整工程报告或壁面 CSV。演示按钮使用明确标记的合成表，不是实测数据。
2. 有已核实壁面 Y⁺ 时，软件按面组逐面筛查。点击 **查看反算**，设定目标、筛查上下界、中心距占比、增长率上限和可选总厚度，再按 **重新反算**。默认目标 1、范围 [0, 1.2]、f = 0.5、rmax = 1.2 是低 Y⁺ 试算条件。先确认使用的湍流模型和近壁处理。壁面函数、高 Y⁺ 或其他策略应设定自己的目标和区间。
3. 在面组和局部区域中选择异常。**云图定位** 查看选中面，**标出整片** 查看同一连通片，**定位限制面** 查最约束铺层尺寸的位置。也可在三维壁面点选任意面，按 **此面反算**。图中轮廓按屏幕可见面号绘制。遮挡处需旋转检查。CSV 保留原编号、组内偏移和可获得的坐标。
4. 点 **联动网格设计**。A 留下原控制，B 保留名义首层并按增长率上限调整层数，C 是局部试算，D 只作当前面反算对照。数据不足时不填不能确认的项。如果已修改工作表，可用“撤销替换”返回。更改工况后请重新联动，避免沿用旧解场尺度。
5. 导出反算 JSON、范围外逐面 CSV 或当前连通片 CSV，也可在网格设计中导出带来源与计算过程的 HTML。重新打开计算单只恢复输入和几何量。要重新确认局部壁面数据，请打开对应的完整工程记录或原始 SIM。

## 定义与算法

Y⁺ = u* d / ν。d 为当前定义下的壁面距离，ν 为运动黏度，u* 为壁面处理的参考速度。存档 WallDistance 与体积形心到某一壁面的法向投影分别列示，拐角处尤其不能直接等同。参考 Siemens Simcenter STAR-CCM+ 2510 随附帮助 **Wall Treatment Models Reference**，章节 GUID-39B7D5CA-A821-4A82-ACE7-25A6D0CF98A7。

| 可用证据 | 复核与反算 |
| --- | --- |
| 同源 Ustar、相邻体单元密度、WallDistance、动力黏度 | 对匹配的原面和相邻单元核实 Y⁺ = ρowner × Ustar × d / μ。沿用相同的近壁尺度 ℓν = μ/(ρowner × Ustar)。明确标注为从存档重构的数值。 |
| 配对的已存 Y⁺ 和壁距 | 使用 ℓν = d / Y⁺。只有已测局部完整首层及其实际中心距占比匹配时，才能用两者乘积代替 d。 |
| 同面剪应力模、壁面密度和动力黏度 | 作为单独的估算或交叉检查，用 uτ = √(τw/ρ)，ℓν = μ/√(ρτw)。有符号流向摩擦系数不能当作剪应力模。 |
| 只有 Y⁺ 或仅有全局初始层高 | 只能筛查或提示补充证据。严禁直接用网格器的默认首层厚度除以某个局部 Y⁺ 峰值。 |

在暂时固定局部尺度的条件下，目标中心距 d* = Y⁺target ℓν，完整首层 h₁ = d*/f。f 是设计参数，默认 0.5。这里的 uτ 尺度与软件的 Ustar 可能因壁面处理、采样位置和物性不同而有明显差异。两条路径不做均值融合。剪应力定义及壁面单位参考 [B. J. Cantwell，Stanford AA210，式 8.250–8.254](https://web.stanford.edu/~cantwell/AA210A_Course_Material/AA210A_Course_BOOK/AA210_Fundamentals_of_Compressible_Flow_BOOK_Brian_J_Cantwell_Jan_2022.pdf#page=232)。

**局部连通片。** 只合并同一壁面组内共享完整网格边且同为高值或同为低值的面。顶点相接不算连通，CSV 不臆造拓扑。连接工作量超过上限时只展示有数据的单点。面积比例以核实的受查壁面面积为分母。

**共同高度。** 在一片高值面内取逐面目标高度的最小值，低值面取最大值。再检验全片允许高度区间。令 kᵢ = 1/ℓνᵢ，所有面的共同厚度须满足

```text
lower / (f × min kᵢ) ≤ h₁ ≤ upper / (f × max kᵢ)
```

交集为空时建议细分控制。片内资料不完整时禁止把单点当整片。峰值面与限制面可能不同。若高值反算反而要求加厚名义首层，优先检查实际铺层是否连续。若低值反算要求无依据地再减薄，也需要复核。尺度比默认提示倍数为 2，可调。只有识别为几何级数，或用户明确选择独立几何级数设计，才按 [有限级数、整数取整和二分回代](MESH.md) 计算 N 与 r。双曲正切参数不能直接套用。

**对照与复验。** 保持其他工况、力轴及参考量不变。在副本检查局部覆盖、近壁第一相邻单元、邻区过渡和狭间隙。重划后核实实际层高、层数、首个形心距和末层过渡。重新求解后在同一物理区域对照 Y⁺ 分布、超限面积、P95、峰值、力系数和残差。重划会改变面号。单一局部对照无法直接证明网格独立性。软件仅给出条件性试算，不写入网格操作或运行求解器。

## 通用壁面 CSV

UTF-8、逗号分隔、一个工况和一个保存步，最多 12 MiB、100,000 行、160 组。表头不区分大小写。列名包括单位，数值用 SI 制。组名内不允许逗号与换行。每个组的面号必须唯一。可省略整列，已列出的列必须填齐。

```csv
group,face,yplus,wall_distance_m,total_m,mode,step
Plate-A,1,2,0.00004,0.003,geometric,100
Plate-A,2,0.8,0.00002,0.003,geometric,100
Plate-B,3,3,0.00006,0.003,geometric,100
```

上例只验证输入与公式。必填 `group,face,yplus`。以下是可选证据。

- `wall_distance_m` 或成对的 `local_h1_m,current_fraction`。后两列描述实际同面高度与实际中心占比，不能从全局默认值复制。
- `tau_w_pa,rho_kg_m3,mu_pa_s` 提供同面剪应力模和物性。`area_m2` 用于计算输入行对应的面积比例。
- `total_m,mode,step` 是当前表统一的设计总厚度、增长模式和保存步。增长模式为 `geometric`、`tanh` 或 `unknown`。各组条件不同时分别导入。表格行数不等于原始铺层面数。

## 兼容与资源

### 本地离线回放

使用 Node.js 24 时，可在仓库根目录把一个具有已存 Wall Y⁺ 的完整报告打包成本地回放。生成文件内含原报告、场值、路径或其他工程信息，须按原档同等权限保存。普通公开版构建不接收此参数。

```sh
node tools/bundle.cjs review.private.html --private-wall-case report.json
```

从本地磁盘打开后，程序会核对报告摘要并按相同的读取流程重新诊断。文件名必须以 `.private.html` 结尾。分享前请先检查敏感信息。

原生补读面向已验证的 STAR-CCM+ 2510（20.06.007）存档。只对能匹配源文件、区域、保存步、边界、顺序与原顶点的面读取局部证据。当前补读上限为 100,000 个壁面、160 个面组、12 MiB 未压缩的逐面附加表，并有体网格、时间和内存限制。实际单元形状与厚度抽查各组峰值和中位值代表面。对面不唯一时，不宣布已量出完整层厚，也不直接判定削减原因。

旧版历史重开时，若原 SIM 仍在原位置且内容摘要未变，则尝试补读并另存带 Y⁺ 标记的记录。重复打开复用已生成记录。原件不可用时仍可检查现有证据。普通网页导入不会按 JSON 内的路径访问用户文件。

## English quick start

Open a compatible saved record or use a wall CSV with one row per face. Select **Inspect sizing**, verify the target for your wall treatment, and run **Recalculate**. Review the peak, the face controlling the connected patch, available shear data and the actual wall distance. For upper-limit violations, the patch calculation uses the smallest applicable full first height. A nonempty interval must satisfy both bounds on every face.

Use **Compare in Mesh design** to compare saved defaults, a fixed-first-height control, the local candidate and a point reference. The geometric rate is recomputed after rounding the minimum count upward. Inspect coverage, clipping and core transition in a copy. Confirm the wall model and repeat the run before accepting a design. No external model, solver or write access to a SIM is used.
