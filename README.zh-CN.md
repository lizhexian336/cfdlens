# CFDLens 流场复核台

**升阻力曲线已经平稳，结果就能用了吗？** 在浏览器里复查方程残差，点回原始网格面，再把证据交给下一位工程师。

**[GitHub Pages 中文演示](https://lizhexian336.github.io/cfdlens/?lang=zh)** · **[网页版发布包](https://github.com/lizhexian336/cfdlens/releases/tag/web-v0.2.0)** · [English](README.md)

**[下载 Windows 桌面版 v0.2.0](https://github.com/lizhexian336/cfdlens/releases/download/v0.2.0/CFDLens-Desktop-0.2.0-win-x64.zip)** · [桌面使用说明](desktop/Desktop.md)

桌面版支持直接选择兼容的 STAR-CCM+ 2510 SIM、VTK/VTU 或 OpenFOAM 工程。完整解压，打开 CFDLens.exe。选取存档后自动初测，可查看历史、评分和任意方向的截面。暂不含求解器。

## 浏览器版 v0.2.0

**[备用演示](https://cfdlens.lizhexian336.chatgpt.site/?lang=zh)** ・ **[下载离线版](https://github.com/lizhexian336/cfdlens/releases/download/web-v0.2.0/CFDLens-Web-0.2.0.html)** ・ **[发布记录](https://github.com/lizhexian336/cfdlens/releases)** ・ **[English](README.md)**

可展开查看内置案例或兼容桌面报告的 20 项工程评分。普通 CSV 只检查监视器。

**v0.2.0** · 12 个实算工况 · 中英文界面 · 本机处理输入文件

[检查依据](METHODS.md) · [示例来源](DATA.md) · [版本记录](CHANGELOG.md)

![运输机 4 度工况，载荷窗口平稳，六个方程的归一化残差仍高于初筛线。](assets/review-zh.png)

## 初次使用

1. 打开[在线例子](https://cfdlens.lizhexian336.chatgpt.site/?lang=zh)，或在解压仓库后用新版 Edge 或 Chrome 打开 [index.html](index.html)，点击右上角 **中文**。如果下载的是单文件版，双击 `CFDLens-Web-0.2.0.html` 即可。
2. 首页展示 T17 简化运输机半模，来流 Ma 0.20、迎角 4°，共 403,945 个单元。注意末 50 步升阻力系数已平稳，六个方程仍未通过本项目设定的 0.001 残差筛查。
3. 点 **壁面压力峰**。查看原面 421792 和邻接体单元 97938。两者编号口径不同。局部峰值是复核线索，成因需要继续查证。
4. 点 **二维截面**。在机翼附近点击原格，查看马赫数。在三维视图拖动旋转，Shift 加拖动平移，滚轮缩放。点 **导出场值** 保留选中分组的原始数值。
5. 在 **工况对比** 检查 5.90° 和 6.00°。两档平均 CL 除以平均 CD 的相对差约 0.00734%，逐步升阻比范围重叠。这个结果无法证明哪一个迎角最优。
6. 点击 **4° 对 6°**，选择升力面密度差或马赫数差。差值取 6° 减 4°。只有场图显示差值，左侧与曲线始终对应 4° 基准。

## 导入自己的数据

可点 **打开数据**，也可以把一个文件拖到工作台上。

| 输入 | 能复核什么 |
| --- | --- |
| [运输机 CSV](examples/a40m20.csv) 或 [车辆 CSV](examples/car.csv) 格式的监视器数据 | 步号连续性、载荷极差、半窗漂移、每个已提供方程的归一化残差峰值。上限 12 MiB。 |
| CFDLens Desktop 0.2.0 完整报告或兼容的 FoamLab 0.10.0 检测报告 JSON | 核对文件内的字段摘要、来源与保存步，回放已封存的二维切片和三维壁面，复算兼容的载荷与残差曲线。上限 96 MiB。 |
| 随包工况 | 11 个运输机工况、1 个车辆工况。3 个工况附带选定字段。55 对运输机工况中，39 对可看趋势，16 对同时改变两项输入。 |

CSV 前三列为迭代步、无量纲升力系数和无量纲阻力系数。后续列用 `res:` 前缀声明已归一化的残差。仅看载荷时可以省略残差列，此时会显示缺证。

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
node tests/check.cjs
node cli.cjs examples/a40m20.csv
node tools/bundle.cjs CFDLens.html
```

第二条命令会输出 JSON 并有意返回 2，因为示例残差超限。返回 0 表示所给窗口通过，1 表示输入异常，2 表示存在超限，3 表示证据不足。发现超限时先报告超限。第三条命令生成单文件网页，已有同名文件时会拒绝覆盖。

## 使用边界

本版由 FoamLab CFD Workbench 项目拆分而来。桌面版 v0.2.0 新增直接读 SIM、重新取面、历史与工程评分。两个发行版均不含 GPU 求解。当前浏览器版用于查看结果和复算监视器。

示例为简化模型的数值计算。没有同条件风洞校核，也未验证网格独立性。这里使用的阈值服务于初筛。最终工程判断需结合实际物理模型、网格、参考量和实验条件。

软件仅在本机处理输入。报告可能带有真实数据，外发前请查看[数据处理说明](SECURITY.md)。本项目独立于 Siemens，未附带商业求解器、厂商库或商业许可。本版本尚未授予开源许可。
