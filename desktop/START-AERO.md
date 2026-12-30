# CFDLens Desktop 0.4.0 · Aero

## 第一次使用

将压缩包完整解压到有写入权限的本地文件夹。请保留同目录的 engine、runtime、ui 和 WebView2 运行文件。双击 CFDLens.exe。系统需要 Windows x64、.NET Framework 4.8 和 WebView2 Runtime。程序未做商业签名，可用配套 SHA-256 清单核查。请勿把整个目录覆盖到运行中的旧版。

1. 点击“一键工程分析”选择本地保存的 SIM、VTK、VTU 或支持的 STAR 导出文件。OpenFOAM 工程使用专用目录按钮。已有 JSON 复核记录、监视器 CSV、工程文件与日志用右上角“打开数据”。
2. 进入“云图 · 后处理”。“三维壁面”复核原面，勾选多个真实截面可“三维叠加”。拖动旋转、Shift 拖动平移，滚轮缩放，单击拾取。可隐藏部件和调整透明度。几何剖切滑块只改变可见范围，点击“新增真实截面”后才能取得新位置的实际场值。
3. 对有三维速度和体拓扑的记录，通过“计算三维梯度”取得当前截面邻域的梯度、涡量和 Q。“显示器”设置独立壁面字段。“矢量与流线”选择区域、种子和积分方向。“等值面”选择 Ma、Q 或可用体场。需要较多内存时缩小关注区域、减少种子或关闭不用的窗口。
4. 先在“网格体检”中检查实际体积网格，查看几何质量、输入阈值、原单元及邻域。可以按条件导出全部超限坐标。局部加密坐标仅供复核，没有自动改网格。选择“工程验证 → 工程审查 → MESH.YPLUS”跳到原面或近壁试算。
5. “发动机”按通过流方向选站。若有短舱内壁，先核对闭合的连通区域。贯通短舱的动量通量不能作为动力推力。对于独立转子环带数据，使用该页的独立转子试验导入入口。
6. “气动对比”保留已打开记录的系数摘要，支持添加完整报告和 DPW 测力表。检查马赫数、雷诺数、面积、内阻、力轴和窗口，再看阻力计数。已保存的压力表可在“云图 · 后处理”下方“翼面 Cp”导入。分隔文本包含表头，横坐标须为当地 x/c。
7. 在“视角与工程”中选择 1080p、2K 或 4K，导出 PNG、含光栅图的 SVG 或点击“加入工程报告”。“工程报告”可编辑标题、作者、日期、说明和图注。按需导出 DOCX、PDF、HTML、CSV 和 JSON。保存整个工程后可重新打开 .cfdproject。离线工程包含本地数据，禁止未经确认公开。
8. 桌面历史和临时缓存位于旁边的 LocalData。可在“导出目录”查看输出。历史存档通过记录编号重新打开，源 SIM 已变化时请重新导入。独立副本中的 LocalData/StartHere.txt 只指定本机的启动历史 ID。启动参数 --review 后接实际 32 位记录编号也可以定位该记录。

## What to check

Choose **Analyze CFD case** for a local archive. Inspect numerical and monitor evidence in **Verify**, geometry and local values in **3D post**, connected stations in **Propulsion**, matched coefficients in **Polars**, and the document in **Reports**. Calculations use local files. The application does not start STAR-CCM+, edit a SIM or certify design accuracy. Imported field snapshots are distinct from native, derived and display-interpolated values. A powered stage requires evidence beyond a flow-through nacelle.

## Public preview

本分支只提供公开样例和 363 份测试输入。原生体场作业需要本机兼容的 SIM。
