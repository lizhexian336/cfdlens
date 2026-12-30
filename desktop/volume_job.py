"""Bounded read-only 3D requests. Plan addresses are derived from the local
SIM through the pinned STAR reader. The client never supplies a file offset."""
import hashlib,os,struct,json,subprocess,tempfile,math,time,zlib,base64
from pathlib import Path
import native_stencil as stencil
import flight_fields as flight
from adapters import volume_star as star
from adapters.star_archive import Archive,number,integer
from adapters.monitor_links import require
from model import sha
from post_fields import packet,identity,plane_bytes

MIB=1048576
def cell_columns(a,cfg,region):
    matches=[x for x in star._active(a)if x[1]==region]
    require(len(matches)==1,'区域不是唯一活动体网格。')
    _,_,fv,pc=matches[0];nc=cfg['nc']
    cells=a.link(fv,'cells');attrs=a.rec(cells)['map']
    raw,missing=flight.offsets(a,cells,nc)
    for key,label in [('prism_code','markers'),('mu_t','mut')]:
        cfg[label]=raw.get(key,{}).get('offset',0)
    slots=star._Slots(a)
    for label,col in [('temperature','Temperature'),('wallDistance','WallDistance')]:
        cfg[label]=slots.field(cells,col,'d',nc)if col in attrs else 0
    groups=list((int(k[1:]),b)for k,b in star._boundaries(a,region,fv).items()if b['face_count'])
    require(len(groups)+1==len(cfg['blocks'])and not cfg['blocks'][0]['boundary'],'面分组结构不一致')
    cfg['blocks'][0].update(tag=0,wallStart=-1)
    for blk,(tag,b)in zip(cfg['blocks'][1:],groups):
        require(blk['n']==b['face_count'] and blk['boundary'],'边界面数量不匹配')
        blk.update(tag=tag,wallStart=-1)
    names=sorted(a.typ(v)for v in a.links(a.link(pc,'ModelManager')))
    return raw,groups,names

def options(req,cfg,r,raw,models):
    task=req['task']
    require(task in ('traces','iso','quality','inspect'),'未知三维请求')
    cfg['task']=task
    def get(k,low,high,kind=number,default=None):
        z=req.get(k,default);require(kind(z) and low<=z<=high,'设置超出支持范围 · '+k);return z
    if task=='inspect':
        cfg['inspect']=get('cell',0,cfg['nc']-1,integer)
    if task not in('traces','iso'):return
    constant='IdealGasModel'in models and 'StationaryModel'in models and r.get('cp_gas',0)>0
    refs=['gamma','R','Pref','Pg','q','T','L','mu','pt_infty','P','cp_gas']
    cfg['thermo']=[r.get(k,0.) for k in refs]
    if not constant:cfg['thermo'][0]=0.
    if task=='traces':
        seeds=req.get('seeds',[])
        require(isinstance(seeds,list)and 0<len(seeds)<=192 and all(isinstance(x,list)and len(x)==3 and
           all(number(t)and abs(t)<1e8 for t in x)for x in seeds),'需提供 1 至 192 个三维米制种子点')
        cfg.update(seeds=seeds,sign=get('sign',-1,1,integer,0),step=get('step',1e-9,1e5),length=get('length',1e-8,1e7),
                   maxSteps=get('maxSteps',1,10000,integer))
        require(all(cfg['variables'][2:]),'需保存真实三维速度分量')
        require(len(seeds)*cfg['maxSteps']*(1 if cfg['sign'] else 2)<=90000,'种子数 × 步数 × 方向数超过 90000，请缩小请求')
        return
    name=req.get('field')
    choices=set('speed mach u v w pressure temperature density wall_distance cp p_abs dynamic tt pt pt_gauge delta_s pt_recovery pt_loss re_ref mu_t mu_eff tke omega enthalpy total_h grad_p grad_rho grad_v qcriterion vort'.split())
    choices.update(k+'_'+a for k in ['p','rho','u','v','w'] for a in 'xyz')
    require(name in choices,'当前原档无可靠的该标量体场。')
    if name in ('pt','tt','mach','pt_gauge','pt_recovery','pt_loss','delta_s'):
        require(constant and cfg['temperature'],'需要定比热理想气体、静止坐标和真实温度场。')
    deps={'pt':('Pref',),'pt_gauge':('Pref',),'pt_recovery':('Pref','pt_infty'),'pt_loss':('Pref','pt_infty','q'),
          'delta_s':('Pref','P','T'),'cp':('Pg','q'),'p_abs':('Pref',),'re_ref':('L','mu')}
    require(all(k in r and (k in ('Pref','Pg')or r[k]>0)for k in deps.get(name,())),'缺失相符的压力、气体或雷诺数参考量。')
    if name=='pt_gauge':require(not any('Gravity' in v for v in models),'有重力场时需核对静水压项')
    if name in ('tke','omega'):
        require(any(any(t in k for t in ('KOmega','KEpsilon','SstK','KETurb'))for k in models),'当前模型没有已核实的两方程湍流场。')
    if name in ('mu_t','mu_eff','enthalpy','total_h','tke','omega'):
        require(name in raw,'原生体场未存储 · '+name);cfg['rawColumn']=raw[name]['offset']
    box=req.get('box')or[]
    require(isinstance(box,list)and(len(box)==0 or len(box)==6 and all(number(x)for x in box) and
           all(box[i]<box[i+1] for i in [0,2,4])),'筛选盒应按 Xmin, Xmax, Ymin, Ymax, Zmin, Zmax 输入。')
    cfg.update(field=name,iso=get('iso',-1e35,1e35),limit=get('limit',500,110000,integer,50000),box=box)

