# CFDLens Desktop 0.4.0 · Windows x64

[中文说明](#中文说明) · [English](#english) · [Releases](https://github.com/lizhexian336/cfdlens/releases) · [Methods](https://github.com/lizhexian336/cfdlens/blob/main/MESH.md)

## 中文说明

**已有曲线却显示零步时**，在历史列表中选中原案例，点击“重开记录”。对原先因表征等问题排除监视器且原件未变的记录，软件会建立单独的复核记录。若原件已移动，请通过“一键工程分析”重新选取 SIM。打开“自动诊断 → STAR 监视器历史”，逐步核对 CL、CD、Cm 和分项，展开“排除原因与恢复方法”。存档时间序列、收敛筛查和独立积分分开判断。

1. 将 ZIP 完整解压到单独、可写的文件夹，或使用自解压版选择目标位置。双击 **CFDLens.exe**。默认中文，右上角可切换语言。电脑需要 Microsoft Edge WebView2 Runtime 和 .NET Framework 4.8，不必另装 Python、STAR-CCM+ 或模型客户端。这个便携包没有代码签名，下载后请核对发行页的 SHA-256。
2. **网格设计** 支持无案例离线计算。第一次打开可查看 DLR-F6 验算例。点击“新建”后填已知量、目标 Y⁺ 与局部长度，复核首层中心距和完整厚度，再选 A–D 四个方案。需要恰好满足目标总厚度时，用“限 r · 最少层数”。“复制 STAR-CCM+ 建议参数”只复制填写清单，不会向原工程写入设置。
3. 点击 **一键工程分析** 可选择最多 12 个已保存的 SIM、VTK、VTU、.foam 标记文件或支持的 star-run.json、star-export.json 受控导出清单。保留清单的配套文件。OpenFOAM 目录请选包含 system/controlDict 的工程根。右上角“打开数据”可读单份 CSV、OpenFOAM 日志、完整报告或计算单 JSON。
4. 批量读取逐个进行。先核对文件名，成功的记录会进入历史下拉框。用 **重开记录** 切换。只有设置且尚无结果的兼容 SIM 会转到“网格设计”。有场数据时，打开“网格设计”核对原生设置与求解后 Wall Y⁺。力矩参考长度经确认才用于 Re。待更新的操作需要另查实网格。
5. 在 **工况复核** 检查载荷、残差、压力及通量，再到 **自动诊断** 查看原始步号或网格位置、潜在影响、假设顺序和复验要求。停止条件满足和数值窗口通过是两个独立问题。测孔配对、网格独立性、物理模型与实验误差仍需分别核实。
6. 对可读取的体场选择 X、Y、Z 或斜切。位置用米，法向量用英文逗号分隔。也可选“随机位置”再点 **重新取面**。新截面另存记录，仍需原档及关联文件保持可读且未变。空平面、场缺失或内存不足时可先看既有记录。
7. **导出目录** 指向程序旁的 LocalData/Exports。网页、场值 CSV 和网格计算单会带时间戳另存。完整报告 JSON 和 PDF 由系统对话框另选新文件。计算单 JSON 只恢复设计输入。重新核对三维场须打开完整报告。复核摘要 JSON 不能代替它。

### Y⁺ 诊断联动

检测到可核实壁面场后，点“查看反算”。默认目标 1、范围 0–1.2、中心占比 0.5、最大增长率 1.2 是可更改的试算值。核实模型和总厚度后，点“联动网格设计”。B 保留名义首层，C 做局部试算，D 仅对照单点。若相邻单元没有唯一对面，先检查铺层，不要直接按峰值修改全局。旧历史补读只在原档匹配时另存一条 Y⁺ 记录。窗口中的工程状态与调整后的设计假设分开。

### 复杂几何

打开 **壁面分区设计**。可直接采用已选壁面组，也能用整机、车辆、内流道模板添加区域名称。只在有物理依据时填写局部发展长度或采用相同的 x。各区可以单独指定速度、剪应力、首层和总厚度。已核实的原始 Wall Y⁺ 可按面组返回云图定位。实际网格由原前处理软件的核心体网格与棱柱层控制生成，CFDLens 不要求手工绘制 O 型或 C 型拓扑。

## English

**If saved curves previously showed zero paired steps**, select the old entry and click Reopen. Eligible excluded results are re-read from the original unchanged SIM into a separate entry. If the source moved, use Analyze CFD case to select the SIM. See Automatic diagnosis → STAR monitor history for individual values, mesh ownership and recovery steps. Pairing alone cannot prove convergence.

Select **Inspect sizing** to review local Wall Y⁺. Verify the design band and the geometry. Use **Compare in Mesh design** for conditional near-wall settings. Reopening a compatible earlier record can add a separate Y⁺ copy if the source SIM still matches. The original record is retained.

1. Extract all files into a new writable folder. Open **CFDLens.exe** and choose **English**. This unsigned, portable package needs Microsoft Edge WebView2 Runtime and .NET Framework 4.8. Verify the download against the release SHA-256 file. The Python runtime is included.
2. Select **Mesh design** to work offline without a case. The DLR-F6 calculation is an editable example. Choose **New worksheet**, enter independent conditions, select the wall model and distinguish the centre distance from the full first height. Compare four plans, adjust the guides and export the input worksheet, complete layer CSV or HTML calculation. Copied STAR settings require manual verification.
3. Choose **Analyze CFD case** for up to 12 saved files. Supported inputs include SIM, VTK, VTU, .foam and compatible star-run.json and star-export.json manifests with their associated records. Use **OpenFOAM folder** for case roots. **Open data** handles individual CSVs, OpenFOAM text logs, full reports and mesh worksheet JSON.
4. Verify the displayed case after every import. A batch runs sequentially. Use **Reopen** for another record. In **Mesh design**, review eligible operation defaults, dirty flags, the reference length and any solved Wall Y⁺ distribution. A saved setup can have no solution. Automated mesh controls are limited to recognized STAR 2510 (20.06.007) data. Hyperbolic-tangent layers do not support geometric inversion.
5. Use **Review** and **Diagnosis** to inspect failure locations, missing evidence, competing hypotheses and recheck steps. Existing source messages may be in Chinese. For volume fields, choose an axis and position in metres, or use an oblique normal. **Read section** saves a separate result. Additional cuts require unmodified inputs and sufficient memory.
6. **Exports folder** opens LocalData/Exports. Local downloads get unique filenames. Use the native save dialog for the full report JSON or PDF. The review summary, full archive and worksheet have different purposes. Only the worksheet restores plan inputs. A full compatible archive is needed to reopen its stored fields.

## 数据与边界 / Local data

- 历史在 LocalData/History，界面列出最近 200 份。请将旧版和新版分开保存。升级前关闭应用后备份历史。不要把 LocalData 放进公开仓库。报告可能含路径、几何、工况和求解数据。
- History stays under LocalData/History. The selector shows the newest 200 entries. Make a private backup with the app closed before upgrading. Keep one working instance per installation. Exports can contain filenames, locations and engineering data. Inspect them before sharing.
- The direct reader uses compiled CPython 3.12 modules. Browser and desktop use the same JavaScript calculations. No solver, automatic repair, cloud inference or project editing is included. Results require engineering review. This release grants no general open-source license.
- [Windows guide and sources](https://github.com/lizhexian336/cfdlens) · [中文使用指南](https://github.com/lizhexian336/cfdlens/blob/main/README.zh-CN.md) · [Mesh formulas](https://github.com/lizhexian336/cfdlens/blob/main/MESH.md)
