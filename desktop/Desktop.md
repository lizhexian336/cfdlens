# CFDLens Desktop 0.2.0 · Windows x64

[中文说明](#中文说明) · [Browser demo](https://cfdlens.lizhexian336.chatgpt.site) · [Releases](https://github.com/lizhexian336/cfdlens/releases)

## First run

1. Download the Windows ZIP from the release and extract it into a new writable directory. Alternatively, run the self-extractor and choose a parent directory. Keep the whole folder together. This is a portable app. No administrator account or separate Python installation is required.
2. Open **CFDLens.exe**. The first view is an included example, not the result of your own run. Click **Open SIM / VTK** in the top toolbar and select a saved, stationary file. You may select up to 12 files. For OpenFOAM choose the case root using **OpenFOAM folder**.
3. Wait for your filename and saved step to appear. A batch runs sequentially. The most recent successful result opens automatically. Use the history dropdown and **Reopen** for another case. If a read fails, check the error and current filename before interpreting the screen.
4. Expand **Engineering checks** for evidence. Compatible external-flow records show up to 20 checks, 10 points each. A high score does not establish convergence or physical validation. The original engineering messages are retained in Chinese.
5. If volume data are available, select X, Y or Z, enter a position in meters and click **Read section**. **Random position** fills a candidate coordinate. For an oblique plane, enter three comma-separated normal components and a signed distance from the origin in meters. Recutting creates another local record. The original score refers to the initial analysis.
6. **Full report JSON** saves the desktop record. **Save review HTML** exports the browser-style review of the displayed quantities. The separate **Open data** button accepts monitor CSV and compatible report JSON without launching the archive reader.

## Scope and limits

- Windows x64 with .NET Framework 4.8 and Microsoft Edge WebView2 Runtime. The application is unsigned. Verify downloads against SHA256SUMS.txt. Follow your organization's security policy.
- Read-only extraction was tested on saved STAR-CCM+ 2510 external-flow SIMs. Reading a supported archive does not start a solver or execute macros. The application does not run GPU solves. There is no Siemens software or solver license in this distribution.
- Available fields and scores depend on saved arrays, region structure, force references and monitors. Not all SIM versions, partition layouts, models or boundary types are supported. Additional readers accept selected VTK/VTU volumes and OpenFOAM cases. Unsupported or unverified evidence may yield diagnostics only.
- Sections come from the first eligible volume. An empty plane or low RAM may block a fresh section. Existing reports remain available. A history entry can require the original file at the same location to obtain a new section. Keep at most one active copy per working folder.
- History is stored under LocalData/History beside the executable. The selector lists the newest 200 entries. Keep LocalData private. Reports may contain original paths, geometry and proprietary data. Back up LocalData with the app closed before replacing the installation. The GitHub distribution contains no user history.
- The desktop analysis engine is supplied as compiled CPython 3.12 modules in engine.zip. The build script checks the Python embedded distribution and WebView2 SDK by SHA-256. The desktop reader is a separate component from the browser app. No open-source license is granted.

## 中文说明

1. 下载 Windows x64 压缩包，全量解压到可写目录，或运行自解压程序选择上级目录。双击 CFDLens.exe，右上角切换中文。无需另装 Python，电脑需要 WebView2 运行时和 .NET Framework 4.8。
2. 点击左侧“导入 SIM / VTK”，选择已保存、当前没有写入的原档。一次最多选 12 个。OpenFOAM 选工程根目录。右上角“打开数据”用于曲线 CSV 和兼容的报告 JSON。
3. 确认显示的文件名已经变为自己的工况。展开“工程评分与诊断”。只对证据结构适用的外流场记录给出 200 分制初筛。缺证、残差不满足、实验条件不匹配都需要继续复核。
4. 对可读取的体场，选择方向，输入坐标或点“随机位置”，再点“重新取面”。斜切时法向量用英文逗号分隔，距离以米计。历史下拉框可重开记录，新切面会另存。
5. 完整报告 JSON 与网页摘要用途不同。源文件路径和场值可能包含敏感信息，分享前请检查。软件记录保存在程序旁边的 LocalData 中。
6. 这是未签名的本地只读版，已用 STAR-CCM+ 2510 运输机和车辆存档实测。不能启动 GPU 求解、自动改模或代替工程签发。不同版本及复杂多物理存档需要另行验证。