def setup(d,path,job,cache,executable,callback):
    s=d['desktop_source'];receipt=d['volume_frame']['receipt']
    require(receipt['source']==s and sha(path)==s,'原档摘要已变化，请重新分析。')
    region=int(receipt['selection'][1:]);step=receipt['step']
    with Archive(path)as a:
        cfg=stencil.plan(a,region,step)
        raw,groups,names=cell_columns(a,cfg,region)
    options(job,cfg,identity(d),raw,names)
    surf=d.get('surface')or{}
    lookup={x['boundary_id']:x for x in surf.get('groups',[])if 'boundary_id'in x}
    if surf.get('sha256')==s and surf.get('region_id')==region and surf.get('step')==step:
        for grp in cfg['blocks'][1:]:
            b=lookup.get(grp['tag'])
            if b is not None:
                require(b['count']==grp['n'],'壁面映射数量不一致')
                grp['wallStart']=b['start']
    nc=cfg['nc']
    mark=hashlib.sha256(f'{stencil.VERSION}:{s}:{region}:{step}:{nc}'.encode()).hexdigest()
    old,meta=stencil.checked_cache(cache,mark,s,nc)
    if not old:
        stencil.extract(path,s,region,step,[0],cache,callback,executable)
        old,meta=stencil.checked_cache(cache,mark,s,nc)
    require(old and meta['orientation']==1 and not meta.get('invalid'),'没有通过几何闭合核验的同源体心。请检查负体积和退化面。')
    cfg.update(select=[0],centres=str(old),reuse=True)
    estimate=(cfg['nv']*48+nc*255+sum(g['n']*26+4*g['links']for g in cfg['blocks']))//MIB+120
    return cfg,dict(source=s,step=step,region=region,cells=nc,vertices=cfg['nv'],budgetMiB=estimate,
        patches=[dict(id=i,name=g['name'],wall=bool(g['is_wall']))for i,g in groups],
        registration=mark,cellKind='volume_storage_zero_based',topology='direct face neighbours',modelNames=names)
