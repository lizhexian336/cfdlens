# 航空工程工作区与接口

## 版本和数据流

本地版本是 CFDLens Desktop 0.4.0 · Aero。沿用 0.4.0 的报告和规则接口，并为附加场和工程回放分别定义版本。旧版 R2 可独立运行。工作区保存原始报告的字节身份、物理量定义与源实体编号。

| 边界 | 实现 | 约束 |
| --- | --- | --- |
| 本地宿主 | desktop/Desktop.cs、bridge.js | 固定 WebView2 本地来源，原生记录 ID 和摘要完成往返核验后才允许新取面。进程取消、进度和历史分开管理 |
| 离线读档 | desktop/worker.py 与 engine.zip 中的既有读取器 | 读取命名的文件，按作业写新记录。原始工程只读。脚本不连接在线 STAR 会话 |
| 定义核对 | monitor_links.py、curve_identity.py、engineering_meta.py | 验证连续体、有限体积表示、报告选面、来流轴和采样索引。完整样本一致时才能折叠重复视图 |
| 壁面与切片 | polygon_wall.py、post_fields.py、flight_fields.py、lean_slice.py | 原生面和体单元映射、三维几何及二维原始面分开。显示三角片不用于原始统计 |
| 全体积作业 | native_stencil.py、volume_job.py、Stencil.cs、VolumeTopology.cs、Isosurfaces.cs、Trajectories.cs、VolumeQuality.cs | 用原档计算合法偏移。只处理已核实的区域。可复用体心、核对邻居、导出全体积超限坐标 |
| 数据层 | io.js、post-data.js、flight-data.js、engineering-data.js | 按源文件、保存步、网格和区域分别核对，限制解压长度、递归深度、行数与输入数量 |
| 工程判断 | engineering*.js | 规则和证据与画面解耦。不同核验任务分别标明已判定、未决、缺失、不适用 |
| 交互与后处理 | post-render.js、flight-ui.js、field-geometry.js、aero-core.js、polar-core.js、duct-core.js、rotor.js | 画面和积分各有独立数据对象。渲染可抽样，原始数值口径固定 |
| 交付 | report-files.js、report-workspace.js、flight-exports.js、desktop/package.py | 报告可单独查看，工程包能恢复本地字段和场景。公开候选包禁止夹带 LocalData 或私有案例包 |

## 数据标准

主输入契约为 CFDLens.EngineeringData/1。source、geometry、model、mesh、boundaries、quantities、reference、axes、trace 和 history 分开保存。其中 quantity 保留 value、unit、from、si、si_unit、conversion 和 problem。原始值和换算值同时保留。缺失并非零。

- 同一归档内的原始体单元编号是从 0 起算的存储索引。二维 ProstarCellIndex 使用存档本身的键。索引不与渲染三角形、CSV 行号或不同分区的局部编号混用。
- 多分区依据 nInteriorArray、nElementArray 和映射表，把重复引用还原到唯一拥有者。补充场还要与实际保存的压力、温度或速度列逐项还原。多分区测试覆盖两个已有存档，未对所有 STAR 版本承诺兼容。
- 排序网格摘要保留对象编号。布局摘要额外核对坐标、面宽、顶点顺序、体单元对和边界定义，可用于工况曲线的布局匹配。单元对单元的证据门槛更高，仍要求原始排序、位置和坐标约定相符。
- COMPARABLE、CONDITIONALLY_COMPARABLE、NOT_COMPARABLE、INSUFFICIENT_EVIDENCE 对应特定比较目的。前提不足时只列原始差值。马赫数和攻角同时改变时，禁止单变量归因。
- 原生支持包括合格 STAR 2510 归档、既有 OpenFOAM 工程和日志、已有 VTK/VTU 体数据、FoamLab.Result/1、显式列名的 CSV 和工程 JSON。Fluent、SU2、DIMAXER 保留适配位置。它们的原始工程未做接入验证。

## 场函数与网格

