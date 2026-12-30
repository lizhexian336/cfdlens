'use strict';
const fs=require('node:fs'),path=require('node:path');
const {csv,table,escape:e,show}=require('../../engineering-report.js');
const split=['partition','type','measurement','domain','solver','target','records','groups','run','labelled','TP','TN','FP','FN','positiveWithheld','negativeWithheld',
   'unlabelled','expectedAbstentions','precision','recall','f1','falsePositiveRate','falseNegativeRate','decisionCoverage','conservativeRecall','evidenceCoverage','abstentionRate','elapsedMs'];
const types={A:'实验对照',B:'真实求解器记录',C:'公开数值基准',D:'受控注入副本',E:'人工构造',F:'未决异常'};
const pct=x=>Number.isFinite(x)?(100*x).toFixed(2)+'%':'—';
function overview(s){
 const labels={1:'输入和身份',2:'数值复算',3:'物理与不变量',4:'预登记诊断',5:'格式与求解器接口',6:'基准与原件',7:'历史版本回放'};
 const scope=s.selection;
 const brief=Object.entries(scope).filter(([k,v])=>v!=null&&v!==false).map(([k,v])=>k+' · '+v).join(' / ')||'all';
 const summary=s.summary;
 const metrics=s.metrics.byOrigin.map(x=>[x.partition,types[x.type],x.measurement,x.records,x.groups,x.labelled,
    [x.TP,x.TN,x.FP,x.FN].join(' / '),pct(x.precision),pct(x.recall),pct(x.f1),pct(x.falsePositiveRate),pct(x.falseNegativeRate),
    pct(x.decisionCoverage),pct(x.evidenceCoverage),pct(x.abstentionRate)]);
 const byRule=s.metrics.byRule.map(x=>[x.partition,x.type,x.target,x.records,x.labelled,[x.TP,x.TN,x.FP,x.FN].join(' / '),pct(x.f1),pct(x.abstentionRate)]);
 const errors=s.failures.map(x=>[x.id,x.outcome,x.reason]);
 const cards=[['案例记录',summary.cases.total],['符合预期',summary.cases.pass],['案例不符',summary.cases.fail],['缺失数据',summary.cases.missing],['独立断言',summary.assertions.total],['外部测试组',summary.commands.total]];
 const levels=s.levels.map(x=>['L'+x.level,labels[x.level],x.state,x.pass,x.fail,x.missing,x.skipped,x.scope]);
 const body=`<header><span>CFDLens　/　${e(s.software)}　/　Verification</span><strong>${e(s.state)}</strong></header>
 <h1>工程诊断回归核验</h1><p>${e(s.time.utc)}　·　${e(brief)}　·　规则 ${e(s.ruleVersion)}　·　数据集 ${e(s.dataset)}</p>
 <div class="cards">${cards.map(([k,v])=>`<div><small>${e(k)}</small><b>${e(v)}</b></div>`).join('')}</div>
 <p class="note">核对的是预登记场景和工程证据。正确检出超限也属于测试通过。未标注案例、公开算例和缺证样本不进入二元有效判定分母。不同来源、划分和评价任务分开统计，未汇总为产品准确率。</p>
 <h2>七层验证</h2>${table(['层次','目标','状态','通过','失败','数据缺失','跳过','范围'],levels)}
 <p>每层状态只覆盖右侧范围。格式一致性不证明两个求解器已独立求得相同流场。测孔误差复算正确也不代表实验精度通过。</p>
 <h2>按来源与任务划分</h2>${table(['划分','来源','任务','条数','组数','有标签','TP / TN / FP / FN','Precision','Recall','F1','FPR','FNR','判定覆盖','证据覆盖','弃判率'],metrics)}
 <p>“—”表示分母为空。构造样本的分布由测试设计决定。正负类尚未独立抽样标注，不能外推真实误报率或漏报率。故障、状态模式和数据一致性各自计数。详见 metrics.csv，含全部分组与保守召回。</p>
 ${s.offTarget?.length?'<h2>对照样本中的额外告警</h2><p>正常对照仅对预登记的单条规则成立。其他告警尚未逐项标注真伪，作为额外复核负担单独列出。</p>'+
   table(['划分','来源','可读取对照','其他规则告警的记录数','缺失','其他规则与出现次数'],s.offTarget.map(t=>[t.partition,t.type,t.controls,t.withOtherAlerts,t.missing,Object.entries(t.others).map(([k,n])=>k+' × '+n).join(' / ')||'—'])):''}
 ${s.performance?.length?'<h2>真实输入的性能</h2><p>独立子进程，顺序执行。总用时包含进程启动、读取与诊断。峰值为该进程的最大常驻集，不含图形窗口。无时间序列时不填写步数。</p>'+
    table(['输入','求解器','格式','MiB','行或步','读取 ms','含进程启动 ms','峰值 MiB'],s.performance.map(t=>[t.key,t.solver,t.format,+(t.bytes/1048576).toFixed(2),t.rows,Math.round(t.readMs),Math.round(t.wallMs),+t.peakMiB.toFixed(1)])):''}
 ${s.externalMesh?.overall?'<h2>OpenFOAM 原生网格日志 · H2 修复后重放</h2><p>单独计数。首次接入有 9 项解析错误和 16 项弃判。修复导入层后的重放检查如下，不能充当新一次盲测。</p>'+table(['来源组','去重日志','TP','TN','FP','FN','弃判','读取错误'],s.externalMesh.byFamily.map(x=>[x.group,x.records,x.TP,x.TN,x.FP,x.FN,x.abstained,x.error])):''}
 <h2>失败和缺证</h2>${errors.length?table(['项目','状态','原因'],errors):'<p>本次运行没有未处理的失败或缺失项。</p>'}
 ${s.native?.length?'<h2>桌面原始存档回归</h2><p>逐一从本机原档只读分析，再重开、复核和导出。每组的 checks.json 单独保存原始摘要与计时。</p>'+
   table(['案例','状态','配对步数','CL','CD','Cm','已检查','读取秒'],s.native.map(r=>[r.case,r.state,r.count,r.last?.cl,r.last?.cd,r.last?.cm,r.passedChecks,r.steps?.find(x=>x.op==='analyze')?.ms/1000])):''}
 <h2>版本与可复现性</h2>${table(['属性','记录'],[['Git',s.git.commit],['分支',s.git.branch],['源码 SHA-256',s.git.snapshot],['数据集 SHA-256',s.datasetSHA256],['标签 SHA-256',s.truthSHA256],
 ['平台',s.environment.platform+' / '+s.environment.arch+' / '+s.environment.node],['总用时',show(s.elapsedMs)+' ms'],['验证主进程峰值',show(s.peakRSSMiB)+' MiB（不含子进程）'],['文件校验数',s.verifiedFiles]])}
 <details open><summary>历史结果差异</summary>${s.historical?.length?table(['输入','0.3.0','当前','样本','新增','消失'],s.historical.map(x=>[x.name,x.old,x.now,x.count,x.additions.join(' / '),x.lost.join(' / ')])):'<p>本次筛选未包含历史回放。</p>'}</details>
 <details><summary>独立测试命令与计时</summary>${table(['任务','结论','毫秒','返回码','说明'],s.commands.map(z=>[z.name,z.status,Math.round(z.ms),z.exit,z.note]))}</details>
 <details><summary>按规则分组</summary>${table(['划分','类','规则','样本','标签','TP / TN / FP / FN','F1','弃判率'],byRule)}</details>
 <details><summary>全部记录与预期</summary>${table(['ID','来源','场景','标签','预测','测试','用时 ms'],s.results.map(z=>[z.case_id,z.type,z.name,z.label,z.decision,z.outcome,+z.ms.toFixed(3)]))}</details>
 <p>同目录内的 JSON 提供逐条断言、命令证据、运行环境、输入校验值及分层统计。只读复核，未进行 CFD 求解。</p>`;
 return `<!doctype html><html lang="zh-CN"><meta charset="UTF-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline';base-uri 'none';form-action 'none'"><title>CFDLens · 独立核验</title><style>
 body{font:15px/1.65 system-ui,'Microsoft YaHei';color:#14384c;max-width:1450px;margin:auto;padding:26px}
 h1{font-size:32px;margin-bottom:4px}header{display:flex;justify-content:space-between;color:#02766c;font-weight:700}header strong{background:#e2f5f1;padding:5px 16px;border-radius:7px}table{border-collapse:collapse;font-variant-numeric:tabular-nums;width:100%;font-size:13px}th,td{text-align:left;padding:9px 11px;border-bottom:1px solid #dde7ef}th{background:#edf5f7;position:sticky;top:0;white-space:nowrap}td{max-width:720px;overflow-wrap:anywhere}.er-scroll{overflow:auto;max-height:550px}.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(155px,1fr));gap:8px;margin-top:18px}.cards div,.note{background:#f0f7f8;padding:16px}.cards b{display:block;font-size:24px;color:#05665c}p{color:#445e71}.note{border-left:4px solid #047c72}summary{font-weight:700;cursor:pointer;margin:14px 0}h2{font-size:21px;margin-top:28px}@media print{.er-scroll{max-height:none;overflow:visible}th{position:static}}
 </style><body>${body}</body></html>`;
}
function save(folder,s){
 const write=(name,text)=>fs.writeFileSync(path.join(folder,name),text,{flag:'wx'});
 write('report.json',JSON.stringify(s,null,2));
 write('report.html',overview(s));
 const columns=['case_id','partition','type','measurement','group','domain','solver','target','label','decision','outcome','status','available','required','reason','ms','runtimeMs','input','record'];
 write('cases.csv',csv([columns,...s.results.map(t=>columns.map(k=>t[k]))]));
 write('failures.csv',csv([['id','outcome','reason'],...s.failures.map(f=>[f.id,f.outcome,f.reason])]));
 write('metrics.csv',csv([['slice',...split],...Object.entries(s.metrics).flatMap(([key,v])=>v.map(t=>[key,...split.map(k=>t[k])]))]));
 const perf=['key','domain','solver','format','bytes','rows','digest','manifest','readMs','totalMs','wallMs','peakMiB'];
 write('performance.csv',csv([perf,...(s.performance||[]).map(t=>perf.map(k=>t[k]))]));
 write('off-target.csv',csv([['case_id','type','partition','target','target_status','other_alerts'],
   ...s.results.filter(t=>t.role==='control'&&t.label==='negative').map(t=>[t.case_id,t.type,t.partition,t.target,t.status,t.alerts?.filter(k=>k!==t.target).join(' | ')??'missing'])]));
 write('comparison.csv',csv([['case','baseline','current','old_input','new_input'],...s.delta.map(f=>[f.id,f.before,f.after,f.inputBefore,f.inputAfter])]));
}
module.exports={save};