def run_binary(cfg,proof,cache,executable,callback):
    started=time.monotonic()
    stencil.guard(proof['budgetMiB']+340)
    peak=0
    with tempfile.TemporaryDirectory(prefix='volume-',dir=cache) as work:
        out=Path(work)/'output.bin';plan=Path(work)/'query.json'
        cfg.update(output=str(out))
        plan.write_text(json.dumps(cfg,ensure_ascii=False,allow_nan=False),'utf8')
        tail=''
        with subprocess.Popen([str(executable),str(plan)],stdin=subprocess.DEVNULL,stdout=subprocess.PIPE,stderr=subprocess.STDOUT,
                text=True,encoding='utf8',errors='replace',creationflags=subprocess.CREATE_NO_WINDOW|subprocess.BELOW_NORMAL_PRIORITY_CLASS) as proc:
            try:
                for line in proc.stdout:
                    cols=line.split()
                    if len(cols)==4 and cols[0].isdigit():
                        peak=max(peak,int(cols[2]));callback(int(cols[0]),cols[1],peak)
                    elif not line.startswith('geometry_result'):tail=line[:200]
                    if time.monotonic()-started>300:raise TimeoutError('三维处理超过五分钟')
                rc=proc.wait(timeout=8)
            except BaseException:
                if proc.poll()is None:proc.terminate()
                raise
        require(rc==0 and out.is_file(),'三维物理场未完成 · '+tail.strip())
        require(sha(Path(cfg['source']))==proof['source'],'原档在处理期间已变化。')
        proof.update(peakMiB=peak,elapsed_s=time.monotonic()-started)
        if cfg['task']=='quality':
            stamp=proof['registration']+'-Q2'
            ready=cache/(stamp+'.quality')
            proof['sha256']=sha(out);proof['bytes']=out.stat().st_size
            os.replace(out,ready)
            tmp=Path(work)/'quality.json';tmp.write_text(json.dumps(proof,ensure_ascii=False,allow_nan=False),'utf8')
            os.replace(tmp,ready.with_suffix('.meta'))
            return ready
        require(out.stat().st_size<=36*MIB,'单层输出过大，请缩小选区。')
        answer=json.loads(out.read_bytes())
        if answer.get('kind')=='iso' and answer.get('shown',0)>0:
            amount=answer['shown']
            if answer.get('binary'):
                binary=Path(str(out)+'.mesh')
                require(binary.stat().st_size==amount*40 and amount<=775000,'等值面顶点包不完整')
                data=binary.read_bytes()
            else:
                require(amount==len(answer['triangles'])and amount<=110000,'等值面数量不符')
                data=b''.join(struct.pack('<i9f',int(t[0]),*t[1:])for t in answer.pop('triangles'))
            answer.update(geometry=dict(bytes=len(data),encoding='zlib+base64',
              sha256=hashlib.sha256(data).hexdigest(),data=base64.b64encode(zlib.compress(data,2)).decode('ascii')))
        return answer

def process(d,path,job,cache,callback=lambda *args:None,executable=None):
    executable=executable or Path(__file__).with_name('Stencil.exe')
    require(isinstance(job,dict)and len(job)<=16 and job.get('task') in ('quality','inspect','traces','iso'),'三维请求不合法。')
    require(d.get('volume_frame') and d.get('kind')=='STAR-CCM+' and path.suffix.lower()=='.sim','需用桌面版打开有保存场的原始 SIM')
    require(cache==cache.resolve(),'请使用直接本地缓存。')
    cache.mkdir(parents=True,exist_ok=True)
    cfg,proof=setup(d,path,job,cache,executable,callback)
    if cfg['task']=='quality':
        mark=proof['registration']+'-Q2'
        f=cache/(mark+'.quality');note=cache/(mark+'.meta')
        if f.is_file()and f.resolve()==f and note.is_file()and note.resolve()==note and note.stat().st_size<262144:
            try:
                old=json.loads(note.read_bytes())
                if all(old.get(k)==proof[k] for k in ('source','step','region','registration','cells')) and \
                   f.stat().st_size==old.get('bytes') and sha(f)==old['sha256']:
                    old.update(reused=True,readSeconds=0)
                    return f,old
            except (TypeError,KeyError,ValueError,OSError):pass
    output=run_binary(cfg,proof,cache,executable,callback)
    if cfg['task']=='quality':trim(cache,mark)
    return output,proof

CELL=struct.Struct('<7d2i')
WALL=struct.Struct('<5i4d')
KEYS=('cell_volume','orthogonal','skew_angle','face_validity','volume_change','elongation','signed_volume')
HIGH={'skew_angle','elongation'}
DEFAULTS={'orthogonal':.1,'skew_angle':80.,'face_validity':.99,'volume_change':.05,'elongation':500.,'signed_volume':0.}