压力以 Pa 计，温度以 K 计，速度以 m/s 计。无重力、定比热理想气体，且原始热力学量和参考系成立时，静压绝对值为 pabs = pg + pref。局部动压为 ρ|V|²/2。绝对总压为 p₀,abs = pabs [1 + (γ−1)Ma²/2]^(γ/(γ−1))，总温为 T₀ = T + |V|²/(2cp)。总压取 p₀,abs − pref，有重力或其他参考系时需要另行核实。STAR 2510 安装手册 Pressure 页的标识为 GUID-2779FCA1-0A09-434F-A1E9-511E8639AEC5。相关推导见 [NASA 等熵关系](https://www.grc.nasa.gov/www/k-12/airplane/isentrop.html)。

熵增以同一组成的静态来流为参考，Δs = cp ln(T/T∞) − R ln(pabs/p∞)。没有熵零点时保留相对量。参考见 [NASA 气体熵](https://www.grc.nasa.gov/www/k-12/airplane/entropy.html)。局部雷诺数按存档壁距或已核实参考长度标明口径。湍流量优先读原始存储。只在实际求解且保存了相应两方程场的模型上读入 k 和比耗散率。SA 的工作变量不能冒充 k。

- 几何体心来自有向多面体矩。用真实共享面邻接按体心距离平方倒数加权，求解三维最小二乘梯度。秩亏留空，边界只有单侧邻域。非正交、薄层单元、强间断会增加梯度误差。独立检查用 SVD 对照，不能据此推断物理精度。见 [Mavriplis 的非结构网格梯度研究](https://ntrs.nasa.gov/citations/20040070704)。
- 涡量为 ∇×V。Q 使用 0.5 (‖Ω‖² − ‖S‖²)，Ω 和 S 分别是速度梯度张量的反对称和对称部分。该定义与可压缩流中包含散度的第二不变量有差别。见 [速度梯度及涡结构判据研究](https://www.oist.jp/sites/default/files/img/pages/units/fm/chakraborty-pinaki-pubs/vortex_identification_jfm05.pdf)。
- 等值面由真实体心、共享顶点和面心构成的四面体线性求交。共享顶点采用邻接单元体心距离倒数加权。退化或方向不符的四面体不参与，报告单列遗漏数量。一次完整显示上限为 775,000 片，超出后为标明的抽样预览，可改用局部范围。面积为已提取片的总面积。截面和壁面着色的插值只用于显示。
- 三维流线按给定种子位置和立体角检查定位单元。速度在当前单元和面邻居之间反距离加权，沿单位速度采用二阶中点积分。每一段先行跨面核验，遇边界停止。若定位有疑点则减半步长，仍不可靠时停止。流线管半径是图形选项，不能当成真实流束边界。二维流线使用投影速度，壁面流线使用切向剪应力。
- 面有效性按朝外面面积占比，正交质量按最小夹角余弦，偏斜角取最大法向夹角，体积变化取相邻体积比的低值，几何长宽比为最大体心至面心距离除以最小法向高度。各量有独立标签。STAR 原生 Cell Quality 要有同源编号、单位和字段的导出表。全域判据支持用户修改。
- 层柱要求唯一对面、相同端面顶点数及兼容侧面。存储的棱柱标识只用作成员证据。首层和总厚度按起始壁面内法向投影，歧义处保留空值。没有正向几何缓存时，不对坏体积周围重建可靠流线。

## 内流与气动

正方向从上游指向下游。逐片计算 ṁ = Σρ(V·n)A，正反分别取量，净值为两者之差。总压和总温仅对正向质量流量加权。报告中列出反向流量和回流面积占比。局部框按截面真实多边形裁剪。完整内流通道另需所有暴露边都通过原面交段和相邻单元验证。角向以面内 U 为零角，朝 V 增大。

站间恢复系数取 Pt₂/Pt₁，损失取 (Pt₁−Pt₂)/q₁，q₁ 按进口面积加权。局部恢复以自由来流总压为分母。速度均匀性按 1−面积平均绝对偏差/(2|平均速度|)。60° 扇区畸变使用 10° 相位步距、按片元形心分箱和平均动压归一化，作为筛查估计，不作认证测耙标准。参见 [NASA 进气道性能](https://www.grc.nasa.gov/www/k-12/airplane/inleth.html)。

折合流量取 ṁ√(Tt/Tref)/(Pt/Pref)，折合转速取 N/√(Tt/Tref)。修正参考温压可编辑，默认 288.15 K 和 101325 Pa。转子试验归算采用独立的数据身份。NASA TP-2879 的两个环带加权矩输入已经过标准日折合，不重复折合。压气机和涡轮的理想功比按实测压比和温比求解，仅限明确的绝热、定比热、无引气条件。参见 [NASA 压气机](https://www.grc.nasa.gov/www/k-12/airplane/compth.html)、[涡轮](https://www.grc.nasa.gov/www/k-12/airplane/powtrbth.html) 与 [Rotor 67 原报告](https://ntrs.nasa.gov/citations/19900001929)。

通量差按两站 Σ[ρ(V·n)V + (pabs − pamb)n]A 的差计算。贯通式短舱不是完整发动机控制体。未知外力、旁路、燃油、功和环境压力时不报告发动机净推力。见 [NASA 推力方程](https://www1.grc.nasa.gov/beginners-guide-to-aeronautics/thrust-force/)。

当前 DPW 参考以实际站位、翼面、当地弦长配对。第七列 −Cp 反号，未匹配端点不外推。内阻台架面积 0.1454 m²，Ma = 0.75 的单短舱 CDint 为 0.00058。折算为一个半模短舱、0.0727 m² 时是 11.6 counts。未明确天平修正步骤时不自动扣除。详见 [DPW 风洞测量和内阻表](https://www.aiaa-dpw.org/Workshop2/wind_tunnel_data.html) 与 [DPW 勘误](https://www.aiaa-dpw.org/Workshop2/correction_log.txt)。

## 资源与边界

读取进程一次执行一个作业，逐页或逐块取数。体心缓存和几何质量缓存按来源、保存步和网格身份核对，可单独清理。全体积拓扑任务目前限制 170 万单元、500 万顶点和明确的内存预算，截面梯度路径可在合格存档上处理 220 万单元。热场单文件限 1 GiB。工程归档限制记录 128 MiB、工程头 32 MiB，插图最多 10 张。单项失败保留旧记录与来源摘要。
