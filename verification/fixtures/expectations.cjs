'use strict';
/*
 * Reviewed assertions. This file and its inputs are fixed BEFORE the system
 * under test is invoked. No production rule, normalizer or adapter is loaded.
 * The first column is the scenario number in the verification specification.
 */
const lines=`01|CONV.LOADS_FLAT_RESIDUAL_HIGH|载荷平稳而归一化残差超限|history.cl history.cd history.equations review.residualLimit|载荷末窗合格且至少一条有依据的方程峰值超限|仅有未归一化原值不能套用相对残差限值
02|CONV.DRIFT|残差衰减而载荷漂移|history.cl history.cd history.equations|方程量级下降且后半窗载荷均值仍移动|相同均值的周期变化不单凭极差判为均值漂移
03|CONV.PERIODIC|迭代残差存在重复周期|history.equations|持续多周期且存在半周期反相证据|单次尖峰和单调变化不等于周期
04|CONV.DIVERGING|残差末段持续放大|history.equations|尾段连续数级抬升且没有回落|孤立尖峰后恢复不应判持续发散
05|CONV.STALLED|残差在限值以上停滞|history.equations review.residualLimit|高位几乎恒定|限值内平台不触发停滞风险
06|CONV.SHORT|用于稳态判定的历史过短|history.iteration model.regime|定常载荷连续记录不足最低长度|物理时间记录不套用定常步数要求
07|CONV.RESTART|求解重启后历史断开|history.iteration history.segments|明确的重启标记伴随间断或重叠|无重启动证据的乱序不归因于重启
08|CONV.EQUATIONS|必要方程未记录|review.requiredEquations history.equations|已知需要的方程不在清单中|等温模型未启用能量方程
09|CONV.SCALE|归一化口径混用|history.equations review.compareResiduals|同一绝对判据被用于不等价的归一化|只保留原值并分开评价
10|CONV.REGIME|时间定义和判据不符|model.regime review.windowKind|定常筛查用于非定常数据|伪时间序列不证明物理振荡
11|FORCE.PRESSURE|压差阻力波动主导|history.cd history.cdp history.cdf|已闭合的压力分量波动显著占优|较大均值本身不能证明主导波动
12|FORCE.FRICTION|摩擦阻力波动主导|history.cd history.cdp history.cdf|已闭合的剪切分量波动显著占优|压差与剪切变化相当
13|FORCE.CANCEL|阻力分量变化相互抵消|history.cd history.cdp history.cdf|两个显著分量反向变化而总量变化小|两个分量同向变化
14|FORCE.CLOSURE|总阻力与阻力分项不闭合|history.cd history.cdp history.cdf|至少一行超过事先规定的逐点闭合容差|有符号负分项可以完全闭合
15|FORCE.DIRECTION|报告轴与受力方向不符|axes.flow axes.drag axes.lift|阻力轴不沿来流或升力不垂直|坐标旋转后力轴和来流一起变换
16|FORCE.AREA|参考面积不一致|quantities.area reference.components|同一系数定义使用不同面积|显式面积单位换算后相等
17|FORCE.EXTENT|选面范围与半全模型口径不符|geometry.extent reference.basis|未补偿的半模载荷用了全模面积|显式精确的面积或载荷补偿
18|FORCE.NORMALIZER|参考速度或密度不一致|quantities.speed quantities.rho reference.components|动压使用的速度或密度不同|分量均使用相同的参考量
19|FORCE.RATIO|升阻比口径异常|history.cl history.cd history.ld|同一行声明的升阻比和分量不符|负升力的升阻比也可以一致
20|FORCE.ANGLE|攻角与来流坐标约定矛盾|quantities.alpha axes.flow axes.convention|按已声明约定反算的攻角不符|角度单位和坐标方向必须先变换
21|MESH.YPLUS|实测或复核的 Y⁺ 偏离目标|mesh.walls|有来源的壁面数值越过该壁面的目标|不把设计预计值当成求解实测
22|MESH.HEIGHT|首层中心距和完整高度混用|mesh.firstLayer|实填高度与目标中心距误作同一量|非 0.5 中心比例需按声明处理
23|MESH.COVERAGE|棱柱层覆盖不足风险|mesh.prism.height mesh.prism.delta mesh.prism.minCoverage|总厚度与参考边界层比值低于给定下限|强分离下的平板估算不能当作实测
24|MESH.GROWTH|几何层增长率过大|mesh.prism.mode mesh.prism.rate mesh.prism.maxRate|实际几何增长率高于设计上限|双曲正切控制不当作几何比
25|MESH.ZONES|多个壁面的目标条件不同|mesh.walls|各壁面允许区间互不相交且用了统一控制|已分区设置不触发统一配置冲突
26|MESH.QUALITY|网格质量警告|mesh.quality|原生检查有失败项或超限指标|负面的文件名不构成求解器警告
27|MESH.TREND|网格加密趋势异常|gridStudy.levels|同族系统加密结果出现非单调或扩大变化|局部加密不参与三档全局趋势
28|MESH.INDEPENDENCE|缺少网格收敛依据|gridStudy.levels gridStudy.required|要求空间验证但水平不足或不具可比性|仅声明评估用途时不推断已网格无关
29|SHOCK.SINGLE|单一跨声速压升候选|signals|单个可靠压升区间有外流可压缩证据|低速平滑回升不判候选
30|SHOCK.MULTIPLE|多个分离的压升候选|signals|两个互相分开的压升区间|相邻陡点只组成一个候选
31|SHOCK.RECOVERY|普通亚声速压力恢复|signals|外流低于声速且呈宽缓压力恢复|无滑移壁面零马赫数不能代替外流测量
32|SHOCK.OBLIQUE|下游仍超声速的压升候选|signals|上下游外流仍超声速且存在压升|总马赫数无跨越不作为排除条件
33|SHOCK.NOISE|非持续压力尖峰|signals|尖峰随即回落，缺少持续压升|持续压升不作孤立噪声
34|SHOCK.MOTION|多保存步候选位置变化|snapshots|匹配候选位移超限|单个保存步无法判断位置变化
35|SHOCK.COLOCATION|压升和负摩擦区共现|signals|同位置压升与局部反向剪切同时出现|远离候选的反向剪切不能归因
36|SHOCK.STAGNATION|前缘驻点压升干扰|signals|受前缘保护区限制的压升|前缘以外的压力恢复另行核查
37|THERMAL.T|非正绝对温度|quantities.temperature|静温按 K 换算后非正|低于摄氏零度可以是正绝对温度
38|THERMAL.STATE|绝对压力或密度非正|quantities.pressure quantities.rho|绝对压力或密度非正|负表压并非负绝对压力
39|THERMAL.HOT|异常局部高温|thermal.maximum thermal.limit|局部静温超过独立给定的上限|没有能源假设时不使用绝热上限
40|THERMAL.MASS|质量控制体不平衡|balance.mass|外向净通量加储存减源项超出给定门槛|可由储存或质量源解释的通量差
41|THERMAL.ENERGY|能量控制体不平衡|balance.energy|边界能量通量与热功源和储存不闭合|缺热流或功项时不得假定为零
42|THERMAL.KIND|总温和静温混用|quantities.temperature quantities.totalTemperature quantities.mach quantities.gamma|定比热适用条件下不满足滞止关系|存在额外热源或跨站比较时不能套用
43|THERMAL.DATUM|表压与绝对压力零点混用|quantities.pressure quantities.gauge quantities.datum|静表压加零点压力不等于绝对静压|总压不能作为静表压换算零点
44|DATA.MISSING|声明必需的数据缺失|review.requiredFields|声明必需的输入为空|数值零不等于缺失
45|DATA.UNITS|单位和物理量不符|quantities|原始单位与声明量纲不能互换|毫米与米、kPa 与 Pa 可正确换算
46|DATA.ORDER|时间或迭代索引乱序|history.iteration|顺序倒退且未声明分段|明确重启段不得伪造单调标签
47|DATA.DUPLICATE|重复保存步|history.iteration|同一运行段内出现重复索引|重启交叠需要单独归段
48|DATA.NONFINITE|非有限输入|history.cd|NaN 或无穷大不进入数值计算|合法的科学计数法是有限值
49|DATA.IDENTITY|不同工况错误配对|comparison|来源几何或配对键矛盾|文件名相同不证明来源相同
50|DATA.MESH|不同网格按原单元号直接配对|comparison|网格摘要不同且申请逐点匹配|已核实物理测孔可在不同网格上分别插值
51|DATA.STEP|保存场与监视器步号不符|integrity.fieldStep integrity.monitorStep|场和监视器末步不同|不能把日志后续步视为保存场
52|DATA.DAMAGED|报告摘要不符或内容截断|integrity|实际校验失败或记录明确不完整|缺少摘要与摘要不匹配分开`;
module.exports=Object.freeze(lines.split('\n').map(line=>{
 const [n,id,title,needs,fact,against]=line.split('|');
 return Object.freeze({n:+n,id,title,needs:needs.split(' '),fact,against,category:id.split('.')[0],
   measure:id.startsWith('SHOCK.')?'pattern':id.startsWith('DATA.')?'integrity':'fault'});
}));
