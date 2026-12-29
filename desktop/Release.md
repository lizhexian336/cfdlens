## 网格设计与自动诊断 / Mesh design and local diagnosis

- 同一个程序内完成来流换算、首层与边界层估算、四套棱柱层方案对照和仿真结果复核。六种交互图随输入更新。
- 已识别的 STAR-CCM+ 2510 存档可显示原生设置和求解后 Wall Y⁺ 分布。缺失和待更新项分别提示。支持的 OpenFOAM 日志和既有结果可在本地核查。
- 桌面版默认中文，可切换英文。请完整解压 Windows x64 ZIP，双击 **CFDLens.exe**。使用新文件夹保留上版及历史。
- **Download the Windows x64 ZIP** and extract it to a writable directory. The optional Extract.exe unpacks the same payload. Both downloads are unsigned. Verify SHA256SUMS.txt before use. Requires WebView2 Runtime and .NET Framework 4.8.
- Review first-cell sizing, geometric stacks and saved fields. Investigate abnormal monitor windows with original values and recheck instructions. This is a local read-only workflow. It does not run STAR-CCM+ or any other solver.

[Desktop guide](https://github.com/lizhexian336/cfdlens/blob/main/desktop/Desktop.md) · [Mesh calculation](https://github.com/lizhexian336/cfdlens/blob/main/MESH.md) · [Try in your browser](https://lizhexian336.github.io/cfdlens/?page=mesh)
