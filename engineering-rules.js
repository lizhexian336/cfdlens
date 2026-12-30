/* The decision engine is separate from the case catalogue and the oracle.
 * A version describes thresholds, input interpretation and scope. */
'use strict';
(function(root){
 const version='ed-0.4.0.3';
 const groups={
  CONV:['定常收敛与迭代记录','Steady histories','数值稳定和局部物理解可能不同步','检查迭代段、载荷漂移、残差尺度和守恒项，再取独立窗口。','迭代控制变化','写出节奏或归一化变化','NASA-ITER'],
  FORCE:['有符号载荷与参考量','Signed loads','不同定义的合计或归因可能失效','对齐报告部件、方向、分量、面积与动压，重算相同索引的分项和。','选面范围或力轴不一致','参考量、相位或独立附加力不同','LOAD-ALGEBRA'],
  MESH:['网格与壁面','Mesh / wall','局部壁面量或空间离散误差可能改变结论','检查原始面、层数和法向间距，保留同族网格及各级迭代误差。','局部尺度或网格控制不合适','层削减、几何差异或计算未充分稳定','GRID-SCOPE'],
  SHOCK:['外流场截面候选','External-flow sections','位置判读会影响压力积分和分离复核','回看物理 Cp 曲线、外流速度及法向、密度和总压。核实采样与网格尺度。','局部压缩或恢复','插值噪声、驻点或转捩影响','GAS-JUMP'],
  THERMAL:['能量、质量与热力学','Control-volume and gas checks','控制体或热力状态未闭合时不宜使用效率及损失结论','核对参考压力、温度定义、原始场、源项、边界方向与储存项。','边界量或材料状态定义不同','局部限制器、热源或截断时刻不同','BALANCE'],
  DATA:['证据身份与结构','Identity and integrity','错误关联可使数值看似合理但失去物理意义','保留原件，核对保存步、单位、摘要和唯一实体键，重新导出最小必要数据。','采样范围、标签或单位冲突','重启、旧缓存或不完整传输','PROVENANCE'],
  BENCH:['受控基准','Controlled benchmarks','少量匹配点不能代表全部工况或整个模型','复查参考出处、边界、坐标、覆盖分母及数值误差。','离散误差或模型偏差','工况修正或测量位置不一致','NASA-GCI']
 };
 // Key | Chinese | English | required inputs | operational criterion | risk | optional inputs.
 const specification=`CONV.LOADS_FLAT_RESIDUAL_HIGH|载荷平稳但方程残差超限|Stable loads, high residuals|history.cl history.cd history.equations review.residualLimit|至少 150 步，末 50 步载荷满足原有极差和漂移线，已核实归一化方程峰值仍越限|FAIL|balance.mass
CONV.DRIFT|残差衰减而载荷仍在漂移|Residual reduction with load drift|history.cl history.cd history.equations|至少一条方程首尾四分窗均值下降超过 65%，升力或阻力仍超过漂移线|FAIL|history.cdp
CONV.PERIODIC|残差有重复迭代模式|Repeated residual pattern|history.equations|末段至少 3 个周期，相关峰、半周期反相及两半振幅联合核对|WARNING|history.iteration
CONV.DIVERGING|残差末段持续放大|Persistent residual growth|history.equations|末四分窗均值放大逾 25 倍且最近 8 次至少 6 次上升，尾段中位数继续放大|FAIL|history.cl
CONV.STALLED|高残差平台|High residual plateau|history.equations review.residualLimit|末 50 步振幅不足末段均值的 2% 且已核实的归一化残差持续在限值以上|WARNING|history.cd
CONV.SHORT|稳态历史过短|Short steady history|history.iteration model.regime|当前末段少于 150 个连续步|WARNING|history.segments
CONV.RESTART|声明的重启段有缺口或交叠|Restart gap or overlap|history.iteration history.segments|段界处索引重叠、倒退或不连续|WARNING|integrity
CONV.EQUATIONS|启用方程残差缺失|Required equation missing|review.requiredEquations history.equations|已声明的方程未在历史中逐项找到|WARNING|model
CONV.SCALE|混用残差尺度|Mixed residual definitions|history.equations review.compareResiduals|请求绝对比较但混合线性、原值或不同归一化定义|WARNING|history.equations.factor
CONV.REGIME|时间口径与评价方法冲突|Incompatible time basis|model.regime review.windowKind|物理时间和稳态窗口错配|FAIL|history.time
FORCE.PRESSURE|压差阻力波动主导|Pressure-driven variation|history.cd history.cdp history.cdf|闭合后压力标准差超过摩擦的两倍且对总量协方差为正|WARNING|forceRegions
FORCE.FRICTION|摩擦阻力波动主导|Friction-driven variation|history.cd history.cdp history.cdf|闭合后摩擦标准差超过压力的两倍且对总量协方差为正|WARNING|mesh.walls
FORCE.CANCEL|压差与摩擦的变化相抵|Pressure and friction cancel|history.cd history.cdp history.cdf|两分量变化显著，协方差为负且抵消率至少 65%|WARNING|forceRegions
FORCE.CLOSURE|总阻力与两分量不闭合|Component sum mismatch|history.cd history.cdp history.cdf|逐步误差超过 10⁻⁷ + 10⁻⁵ × 三项绝对值最大者|FAIL|reference.components
FORCE.DIRECTION|力轴与来流或正向不符|Force-axis mismatch|axes.flow axes.drag axes.lift|阻力同向、升力正交，若有正展向则校验三轴手性|FAIL|axes.span
FORCE.AREA|分项参考面积不同|Reference area mismatch|quantities.area reference.components|SI 面积差异超过 10⁻⁶ 相对容差|FAIL|reference.basis
FORCE.EXTENT|半全模型参考口径冲突|Model and area basis mismatch|geometry.extent reference.basis reference.loadMultiplier|按声明的半全范围检查积分载荷倍率|FAIL|quantities.area
FORCE.NORMALIZER|分项速度或密度不同|Reference velocity or density differs|quantities.rho quantities.speed reference.components|同一组报告的参考速度或密度超过 10⁻⁶ 相对容差|FAIL|axes
FORCE.RATIO|升阻比与分量不一致|Inconsistent lift-to-drag ratio|history.cl history.cd history.ld|同一步申报值与带符号 CL/CD 不符，近零分母暂不判断|WARNING|reference
FORCE.ANGLE|来流与所给攻角不符|Incidence convention mismatch|axes.convention axes.flow quantities.alpha|在明确规定的流向平面内角差超过 10⁻⁴ rad|WARNING|quantities.beta
MESH.YPLUS|已读取的 Y⁺ 越过给定范围|Y-plus outside declared target|mesh.walls|仅比较同壁面已有的求解或可追溯复算值|WARNING|mesh.yplusMethod
MESH.HEIGHT|中心距与首层厚度疑似混用|First-cell height convention|mesh.firstLayer|按声明中心比换算后与输入完整高度不符|WARNING|mesh.walls
MESH.COVERAGE|边界层覆盖不足风险|Layer coverage risk|mesh.prism.height mesh.prism.delta mesh.prism.minCoverage|适用假设已核实，H/δ 低于用户线|WARNING|mesh.prism.mode
MESH.GROWTH|棱柱层增长过快|Excessive geometric growth|mesh.prism.mode mesh.prism.rate mesh.prism.maxRate|仅几何增长模式，实际增长率高于所给上限|WARNING|mesh.firstLayer
MESH.ZONES|统一控制与分区目标冲突|Wall zone targets conflict|mesh.walls mesh.commonControl|多壁面区间不存在共同交集且仍共用控制|WARNING|mesh.walls.mode
MESH.QUALITY|原始网格检查报警|Mesh log has failures|mesh.quality|完整网格检查有明确失败或警告计数|WARNING|mesh.id
MESH.TREND|全局加密趋势异常|Nonmonotonic refinement|gridStudy.levels|同工况同族全局网格的变化反向或扩大，须另核迭代误差|WARNING|gridStudy.systematic
MESH.INDEPENDENCE|缺少同族网格或迭代证据|Missing grid study inputs|gridStudy.levels gridStudy.required|要求空间验证但级别、全局加密、工况匹配或迭代核实资料缺失。外推资格另查 BENCH.GRID|WARNING|gridStudy.observable
SHOCK.SINGLE|单一压升候选区|Single pressure-rise candidate|signals|同一站侧有一个持续压升和独立外流或压缩证据|WARNING|signals.mach
SHOCK.MULTIPLE|多压升候选区|Multiple pressure-rise candidates|signals|在同一站侧内合并相邻尖峰后仍有多段|WARNING|signals.pressure
SHOCK.RECOVERY|普通亚声速恢复形态|Subsonic recovery pattern|signals|外流全程亚声速，存在宽缓恢复且无孤立尖峰|WARNING|signals.density
SHOCK.OBLIQUE|下游仍超声速的候选区|Supersonic downstream candidate|signals|外流前后马赫数均大于一，持续压升仍保留|WARNING|signals.normalMach
SHOCK.NOISE|孤立压强尖峰|Isolated pressure impulse|signals|单点偏离两邻点并迅速回到邻域水平|WARNING|signals.pressure
SHOCK.MOTION|匹配快照间候选位移|Matched location change|snapshots|同一采样线唯一匹配候选位置变化超过给定弦长比例|WARNING|history.cd
SHOCK.COLOCATION|压升与低剪切区共现|Rise and reversing shear overlap|signals|同一截面候选附近有原始负流向摩擦，不直接推断因果|WARNING|signals.cf
SHOCK.STAGNATION|前缘压升有驻点干扰风险|Leading-edge interference|signals|压升中点落在前缘保护区内，不能直接判激波|WARNING|signals.mach
THERMAL.T|非正绝对温度|Nonpositive absolute temperature|quantities.temperature|静温按 SI 换算后不大于零|FAIL|quantities.totalTemperature
THERMAL.STATE|非正绝对压力或密度|Nonpositive pressure or density|quantities.pressure quantities.rho|至少一项绝对静压或密度不大于零|FAIL|quantities.gauge
THERMAL.HOT|局部静温超过独立上限|Local high temperature|thermal.maximum thermal.limit thermal.basis|使用明确给定、同单位的调查线|WARNING|locations
THERMAL.MASS|质量控制体不平衡|Mass imbalance|balance.mass|绝对净外向通量加储存减源的残量除以出入绝对流量均值，和申报限值比较|FAIL|boundaries
THERMAL.ENERGY|能量控制体不平衡|Energy imbalance|balance.energy|边界能流、储能率、净热功源按同一正向核对，限值须显式声明|FAIL|boundaries
THERMAL.KIND|总静温关系不符|Total and static temperature conflict|quantities.temperature quantities.totalTemperature quantities.gamma quantities.mach|同站定比热理想气体滞止关系，允许 10⁻⁴ 相对偏差|WARNING|thermal.sameStation
THERMAL.DATUM|压力基准不一致|Gauge and absolute pressure conflict|quantities.gauge quantities.datum quantities.pressure|同一零点下表压加参考静压等于绝对静压|FAIL|reference.pressureDatum
DATA.MISSING|明确要求的字段缺失|Required input absent|review.requiredFields|仅检查明确声明的必需字段，数值零视为已提供|WARNING|trace
DATA.UNITS|量纲或单位不符|Invalid physical units|quantities|按白名单和维度核验原始单位及可复算的 SI 表示|FAIL|trace
DATA.ORDER|同段时间轴倒退|Nonmonotone history|history.iteration|未标记的同段内时间或步号倒退|FAIL|history.segments
DATA.DUPLICATE|同一段索引重复|Duplicate index|history.iteration|同一段内的时间或迭代标签重复|FAIL|history.segments
DATA.NONFINITE|出现非有限数值|Nonfinite value|history.cd|原始量包含非有限数值、非法值或其常见文本表示|FAIL|quantities
DATA.IDENTITY|原始记录配对冲突|Incompatible record identity|comparison|几何身份冲突或严格同快照摘要矛盾|FAIL|source.sha256
DATA.MESH|不同网格按同编号配对|Cell identity mismatch|comparison|逐格比较请求指向两份不同网格|FAIL|mesh.ordering
DATA.STEP|保存场与监视器步号不同|Field and monitor mismatch|integrity.fieldStep integrity.monitorStep|监视器末步与场保存步不符|FAIL|integrity.logStep
DATA.DAMAGED|摘要矛盾或记录截断|Corrupt or truncated data|integrity|明确截断，或实际摘要与预登记摘要不符|FAIL|source.sha256
DATA.EXPRESSION|活动属性表达式无法求值|Invalid active expression|integrity.expressions|非空活动定义及其原生编译状态同时指向语法错误|FAIL|trace
DATA.CHECKPOINT|求解日志晚于最后保存场|Log exceeds checkpoint|integrity.logStep integrity.fieldStep|日志终点大于保存步，日志尾部不能作为已保存解|WARNING|integrity.monitorStep
BENCH.PAIRED|对照测点未完全覆盖|Incomplete reference coverage|taps|记录有效测点数，证据冲突未覆盖点需人工检查|WARNING|benchmark
BENCH.GRID|三网格外推未通过|Grid extrapolation not qualified|gridStudy.levels|要求正阶、同族系统加密和渐近比在 0.90 至 1.10 之间。即便通过也不自动认定网格无关|WARNING|gridStudy.dimension
MESH.PEAK|压力系数超过复核上限|Surface Cp above a stated limit|pressureAudit|声明的同一原面集内存在超过相应 Cp 复核线的点|WARNING|locations`;
 const overrides={
  'CONV.LOADS_FLAT_RESIDUAL_HIGH':['整体载荷短窗可能对局部误差不敏感','终止标准可能只检查末值','检查超限方程峰值前后原始值和因子，核对另一完整时间窗。'],
  'FORCE.CANCEL':['变化方向相反的分量令总量趋稳','参考力轴、采样频率或额外分量不同','分开核查压差与剪切历史，在相同作用面重积分，逐窗重复筛查。'],
  'DATA.EXPRESSION':['属性表达式中含不可解析输入','非活动旧节点仍带上次解析状态','先判定当前数值或表达式是否生效，再查表达式记录。仅在独立副本重录并核实重开值。'],
  'MESH.YPLUS':['实际第一层或局部摩擦与设计条件不同','使用了不同 Y⁺ 定义或局部网格被截断','先查原面和相邻单元，再按该区域的目标值进行局部网格反算。'],
  'SHOCK.MOTION':['候选在同一测线上移动','分裂、合并或弱波归属不清','核对各快照边界及索引。定常迭代差异不能解释为真实时间振荡。']
 };
 const rules=specification.split('\n').map(line=>{
   const [id,zh,en,keys,criterion,severity,optional]=line.split('|'),category=id.split('.')[0];
   const [scope,scopeEn,impact,action,cause,other,basis]=groups[category],custom=overrides[id]||[];
   return Object.freeze({id,version,category,zh,en,scope,scopeEn,required:keys.split(' '),optional:optional.split(' '),criterion,
    basis,severity,impact,causes:[custom[0]||cause],alternatives:[custom[1]||other],recommendation:custom[2]||action,
    counterexample:'knowledge/index/catalog.json · '+id+' · counterexample/control',cases:'by target '+id,
    verification:'verification/oracle + regression result by target '+id});
 });
 const api={version,rules,byId:Object.freeze(Object.fromEntries(rules.map(r=>[r.id,r])))};
 if(typeof module!=='undefined'&&module.exports)module.exports=api;else root.CFDEngineeringRules=api;
})(globalThis);