def quality_study(file,proof,d,req):
    import mmap,heapq
    cap=req.get('limits')or{}
    require(isinstance(cap,dict)and all(k in DEFAULTS and number(v) and abs(v)<=1e20 for k,v in cap.items()),'无效质量阈值')
    limits=dict(DEFAULTS);limits.update(cap)
    # Sign has a physical zero. User tolerances are reported separately.
    limit_names=[(i,k,limits[k],k in HIGH)for i,k in enumerate(KEYS)if k in limits]
    stats={k:dict(count=0,min=None,max=None,invalid=0,flagged=0,operator='>'if k in HIGH else '<',
                  threshold=limits.get(k),worst=[])for k in KEYS}
    samples={k:[]for k in KEYS};negative=[];negative_count=0
    surface=d.get('surface')or{}
    ids=set();planes={}
    def include(g,h):
        require(g['sha256']==proof['source'] and g['step']==proof['step'] and g['selection']=='r'+str(proof['region'])and
             g['cell_id_kind']=='volume_storage_zero_based','截面来源与网格诊断不一致')
        rows=g['cell_ids']
        require(len(rows)<=150000 and all(integer(i) and 0<=i<proof['cells'] for i in rows),'截面编号不符')
        ids.update(rows);planes[h]=rows
    include(json.loads(plane_bytes(d)),d['volume_frame']['receipt']['plane_sha256'])
    for rec in d.get('post_sections',[])[:7]:
        if len(ids)>145000:break
        if rec['source']!=proof['source']or rec['step']!=proof['step']or rec['selection']!='r'+str(proof['region']):continue
        require(0<rec['plane_bytes']<=28*MIB,'截面体积过大')
        inflater=zlib.decompressobj();data=inflater.decompress(base64.b64decode(rec['data'],validate=True),rec['plane_bytes']+1)
        require(inflater.eof and len(data)==rec['plane_bytes'] and hashlib.sha256(data).hexdigest()==rec['plane_sha256'],'截面摘要不符')
        include(json.loads(data),rec['plane_sha256'])
    wall=[];codes=[0]*5
    start_time=time.monotonic()
    with open(file,'rb')as f,mmap.mmap(f.fileno(),0,access=mmap.ACCESS_READ)as mm:
        magic,n,nw,has=struct.unpack_from('<4i',mm)
        start=16+nw*WALL.size
        require(magic==0x43465132 and n==proof['cells'] and len(mm)==start+n*CELL.size+12,'质量缓存长度异常')
        overlaps,marked,complete=struct.unpack_from('<3i',mm,len(mm)-12)
        require(not overlaps,'层柱交叠，不能作唯一对应')
        require(nw==0 or nw==surface.get('face_count'),'壁面行数不足')
        wall=[None]*nw
        for j in range(nw):
            k,b,owner,layers,code,h,H,last,r=WALL.unpack_from(mm,16+j*WALL.size)
            require(0<=k<nw and wall[k]is None and 0<=code<=4 and 0<=owner<n,'层柱编号不符')
            codes[code]+=1
            wall[k]=[b,owner,layers if code==0 else None,h if code==0 else None,H if code==0 else None,
                     last if code==0 else None,r if code==0 and layers>1 else None,code,layers]
        chunks=[]
        for key,order in planes.items():
            fields={k:[] for k in KEYS}
            for c in order:
                vals=CELL.unpack_from(mm,start+c*CELL.size)
                for j,k in enumerate(KEYS):fields[k].append(vals[j] if math.isfinite(vals[j])else None)
            chunks.append(dict(hash=key,count=len(order),fields=fields))
        # Sequential pages. Only a bounded set of the most critical rows
        # is materialized for the browser. Exact counts use the full volume.
        catalog={};least=[float('inf')]*7;largest=[-float('inf')]*7;valid=[0]*7;flagged=[0]*7
        keep=[[]for _ in KEYS]
        for base in range(0,n,8192):
            off=start+CELL.size*base;stop=start+CELL.size*min(n,base+8192)
            for c,row in enumerate(CELL.iter_unpack(mm[off:stop]),base):
                if row[6]<0:
                    negative_count+=1
                    if len(negative)<200:negative.append(c)
                for j,v in enumerate(row[:7]):
                    if not math.isfinite(v):continue
                    valid[j]+=1
                    if v<least[j]:least[j]=v
                    if v>largest[j]:largest[j]=v
                for j,k,limit,high in limit_names:
                    v=row[j]
                    if not math.isfinite(v):continue
                    if (v>limit if high else v<limit):flagged[j]+=1
                    el=(v if high else -v,c)
                    if len(keep[j])<120:heapq.heappush(keep[j],el)
                    elif el>keep[j][0]:heapq.heapreplace(keep[j],el)
        centers=file.parent/(proof['registration']+'.centres')
        with centers.open('rb') as f:
            for j,k in enumerate(KEYS):
                if valid[j]:stats[k].update(count=valid[j],min=least[j],max=largest[j],invalid=n-valid[j],flagged=flagged[j])
                else:stats[k]['invalid']=n
                for _,cell in sorted(keep[j],reverse=True):
                    if cell not in catalog:
                        f.seek(cell*32);xyz=struct.unpack('<3d',f.read(24))
                        vals=CELL.unpack_from(mm,start+cell*CELL.size)
                        catalog[cell]=dict(cell=cell,xyz=xyz,values=[x if math.isfinite(x)else None for x in vals[:7]],marker=vals[8])
                    stats[k]['worst'].append(cell)
    control=(d.get('mesh_controls')or{}).get('values',{})
    target=(control.get('N')or{}).get('value')
    proof['statisticsSeconds']=time.monotonic()-start_time
    return dict(kind='quality',keys=KEYS,stats=stats,cellSamples=list(catalog.values()),negative=negative,negativeCount=negative_count,
        definitions='Geometry-derived, full native connectivity. Not a STAR Cell Quality export.',planes=chunks,
        wallHash=surface.get('content_sha256'),wall=wall,layerStatus=codes,target=target,
        prismCells=marked if has else None,unambiguousCells=complete if has else None,offsetKind='volume_storage_zero_based')

