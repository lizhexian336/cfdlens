"""Recover bounded stored XYZ tables, never execute a macro or follow a table path."""
import math
import re
from adapters import volume_star as star
from adapters.star_archive import number,integer
from adapters.monitor_links import one,member,require,typed,CheckedValues,complete,volume_proof,boundary_kind

def coordinate(a,plane,field,lab):
    i=a.link(plane,field)
    row=a.rec(i)
    val=row.get('Value')
    require(typed(a,i,'Coordinate') and row.get('Active') is True and a.link(i,'Parent')==plane and
            a.link(i,'CoordinateSystem')==lab and isinstance(val,list) and len(val)==3 and all(map(number,val)),
            '平面向量缺少已确认的实验室坐标。')
    raw=row.get('Definition','').strip()
    if raw:
        require(re.fullmatch(r'\[\s*[-+.eE0-9]+\s*,\s*[-+.eE0-9]+\s*,\s*[-+.eE0-9]+\s*\]',raw) and
                [float(x) for x in raw[1:-1].split(',')]==val,'截面原点或法向表达式未核实。')
    for j in range(3):
        unit=a.rec(a.link(i,'Units'+str(j)))
        require(unit.get('PresentationName')=='m' and unit.get('Conversion')==1 and unit.get('Offset')==0,
                '平面坐标未核实为米。')
    return val


def saved_xyz(a,t,rep,wall_ids,refs,values,slots):
    member(a,t,'TableManager')
    require(typed(a,t,'XyzInternalTable')and a.rec(t).get('ExtractVertexData')is True and
            a.link(t,'Representation')==rep,'非当前体网格的原生顶点采样表。')
    lab=a.link(t,'CoordinateSystem')
    require(typed(a,lab,'LabCoordinateSystem'),'采样坐标系不受支持。')
    member(a,lab,'CoordinateSystemManager')
    grp=a.link(t,'Parts')
    p=one(a.links(grp),'采样表对应多个截面。')
    member(a,p,'PartManager')
    require(a.link(grp,'Parent')==t and typed(a,p,'PlaneSection','star.vis')and
            a.link(p,'CoordinateSystem')==lab and a.rec(p).get('ValueMode')==0 and
            a.rec(p).get('ExtractFaces') is False,'不是单个实验室系截面。')
    group=a.link(p,'InputParts')
    b=one(a.links(group),'截面涉及多个壁面，请分别导出。')
    require(a.link(group,'Parent')==p and b in wall_ids and boundary_kind(a,b)=='WallBoundary' and
            a.rec(group).get('QueryResult',{}).get('HasQuery')is False,'截面未对应当前原始壁面。')
    normal=coordinate(a,p,'Normal',lab)
    start=coordinate(a,p,'Origin',lab)
    require(normal[0]==normal[2]==0 and abs(normal[1])>0,'需要 Y 常量的原生截线表。')
    y=start[1]
    desc=a.link(t,'ColumnDescriptors')
    fields=a.links(desc,'values')
    require(len(fields)==5 and a.link(desc,'ParentTable')==t,'表列定义或归属未知。')
    key=a.link(t,'DataSets')
    names=a.rec(key)['keys']
    arrays=a.links(key,'values')
    require(len(names)==len(arrays)==len(set(names))==5 and a.typ(key)=='DataSets','列名不唯一或数据缺失。')
    lookup=dict(zip(names,arrays))
    tables={};links={}
    for j in fields:
        r=a.rec(j)
        require(a.link(j,'Parent')==t and r['ColumnName']in lookup,'数据列错配。')
        fun=a.link(j,'FieldFunction')
        if fun:
            name=a.rec(fun).get('FunctionName')
            member(a,fun,'FieldFunctionManager')
            require((name=='Pressure' and typed(a,fun,'PrimitiveFieldFunction')) or
                    (name=='PressureCoefficient'and typed(a,fun,'PressureCoefficientFunction','star.flow')),
                    '原生表字段不是 Pressure 和 PressureCoefficient。')
            links[name]=int(fun)
        else:
            name=r['ColumnName']
            require(name in ('X','Y','Z') and typed(a,j,'ConstantColumnDescriptor'),'未知坐标列。')
        unit=a.rec(a.link(j,'Units'))
        require(unit.get('PresentationName')==('Pa' if name=='Pressure'else '' if fun else 'm') and
                unit.get('Conversion')==1 and unit.get('Offset')==0,'表列量纲或单位不符。')
        source=lookup[r['ColumnName']]
        obj=a.rec(source)
        size=obj.get('size')
        require(name not in tables and a.typ(source)=='SharedGlobalArray<Float8>'and integer(size)and 6<=size<=10000,
                '顶点表列非唯一、空或超出预算。')
        vals=list(star._read(a,slots.locate(obj['dataKey'],'d',size),'d',size))
        require(all(math.isfinite(v) and abs(v)<1e50 for v in vals),'数据列含无效值。')
        tables[name]=vals
    require(len({len(v)for v in tables.values()})==1,'列长度不一致。')
    coeff=links['PressureCoefficient']
    rho,speed,pressure=[values.resolve(a.link(coeff,f),coeff,unit)for f,unit in
                        (('ReferenceDensity','kg/m^3'),('ReferenceVelocity','m/s'),('ReferencePressure','Pa'))]
    require(rho>0 and speed>0,'压力系数动压无效。')
    q=.5*rho*speed**2
    require(math.isclose(q,refs['q'],rel_tol=1e-9) and abs(pressure-refs['Pg'])<1e-8,'原生 Cp 与本次参考量不同。')
    rows=list(zip(*(tables[k]for k in ('X','Y','Z','Pressure','PressureCoefficient'))))
    require(all(abs(yy-y)<1e-9 and abs((pv-pressure)/q-cp)<=1e-9*max(1,abs(cp))
                for x,yy,z,pv,cp in rows),'原生截面位置或 Cp 复算不一致。')
    return dict(table=int(t),name=a.name(t),plane=int(p),boundary=int(b),representation=int(rep),
                y=y,reference_q=q,p_inf=pressure,functions=links,columns=['x','y','z','pressure','cp'],
                kind='saved_vertex_table',sample_step=None,rows=rows)


def read(a,s,refs):
    sections=[];notes=[]
    if not a.ids('XyzInternalTable'):return dict(sections=[],notes=[])
    rep=a.link(a.link(s['fv_region_id'],'Parent'),'Parent')
    member(a,rep,'RepresentationManager')
    complete(a,rep)
    require(typed(a,rep,'FvRepresentation')and volume_proof(a,rep)[s['region_id']]==s['fv_region_id'],'表格体网格归属待核。')
    wall_ids={g['boundary_id']for g in s['groups']}
    values=CheckedValues(a);slots=star._Slots(a);total=0
    for t in a.ids('XyzInternalTable')[:64]:
        try:
            entry=saved_xyz(a,t,rep,wall_ids,refs,values,slots)
            total+=len(entry['rows'])
            require(total<=30000,'采样表总行数超出上限。')
            sections.append(entry)
        except (ValueError,TypeError,KeyError,IndexError,ArithmeticError) as exc:
            notes.append(dict(table=int(t),reason=str(exc)[:120]))
    return dict(sections=sections,notes=notes)
