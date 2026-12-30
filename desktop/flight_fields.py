"""Read-only cell columns and derived quantities for the aerospace viewer.
Offsets come exclusively from the selected native finite-volume storage.
"""
import math, struct
from adapters import volume_star as star
from adapters.star_archive import Archive,integer,number,decode
from adapters.monitor_links import require

NATIVE={'mu_t':'TurbulentViscosity','mu_eff':'EffectiveViscosity','enthalpy':'StaticEnthalpy',
        'tke':'TurbulentKineticEnergy','omega':'SpecificDissipationRate','total_h':'TotalEnthalpy','prism_code':'PrismLayerCells'}
def integer_storage(slots,group,key,count):
    a=slots.a
    row=slots.record(group,key,'SimpleStorage<Integer4>',count)
    ref=row['dataKey']
    require(a.low<=ref<a.offset,'层标识偏移无效')
    a.file.seek(ref);header=decode(a.file.readline(512));begin=a.file.tell()
    require(header.get('ClassName')=='Array' and header.get('Type')=='Integer4' and header.get('sizeof<T>')==4 and
        header['nElements']==count and begin+4*count<=a.offset,'层标识类型或长度不符')
    require(all(begin+4*count<=x or ref>=y for x,y in slots.claims),'层标识数据区重叠')
    slots.claims.append((int(ref),begin+4*count));slots.claims.sort()
    return begin

def offsets(a,group,n,requested=None,witness=None):
    slots=star._Slots(a)
    part=slots.partitions(group,n)
    if part.n!=1 or part.ghosts:
        # Array order = all owned cell records. Do not use rank-local IDs.
        require(part.total==n and sum(part.owned)==n,'多分区单元数量未核实')
        if witness is not None:
            ids,values=witness;verified=0
            for label,col in [('pressure','Pressure'),('temperature','Temperature'),('density','Density'),
                              ('u','U_Velocity'),('v','V_Velocity'),('w','W_Velocity')]:
                if label not in values:continue
                actual=gather(a.file,slots.field(group,col,'d',n),'d',ids)
                require(actual==values[label]['values'],'多分区截面原值无法逐格还原 · '+label)
                verified+=1
            require(verified>=4,'多分区截面原值不足，拒绝绑定附加场')
    names=a.rec(group)['map'];out={};bad={}
    for key,name in NATIVE.items():
        if requested is not None and key not in requested:continue
        if name not in names:continue
        try:
            at=integer_storage(slots,group,name,n) if key=='prism_code'else slots.field(group,name,'d',n)
            out[key]=dict(offset=at,storage=int(names[name]),field=name,format='i' if key=='prism_code' else 'd')
        except (KeyError,ValueError,TypeError,IndexError,ArithmeticError)as exc:
            bad[key]=str(exc)[:150]
    return out,bad

def gather(file,at,code,ids):
    """Read only pages containing requested entities. Restore face-piece order."""
    op=struct.Struct('<'+code);w=op.size
    values={};prev=-1;data=None
    for key in sorted(set(ids)):
        page=key//4096
        if page!=prev:
            prev=page;file.seek(at+page*4096*w)
            data=file.read(4096*w)
        value=op.unpack_from(data,key%4096*w)[0]
        require(math.isfinite(value) and abs(value)<1e55,'原生字段有非有限或无效哨兵值')
        values[key]=value
    return [values[i] for i in ids]

def gas_reference(values,out):
    ref=values.get('gamma') or {};typ=ref.get('field')
    cp=(ref.get('inputs')or{}).get('cp')
    if typ=='SpecificHeatProperty.ActiveMethod' and number(cp) and cp>0 and out.get('R',0)>0 and cp>out['R'] and math.isclose(
        cp/(cp-out['R']),out.get('gamma',0),rel_tol=1e-9):
        out['cp_gas']=cp
    for k in ('TRef','S','muRef'):
        entry=values.get(k)or{}
        if number(entry.get('value'))and str(entry.get('field')).startswith('SutherlandLaw.'):out[k]=entry['value']

