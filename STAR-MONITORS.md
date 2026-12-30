# STAR 监视器历史复核 / Saved monitor histories

[使用说明](README.zh-CN.md) · [English overview](README.md) · [Engineering checks](METHODS.md)

## 在桌面版查看

1. 选择 **一键工程分析**，打开本机已保存的 STAR-CCM+ 2510 SIM。程序离线读取存档，不连接 STAR、不求解、不覆盖 SIM。
2. 如果旧版因表征等问题隔离了整个载荷窗口，在同一安装目录的历史列表选择原记录，点 **重开记录**。软件先核对原始文件路径和 SHA-256，仅在匹配时另存结果。再次重开同一旧记录会复用复核结果。原件若已移动、改变或原记录缺少摘要，请直接选择正确的 SIM。旧 JSON 中已丢弃的数组不能从末值还原。
3. 打开 **自动诊断 → STAR 监视器历史**，输入步号或拖动滑块。数值是当前所选步的原始系数。下方的均值、漂移和极差按最后 50 个连续步计算。筛查限值见 [Methods](METHODS.md)。
4. 展开 **网格关联、力轴与参考量**，检查报告、表征、有限体积区域、壁面、选面范围和 SI 参考量。展开 **排除原因与恢复方法**，逐条核对没有参与合计的记录。
5. **工况复核 → 导出曲线** 可保存同步 CSV。**导出复核网页** 保留排除明细和窗口证据。**完整报告 JSON** 可在匹配版本的浏览器界面用“打开数据”重新检查，Web 版不直接解析 SIM。

## 四种情况

| 诊断代码 | 含义 | 下一步 |
| --- | --- | --- |
| `MONITOR_ABSENT` | 无可识别的系数历史对象或未保存样本 | 核对启用及保存的报告监视器，寻找原始历史文件 |
| `MONITOR_EXCLUDED` | 有记录，报告配置、轴向、来源或采样条件未核实 | 查看报告与监视器编号，核对参考量、启用状态及坐标系 |
| `MONITOR_REPRESENTATION_UNVERIFIED` | 无法把表征可靠关联到当前活动体网格 | 核实报告中实际指向的体网格、区域、选面和存档步。必要时从同一状态导出对应历史 |
| `MONITOR_UNPAIRED` | 缺少同范围的另一条曲线，或步号、参考量不匹配 | 保留迭代列，在相同时间定义下导出总体 CL、CD。重启分段单独核查 |

若已建立总体升阻力窗口，个别局部报告仍可能被隔离。`MONITOR_PARTIAL_EXCLUSION` 不撤销已核实的配对。阈值分区的进、出流量可能与完整外边界重叠，避免与净流量重复合计。三维积分、压力测点、守恒与网格质量仍各自需要证据。

## What the reader verifies

- The desktop reads pointers and saved numeric arrays in a supported STAR-CCM+ 2510 archive. An explicit `FvRepresentation` remains supported. For `LatestMeshProxyRepresentation` the reader requires a direct typed reference to a completed FV target. The visible name alone has no authority. The source and target registries, last-target label, storage lengths, region totals, continuum ownership, wall group and finite-volume boundaries must agree. A surface-only, stale, nested, cyclic, ambiguous or unresolved link is held for review.
- The saved monitor, report, update method, normalization mode, physical dimensions, coordinate system, selected walls, force components and reference values are checked. Unicode names can provide role hints. An axis and its scope must also pass the physical checks. Coefficients in the saved series are not recomputed from a separately inferred freestream.
- Supported definitions include direct named scalar and vector references, a limited degrees-to-radians expression and signed sine/cosine basis vectors. The reader checks active owners, SI dimensions, expression records, bounded dependencies and cached values. Unknown expressions are never executed. Field changes, time-dependent selections and arbitrary parameter functions require independent evidence.
- The whole-wall fallback requires a saved steady state and common iteration indices through the saved step. In 3-D, an explicit pitch report can establish the signed lift direction when the freestream cross pitch axis matches the lift axis. The 2-D path checks the positive in-plane normal. Existing independently integrated external-flow reviews retain their qualified body selections. Force history can remain available without a renderable wall or plane.
- At most 32 report monitors and 32 equation monitors are inspected per inventory, with up to 6,000 retained points per curve. An over-budget report list cannot establish uniqueness through this fallback. Duplicate, reversed or nonconsecutive samples are never interpolated. Ineligible or incomplete residual columns are not assumed to be zero. Each accepted automatic residual is checked against its own saved raw values and factor.
- A synchronized history verifies samples and the current definition. It cannot establish that every earlier iteration used the same settings or that the solution is physically valid. SHA-256 binds the supplied artifacts for consistency checking and does not authenticate the source.

## Reproduce the synthetic regression

With Python 3.12 and Node 24, run `python -I -B -X utf8 tests/monitor_links.py` and `node tests/run.cjs` from the repository root. The first command constructs a small synthetic object graph in memory, exercises the packaged reader and passes the resulting records to the front-end checks. No proprietary archive is distributed.