def attach(d,source,job,cache,callback):
    out,proof=process(d,source,job,cache,callback)
    if isinstance(out,Path):out=quality_study(out,proof,d,job)
    require(out['kind']==job['task'],'三维任务返回类型不符')
    result=packet(dict(schema='CFDLens.Spatial/1',registration=proof,request=job,payload=out))
    records=d.setdefault('flow_studies',{})
    records[job['task']]=result
    require(sum(len(v['data'])for v in records.values())<=37*MIB,'附加三维数据包过大，请减小区域或种子数量。')
    require(sha(source)==proof['source'],'处理期间来源改变')

def trim(cache,keep='',limit=240*MIB):
    import re
    if not cache.is_dir() or cache.resolve()!=cache:return
    size=0
    for f in sorted(cache.glob('*-Q2.quality'),key=lambda p:p.stat().st_mtime_ns,reverse=True):
        if not re.fullmatch(r'[0-9a-f]{64}-Q2',f.stem)or f.resolve()!=f:continue
        meta=f.with_suffix('.meta')
        if f.stem!=keep and size+f.stat().st_size>limit and meta.exists() and meta.resolve()==meta:
            try:
                doc=json.loads(meta.read_bytes())
                if doc.get('registration')==f.stem[:64]and doc.get('bytes')==f.stat().st_size:
                    f.unlink();meta.unlink()
            except (OSError,TypeError,ValueError):pass
        else:size+=f.stat().st_size

def export_quality(d,source,job,cache,dest,callback):
    """Complete, streamed CSV. Only topology IDs from the verified mesh cache."""
    import csv
    key=job.get('metric');threshold=job.get('threshold')
    require(key in DEFAULTS and number(threshold)and abs(threshold)<=1e15,'请核实网格量和阈值。')
    at=KEYS.index(key);high=key in HIGH
    f,proof=process(d,source,{'task':'quality'},cache,callback)
    require(f.resolve()==f and sha(f)==proof['sha256'],'质量索引不匹配')
    geom=cache/(proof['registration']+'.centres')
    require(geom.resolve()==geom and geom.stat().st_size==32*proof['cells'],'体心文件与网格不匹配')
    require(dest.parent.resolve()==dest.parent and not dest.exists(),'已存在同名导出记录')
    stamp=dest.with_suffix('.part')
    rows=0
    with f.open('rb') as data,geom.open('rb') as coords,stamp.open('x',encoding='utf-8-sig',newline='')as stream:
        magic,n,nw,has=struct.unpack('<4i',data.read(16))
        require(magic==0x43465132 and n==proof['cells'],'无效网格清单')
        data.seek(16+nw*WALL.size)
        out=csv.writer(stream);out.writerow(['source_sha256','step','region','cell_index_zero_based','x_m','y_m','z_m',*KEYS,
                                           'prism_code','metric','operator','threshold'])
        for offset in range(0,n,8192):
            count=min(8192,n-offset)
            body=data.read(count*CELL.size);xyz=coords.read(count*32)
            require(len(body)==count*CELL.size and len(xyz)==count*32,'质量索引不完整')
            for i,t in enumerate(CELL.iter_unpack(body)):
                if math.isfinite(t[at])and(t[at]>threshold if high else t[at]<threshold):
                    out.writerow([proof['source'],proof['step'],proof['region'],offset+i,*struct.unpack_from('<3d',xyz,i*32),
                                  *(x if math.isfinite(x)else '' for x in t[:7]),t[8] if has else '',key,'>'if high else '<',threshold])
                    rows+=1
            callback(65+int(34*offset/n),'csv',0)
    require(sha(source)==proof['source'] and sha(f)==proof['sha256'],'生成坐标表时源数据发生变化。')
    stamp.rename(dest)
    return rows