def enrich(path,g,result,r):
    ids=g['cell_ids'];count=g['volume_cell_count'];fields=result['fields']
    require(0<len(ids)<=150000 and all(integer(i)and 0<=i<count for i in ids),'截面索引不完整或超出预算')
    with Archive(path)as a:
        require(a.release=='2510 (20.06.007)','原生补充场暂仅验证 2510')
        active=[v for v in star._active(a)if v[0]==g['selection']]
        require(len(active)==1,'未唯一绑定体区域')
        _,region,fv,pc=active[0]
        require(a.rec(fv)['CellCount']==count and a.rec(a.ids('SimulationIterator')[0])['CurrentIteration']==g['step'],'原生单元数或保存步不同')
        cg=a.link(fv,'cells')
        models=sorted(a.typ(i) for i in a.links(a.link(pc,'ModelManager')))
        rows,bad=offsets(a,cg,count,witness=(ids,g['fields']))
        src={}
        two=any('KOmega' in key or 'KEpsilon' in key or 'SstK' in key or 'KETurb' in key for key in models)
        if not two:
            for key in ('tke','omega'):rows.pop(key,None)
        for k,t in rows.items():
            try:
                f=gather(a.file,t['offset'],t['format'],ids)
                if k=='prism_code':require(all(0<=i<100000 for i in f),'棱柱层标志存在无效编码')
                if k in ('tke','omega'):require(all(x>=0 for x in f),'原生湍流量有负值，需检查原始求解状态')
                fields[k]=f;src[k]=dict(field=t['field'],record=t['storage'],count=count)
            except (IndexError,ValueError,ArithmeticError,struct.error)as e:bad[k]=str(e)[:100]
    result['native']=dict(columns=src,models=models,continuum=pc,region=region,missing=bad)
    v={k:x['values']for k,x in g['fields'].items()}
    def put(k,cols,fn):
        if not all(c in v or c in fields for c in cols):return
        out=[]
        for items in zip(*(fields[c] if c in fields else v[c] for c in cols)):
            try:
                y=fn(*items);out.append(y if number(y) and abs(y)<1e55 else None)
            except (TypeError,ValueError,ArithmeticError):out.append(None)
        if any(x is not None for x in out):fields[k]=out
    put('dynamic',['density','speed'],lambda rho,s:.5*rho*s*s if rho>0 else None)
    if r.get('mu',0)>0:
        put('mu',['density'],lambda _:r['mu'])
    elif r.get('muRef',0)>0 and r.get('TRef',0)>0 and r.get('S',-1)>=0:
        put('mu',['temperature'],lambda t:r['muRef']*(t/r['TRef'])**1.5*(r['TRef']+r['S'])/(t+r['S']) if t>0 else None)
    put('mu_ratio',['mu_t','mu'],lambda t,m:t/m if m>0 else None)
    put('re_wall',['density','speed','wall_distance','mu'],lambda rho,u,h,m:rho*u*h/m if m>0 and h>=0 and rho>0 else None)
    if r.get('L',0)>0:
        put('re_ref',['density','speed','mu'],lambda rho,u,m:rho*u*r['L']/m if m>0 and rho>0 else None)
    if r.get('cp_gas',0)>0 and r.get('P',0)>0 and r.get('T',0)>0:
        put('delta_s',['temperature','p_abs'],lambda t,p:r['cp_gas']*math.log(t/r['T'])-r['R']*math.log(p/r['P']))
    if 'Pref'in r and not any('Gravity' in name for name in models):
        put('pt_gauge',['pt'],lambda z:z-r['Pref'])
    if r.get('pt_infty',0)>0:
        put('pt_recovery',['pt'],lambda z:z/r['pt_infty'])
        if r.get('q',0)>0:put('pt_loss',['pt'],lambda z:(r['pt_infty']-z)/r['q'])
    if 'mu_eff'in fields and 'mu_t'in fields and 'mu'in fields:
        delta=max((abs(m0-m1-m2) for m0,m1,m2 in zip(fields['mu_eff'],fields['mu_t'],fields['mu'])
                  if number(m0)and number(m1)and number(m2)),default=None)
        result['viscosityClosurePaS']=delta
    result['thermoBasis']='constantCp'if r.get('cp_gas') and 'IdealGasModel' in models else 'unverified'
