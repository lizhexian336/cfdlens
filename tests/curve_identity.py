"""A second rendering of a known monitor is not a second monitor."""
import sys,copy
from pathlib import Path
sys.path.insert(0,str(Path(__file__).resolve().parents[1]/'desktop'))
from curve_identity import collapse
h='1'*64
p=dict(monitor_id=10,report_id=7,report_name='总阻力系数',report_type='ForceCoefficientReport',representation_id=3,
       system='LabCoordinateSystem',raw_direction=[1,0,0],axis=[1,0,0],freestream_direction=[1,0,0],force_option=2,
       reference={'area':2},iteration_first=1,iteration_last=2,total_samples=2,samples=2,retained_tail=False,
       unit='1',acceptance=False,save_sha256=h,parts=[dict(name='wing',native_name='fluid.wing',region_id=2,
         boundary_id=3,fv_boundary_id=7,face_count=10)],monitor_name='总阻力',basis='independent body scope')
a=dict(group='aero',key='cd',projection=p,unit='',source='test #10',points=[[1,.01],[2,.02]],label='Cd')
g=copy.deepcopy(a);g['key']='projection_10';g['label']='投影'
b=g['projection'];b.pop('basis');b['parts'][0]['name']=b['parts'][0].pop('native_name')
b.update(monitor_name='总阻力监视器',usage='PROJECTION_ONLY',reason='partial body',definition_records={'Direction':11},coordinate_system_id=1)
case=dict(kind='STAR-CCM+',curves=[g,a])
d=copy.deepcopy(case)
assert collapse(d,h)==1 and d['curves']==[a]
assert d['native_curve_aliases'][0]['descriptor']['projection']==b
assert collapse(d,h)==0 and d['curves']==[a]
changes=[
 lambda t:t[0]['points'][0].__setitem__(1,.010000000001),
 lambda t:t[0].update(source='other'),lambda t:t[0].update(unit='N'),
 lambda t:t[0]['projection']['parts'][0].update(name='duct'),
 lambda t:t[0]['projection']['parts'][0].update(face_count=11),
 lambda t:t[0]['projection']['parts'][0].update(fv_boundary_id=99),
 lambda t:t.append(copy.deepcopy(t[0])),
 lambda t:t.append(dict(projection=dict(monitor_id=200,report_id=7)))]
for key in ('monitor_id','report_id','representation_id','axis','save_sha256','force_option','reference',
            'iteration_first','samples','system','total_samples','definition_records','usage','coordinate_system_id','report_type','raw_direction'):
    changes.append(lambda t,k=key:t[0]['projection'].update({k:None}))
for mutate in changes:
    d=copy.deepcopy(case);mutate(d['curves']);old=copy.deepcopy(d)
    assert collapse(d,h)==0 and old==d
assert collapse(copy.deepcopy(case),'2'*64)==0
d=copy.deepcopy(case);d['monitor_review']=dict(state='paired')
assert collapse(d,h)==0
print('PASS: identical alias + idempotence, paired-window exclusion, source digest and',len(changes),'conflicts')
