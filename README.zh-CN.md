# CFDLens 0.4.1 Aero

**精简界面**　首页集中显示工况、升阻力、诊断结论和云图。点「展开检查明细」查看各项数值。「更多功能」保留气动对比、发动机、工况对比和检查依据，也可切换回完整显示。

[在线演示](https://lizhexian336.github.io/cfdlens/?lang=zh) · [下载 Windows x64 桌面版](https://github.com/lizhexian336/cfdlens/releases/download/v0.4.1/CFDLens-Desktop-0.4.1-win-x64.zip) · [版本说明与校验文件](https://github.com/lizhexian336/cfdlens/releases/tag/v0.4.1)

在本机复核 CFD 结果，检查收敛性、阻力分量、近壁网格和流场。支持 Windows 桌面和离线浏览器。

[English](README.md) · [桌面入门](desktop/START-AERO.md) · [计算方法](docs/ARCHITECTURE.md) · [使用边界](docs/VALIDATION_LIMITS.md)

[下载 61 秒中文操作视频](https://github.com/lizhexian336/cfdlens/raw/refs/heads/main/docs/CFDLens-Aero-tour-zh.mp4) · 无旁白，含中文字幕。用 T17 查看三维壁面和二维截面，再用构造案例检查阻力分量并导出报告。

[![T17 三维壁面操作预览](assets/aero-preview.png)](https://github.com/lizhexian336/cfdlens/raw/refs/heads/main/docs/CFDLens-Aero-tour-zh.mp4)

## 快速体验

直接打开本版本的 index.html 选择中文。试用「云图 · 后处理」旋转已保存的飞机，再打开「工程验证 → 案例库」，搜索 FORCE-013-E-FAULT，回放压差与摩擦阻力抵消案例。

本版本提供 362 条构造测试和 1 个公开数值例题。没有包含私人 SIM、原始场归档、实验资料和用户历史。内流通道、体场流线、等值面等功能需要具有相应证据的原始记录。

## 复现与构建

    node tests/run.cjs
    node tests/flight.cjs
    node tools/verify.cjs --cases-only
    node tools/bundle.cjs CFDLens-Aero.html
    py -3.12 -B -X utf8 desktop/build.py . ../CFDLens-Aero-desktop

Node.js 24 可运行公开回归。Windows 桌面构建需 Python 3.12、.NET Framework 及 WebView2，首次构建会获取带摘要校验的依赖。完整私有验证另需本机证据。

## 使用指南

# CFDLens · 网格设计与流场复核

**CFDLens 帮助 CFD 工程师在计算前确定首层网格尺寸，在计算后定位异常并复核证据。** 工况、近壁层、升阻力、残差和云图都可以在本机查看。桌面版可直接读符合条件的 STAR-CCM+ 存档。

已知目标 Y⁺，第一层究竟填多少？打开 [DLR-F6 验算例](https://lizhexian336.github.io/cfdlens/?lang=zh&page=mesh)，同一工况下，首层中心距约 1.216 μm，完整厚度约 2.431 μm。换成 2 μm 的完整首层，软件会反算预计 Y⁺。有求解壁面场时，还能对照真实分布。

**[在线体验](https://lizhexian336.github.io/cfdlens/?lang=zh)** · [English](README.md) · [版本记录](CHANGELOG.md)

## 从哪里开始

| 你手上的数据 | 推荐入口 | 可以做什么 |
| --- | --- | --- |
| 还在设计网格 | [网格设计与边界层计算](MESH.md) | 用已知工况估算壁面剪应力、首层和 δ₉₉，反算层数或几何增长率，同时比较四套方案 |
| 还没有自己的算例 | [网页版演示](https://lizhexian336.github.io/cfdlens/?lang=zh) | 探索 11 个运输机工况与 1 个车辆算例，查看其中 3 个工况的二维截面和三维壁面 |
| 监视器 CSV 或桌面版完整 JSON 报告 | [网页版 v0.4.1](https://github.com/lizhexian336/cfdlens/releases/tag/web-v0.4.1) | 复算载荷与残差窗口。兼容报告还可查看封存场和 20 项工程检查明细 |
| STAR-CCM+ 2510 `.sim` | [下载 Windows x64 桌面版 v0.4.1](https://github.com/lizhexian336/cfdlens/releases/download/v0.4.1/CFDLens-Desktop-0.4.1-win-x64.zip) | 只读导入并自动初测。对适用的外流场，逐项检查载荷稳定性、方程残差和质量收支，并回查原始场值 |
| OpenFOAM 工程目录 | [桌面版导入指南](#openfoam) | 读取静态网格与已保存的体场，查看截面，结合已有日志和气动力记录复查计算 |
| VTK / VTU 体网格 | [桌面版使用说明](desktop/Desktop.md) | 从兼容的单元数据中提取截面，点击查看原值 |

两个版本都在本机处理输入文件，无需上传原始工程。未通过项和缺失证据分别列出。满足数值判据仍需结合实验和物理条件判断精度。

[桌面使用说明](desktop/Desktop.md) · [下载离线网页](https://github.com/lizhexian336/cfdlens/releases/download/web-v0.4.1/CFDLens-Web-0.4.1.html) · [检查依据](METHODS.md) · [示例来源](DATA.md) · [全部版本](https://github.com/lizhexian336/cfdlens/releases)

![运输机 4 度工况，载荷窗口平稳，六个方程的归一化残差仍高于初筛线。](assets/review-zh.png)

## v0.4.1 新增能力

- **壁面分区**　直接复用已有面组，分别指定局部发展长度、目标 Y⁺ 或局部剪应力。可以从该区的实算 Wall Y⁺ 最大值回到云图核查。复杂几何可按自动体网格配合局部棱柱层的方式规划，无需手画 O 型或 C 型拓扑。实际划分在网格软件完成。

- **网格设计**　相邻层按几何级数增长时，2 μm 首层、2.65 mm 总厚度和 1.2 的最大增长率需要至少 31 层。固定总厚度反算得到 r ≈ 1.196715。可在图上逐层查读，也可导出 CSV、可复算 JSON 和带公式的 HTML 计算单。
- **原档对照**　在 Windows 版点“一键工程分析”。已识别的 STAR 2510 网格设置会带上来源记录。定几何增长、双曲正切、表面和核心体积增长分别处理。没有求解后的 Wall Y⁺ 时保留缺失状态。
- **自动诊断**　典型异常会列出原值、步号或网格面、潜在影响、原因假设、建议排查顺序和复验方法。例如运输机 4° 的载荷已趋稳，末 50 步却有六个方程超限。软件不自动改动输入、运行求解或授予设计放行。
- **本机计算**　两端共用计算规则，无需账号、密钥或外部大模型。支持按一组工程输入换算，便于在其他 CFD 软件里手动填写。

![网格设计与四套几何方案的交互验算。](assets/mesh-zh.png)

## 初次使用

1. 打开[在线例子](https://lizhexian336.github.io/cfdlens/?lang=zh)，或在解压仓库后用新版 Edge 或 Chrome 打开 [index.html](index.html)，需要时在右上角切换语言。如果下载的是单文件版，双击 `CFDLens-Web-0.4.1.html` 即可。
2. 首页展示 T17 简化运输机半模，来流 Ma 0.20、迎角 4°，共 403,945 个单元。注意末 50 步升阻力系数已平稳，六个方程仍未通过本项目设定的 0.001 残差筛查。
3. 点 **壁面压力峰**。查看原面 421792 和邻接体单元 97938。两者编号口径不同。局部峰值是复核线索，成因需要继续查证。
4. 点 **二维截面**。在机翼附近点击原格，查看马赫数。在三维视图拖动旋转，Shift 加拖动平移，滚轮缩放。点 **导出场值** 保留选中分组的原始数值。
5. 在 **工况对比** 检查 5.90° 和 6.00°。两档平均 CL 除以平均 CD 的相对差约 0.00734%，逐步升阻比范围重叠。这个结果无法证明哪一个迎角最优。
6. 点击 **4° 对 6°**，选择升力面密度差或马赫数差。差值取 6° 减 4°。只有场图显示差值，左侧与曲线始终对应 4° 基准。

## OpenFOAM

在桌面版点击 **OpenFOAM 目录**，选择包含 `system/controlDict` 的工程根目录。要查看截面，请保留 `constant/polyMesh` 和至少一个包含已保存场的数值时间目录，例如 `0.1/U` 和 `0.1/p`。

| 想检查什么 | 需要保留哪些文件 |
| --- | --- |
| 查看速度、压力等场值，重新取面 | 完整的静态网格与 ASCII 格式的场文件 |
| 查看网格质量和方程残差 | 已有的 `log.checkMesh` 和可识别的求解日志 |
| 复查升阻力系数的变化 | `postProcessing` 中格式兼容的 `forceCoeffs` 输出 |

**如果只有 `processor0`、`processor1` 等并行分区目录**，请先在 OpenFOAM 中重构完整网格和所需时刻的场。二进制网格或场需要先转换为 ASCII。当前体场读取器不支持动态网格。桌面版读取已有结果，不会启动求解器或运行 `checkMesh`。

**v0.2.0 实测**　通道启动流案例有 128 个单元。程序识别出含初始时刻在内的 6 个时间目录，并从保存的截面读出运动压力（p/ρ）、三个速度分量和速度模。OpenFOAM 的诊断范围取决于实际保存的场和日志。

## 导入自己的数据

可点 **打开数据**，也可以把一个文件拖到工作台上。

| 输入 | 能复核什么 |
| --- | --- |
| [运输机 CSV](examples/a40m20.csv) 或 [车辆 CSV](examples/car.csv) 格式的监视器数据 | 步号连续性、载荷极差、半窗漂移、每个已提供方程的归一化残差峰值。上限 12 MiB。 |
| OpenFOAM 求解日志或 checkMesh 文本 | 核对原始行、时间段、线性迭代及网格异常。支持 UTF-8 和 gzip，解压后上限 12 MiB。 |
| 网格设计 JSON | 仅从工作表输入复算，需另开原始案例确认存档设置和求解后数据。 |
| CFDLens Desktop 0.4.1 完整报告或兼容的 FoamLab 0.10.0 检测报告 JSON | 核对文件内的字段摘要、来源与保存步，回放已封存的二维切片和三维壁面，复算兼容的载荷与残差曲线。上限 96 MiB。 |
| 随包工况 | 11 个运输机工况、1 个车辆工况。3 个工况附带选定字段。55 对运输机工况中，39 对可看趋势，16 对同时改变两项输入。 |

CSV 必须含 iteration、CL、CD 三列，顺序可变。可另带有符号的 CLp、CLf、CDp、CDf、CM。用 `res:` 前缀声明已归一化的残差。仅看载荷时可以省略残差列，此时会显示缺证。

```csv
iteration,CL,CD,res:Continuity,res:X-momentum,res:Y-momentum
```

导出复核网页时可附带当前视图和原始曲线。复核数据 JSON 是摘要，重新打开空间场需要 FoamLab 完整检测报告。分享前检查数据范围。

## 验证第二个几何

选择 **V1 溜背车**，切换到前轮和阻力面密度。前轮只含 320 个受力面。导出的分组 CSV 可单独累加带符号的力，和界面显示的积分核对。

![车辆三维壁面压力系数。](assets/vehicle.png)

## 命令行

打开网页无需安装 Node.js。如需自动测试，使用 Node.js 24 在仓库根目录运行。

```sh
node tests/run.cjs
node cli.cjs examples/a40m20.csv
node tools/bundle.cjs CFDLens.html
```

第二条命令会输出 JSON 并有意返回 2，因为示例残差超限。返回 0 表示所给窗口通过，1 表示输入异常，2 表示存在超限，3 表示证据不足或仍需复核。发现超限时先报告超限。第三条命令生成单文件网页，已有同名文件时会拒绝覆盖。

## 使用边界

CFDLens 源于 FoamLab CFD Workbench。网格与诊断由本地规则计算。桌面版提供原档读取、重新取面、历史记录和工程质量评估。两个发行版均不含求解器。

示例为简化模型的数值计算。没有同条件风洞校核，也未验证网格独立性。这里使用的阈值服务于初筛。最终工程判断需结合实际物理模型、网格、参考量和实验条件。

软件仅在本机处理输入。报告可能带有真实数据，外发前请查看[数据处理说明](SECURITY.md)。本项目独立于 Siemens，未附带商业求解器、厂商库或商业许可。本版本尚未授予开源许可。
