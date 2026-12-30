'use strict';
// One stated intervention per copy. The original file is never opened for write.
const fs=require('node:fs'),path=require('node:path'),assert=require('node:assert/strict');
const {author,index}=require('./library.cjs');
const {digest}=require('../../knowledge/schemas/validate.cjs');
function mutate(doc,operator){
 const v=structuredClone(doc),h=v.history;
 switch(operator){
   case 'pressure_offset':h.cdp[h.cdp.length-18]+=.012;break;
   case 'stale_step':v.integrity.fieldStep-=1;break;
   case 'duplicate_step':h.iteration[9]=h.iteration[8];break;
   case 'row_swap':{
     for(const col of [...['iteration','cl','cd','cdp','cdf','cm'].map(k=>h[k]),...h.equations.flatMap(x=>[x.values,x.raw])])
       if(col)[col[11],col[12]]=[col[12],col[11]];
     break;
   }
   case 'unit_error':v.quantities.area.unit='kg/s';break;
   case 'different_area':v.reference.components.cdp.area.value*=2;break;
   case 'different_speed':v.reference.components.cdf.speed.value*=.96;break;
   case 'nonfinite':h.cd[18]='Infinity';break;
   case 'short_segment':{
     for(const k of ['iteration','cl','cd','cdp','cdf','cm'])if(h[k])h[k]=h[k].slice(-49);
     for(const z of h.equations){z.values=z.values.slice(-49);if(z.raw)z.raw=z.raw.slice(-49)}
     break;
   }
   case 'missing_part':delete h.cdf;break;
   case 'missing_equation':v.review.requiredEquations=h.equations.map(q=>q.name);h.equations.pop();break;
   case 'damaged':v.integrity.complete=false;break;
   case 'linear_instead_of_outer':v.review.compareResiduals=true;h.equations.at(-1).kind='linear';break;
   case 'equal_area_unit':v.reference.components.cdp.area.value*=10000;v.reference.components.cdp.area.unit='cm²';break;
   case 'mass_offset':v.balance.mass.outward[0]+=10;break;
   default:throw Error('Unknown intervention');
 }
 return v;
}
function publish(inputRoot,parents){
 const plans=[
   ['M020_A04',14,'pressure_offset','单个样本的压差分项偏置 +0.012'],
   ['M020_A04',51,'stale_step','只将保存场标签减 1'],
   ['V1-tyres',47,'duplicate_step','复制第 9 行时间索引'],
   ['V1-tyres',46,'row_swap','交换第 12、13 个完整样本'],
   ['V1-tyres',45,'unit_error','参考面积错误声明为 kg/s'],
   ['DLR13',16,'different_area','压差阻力分项参考面积加倍'],
   ['DLR13',18,'different_speed','剪切分项参考速度减少 4%'],
   ['DLR13',48,'nonfinite','总阻力一行替换为 Infinity 标记'],
   ['01',6,'short_segment','只保留 49 个连续样本'],
   ['01',14,'missing_part','删除摩擦分项，必须弃判','abstain'],
   ['M020_A04',8,'missing_equation','保留原始方程目录但缺最后一列'],
   ['M020_A04',52,'damaged','将完整性状态标成截断'],
   ['M020_A04',9,'linear_instead_of_outer','将一个指标误标线性残差并要求共同绝对比较'],
   ['DLR13',16,'equal_area_unit','只变换面积单位，不改变物理量','negative'],
   ['DUCT-1400',40,'mass_offset','一个外向通量增加 10 kg/s']
 ];
 for(const [key,n,operator,name,label='positive']of plans){
   const x=parents.find(t=>t.key===key),parent=path.join(inputRoot,'cases',x.file);
   const bytes=fs.readFileSync(parent);assert.equal(digest(bytes),x.source_sha);
   const o=JSON.parse(bytes),v=mutate(o,operator);
   const payload=Buffer.from(JSON.stringify(v,null,2)+'\n');
   const target='D-'+operator+'.json',f=path.join(inputRoot,'cases',target);
   if(!fs.existsSync(f))fs.writeFileSync(f,payload,{flag:'wx'});else assert.ok(payload.equals(fs.readFileSync(f)));
   const parentRef={uri:'local://cases/'+x.file,sha256:x.source_sha,kind:'parent_input',locator:'$'};
   author(n,'D-'+operator.toUpperCase().replaceAll('_','-'),v,{type:'D',title:key+' · 受控副本 · '+name,role:label==='positive'?'fault':label==='abstain'?'missing':'counterexample',
       note:name,label,scope:x.scope,domain:x.domain,grade:'单一干预与父输入可重演',confidence:'核对父文件、干预算子和完整子输入摘要。',
       origin:'controlled_injection',family:'physical-'+x.project,group:'physical-'+x.project,source:'verification/fixtures/injections.cjs · '+operator,
       anchors:[parentRef,...x.anchors],inputURI:'local://cases/'+target,inputDigest:digest(payload),status:'REFERENCE',
       limits:['只改变已核查的信号副本。不是重新求解的物理故障，不计作新的工程。'],
       injection:{operator,parent_sha256:x.source_sha,parent:parentRef.uri},delta:{before:x.source_sha,after:digest(payload),changed:name}});
   assert.equal(digest(fs.readFileSync(parent)),x.source_sha);
 }
 return index();
}
if(require.main===module){
 const folder=process.env.CFDLENS_EVIDENCE_ROOT;
 if(!folder||!process.argv[2])throw Error('Specify a private evidence root and reviewed parent catalogue');
 const manifest=publish(folder,JSON.parse(fs.readFileSync(process.argv[2])));
 console.log(manifest.items.length,manifest.sha256);
}
module.exports={mutate,publish};
