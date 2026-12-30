"""In-memory STAR record graphs. No external SIM, solver, client or network."""
from pathlib import Path
import copy
import json
import hashlib
import sys
import tempfile
import zipfile
import subprocess
import importlib.util
from collections import defaultdict

ROOT = Path(__file__).resolve().parents[1]
tmp = tempfile.TemporaryDirectory()
engine = Path(tmp.name)
with zipfile.ZipFile(ROOT/'desktop/engine.zip') as reader:
    reader.extractall(engine)
sys.path.insert(0, str(engine))
from adapters.star_archive import Archive, Pointer, Invalid
from adapters import star
from model import Context
spec = importlib.util.spec_from_file_location('adapters.monitor_links', ROOT/'desktop/monitor_links.py')
module = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = module
spec.loader.exec_module(module)

DIGEST = 'a'*64
N = 180


class Graph(Archive):
    def __init__(self):
        self.path = engine/'synthetic.sim'
        self.nodes = {}
        self._index = defaultdict(list)
        self.samples = {}
        self.unit = {}
        self.si = {'': {}, 'm': {1:1}, 'm^2': {1:2}, 'Pa': {14:1},
                   'kg/m^3': {0:1,17:-1}, 'm/s': {15:1}}
        self.prepare()

    def add(self, kind, parent=None, package='star.common', **fields):
        i = Pointer(len(self.nodes)+1)
        self._index[kind].append(i)
        self.nodes[i] = dict(ClassName=package+'.'+kind, **fields)
        if parent:
            self.nodes[i]['Parent'] = parent
        return i

    def typ(self, i):
        return self.rec(i).get('ClassName','').split('.')[-1]

    def rec(self, i):
        return self.nodes.get(i, {})

    def series(self, i):
        return N, copy.deepcopy(self.samples[i])

    def reg(self, kind, package='star.common'):
        i = self.add(kind, self.sim, package, Keys=[])
        self.rec(self.root)['Keys'].append(i)
        return i

    def quantity_node(self, parent, val, unit='', expr=''):
        v = [self.si[unit].get(k,0) for k in range(26)]
        if unit not in self.unit:
            self.unit[unit] = self.add('Units', PresentationName=unit, Conversion=1., Offset=0., DimensionsVector=v)
        vector = isinstance(val,list)
        q = self.add('VectorPhysicalQuantity' if vector else 'ScalarPhysicalQuantity',parent,
                     DimensionsVector=v, Units=self.unit[unit], Active=True, Definition=expr, AssemblyCode=expr)
        self.rec(q)['Vector' if vector else 'Value'] = val
        self.rec(q)['FunctionExpression'] = self.add('FunctionExpression',q,Definition=expr,AssemblyCode=expr)
        return q

    def prepare(self):
        rep, mes = 'star.base.report', 'star.meshing'
        add = self.add
        self.sim = add('Simulation')
        self.root = add('ManagerManager', self.sim, Keys=[])
        self.rec(self.sim)['ManagerManager'] = self.root
        it = add('SimulationIterator',self.sim,CurrentIteration=N)
        crm = self.reg('ContinuumManager')
        c = add('PhysicsContinuum',crm,IsActive=True)
        self.rec(crm)['Keys'].append(c)
        mm = add('ModelManager',c,IsStaged=False)
        sm = add('SteadyModel',mm,PhysicsContinuum=c)
        self.rec(sm)['CurrentIterationCount'] = add('CurrentIterationCount',sm,CurrentIteration=N)
        self.rec(mm)['Keys'] = [sm,add('ThreeDimensionalModel',mm)]
        rm = self.reg('RegionManager')
        r = add('Region',rm)
        self.rec(rm)['Keys'].append(r)
        self.rec(c).update(ModelManager=mm,domain=add('Domain',regions=add('Domains',list=[r])))
        bm = add('BoundaryManager',r,Keys=[])
        self.rec(r)['BoundaryManager'] = bm
        for name,kind in [('翼面','WallBoundary'),('来流','FreeStreamBoundary')]:
            b = add('Boundary',bm,Region=r,PresentationName=name)
            self.rec(b)['StageableConditionType'] = add('StageableConditionType',b,IsConditionTypeStaged=False,BoundaryType=add(kind))
            self.rec(bm)['Keys'].append(b)
        self.wall, far = self.links(bm)
        cm = self.reg('CoordinateSystemManager')
        lab = add('LabCoordinateSystem',cm)
        self.rec(cm)['Keys'].append(lab)
        pc, pv = add('PhysicsConditionManager',far,Continuum=c), add('PhysicsValueManager',far)
        self.rec(far)['Objects'] = add('TypedObjectManager',far,Keys=[pc,pv])
        self.rec(pc)['Keys'] = [add('FlowDirectionOption',pc,'star.flow',Selected=1,AvailableOptionsVector=[0,1])]
        flow = add('FlowDirectionProfile',pv,'star.flow',CoordinateSystem=lab)
        self.rec(pv)['Keys'] = [flow]
        method = add('ConstantVectorProfileMethod',flow)
        self.rec(flow)['Method'] = method
        self.rec(method)['Quantity'] = self.quantity_node(method,[1.,0.,0.])
        mesh = self.reg('SimulationMeshPartDescriptionSourceManager',mes)
        self.source = add('LatestSurfaceVolumeMeshDescriptionSource',mesh,mes,CountsNeedUpdate=False)
        self.rec(mesh)['Keys'].append(self.source)
        mgr = self.reg('RepresentationManager')
        counts = dict(CellCount=60,InteriorFaceCount=120,VertexCount=144)
        self.fv = add('FvRepresentation',mgr,UnderConstruction=False,PresentationName='体网格',**counts)
        self.proxy = add('LatestMeshProxyRepresentation',mgr,mes,UnderConstruction=False,
                         PresentationName='最近的面或体',LastRepresentationName='体网格',Representation=self.fv,Source=self.source)
        self.rec(mgr)['Keys'] = [self.proxy,self.fv]
        fvm = add('FvRegionManager',self.fv)
        self.rec(self.fv)['Objects'] = add('TypedObjectManager',self.fv,Keys=[fvm])
        def storage(n):
            return add('DuplicateStorageManager',SerialSize=n,Simulation=self.sim)
        fvr = add('FvRegion',fvm,Region=r,cells=storage(60),faces=storage(120),vertices=storage(144),**counts)
        self.rec(fvm)['Keys'] = [fvr]
        self.side = add('FvBoundary',fvr,Boundary=self.wall,FaceCount=10,faces=storage(10))
        self.rec(fvr)['BoundaryMeshes'] = add('FvBoundaryManager',fvr,Keys=[self.side])
        params = self.reg('GlobalParameterManager')
        self.param = add('ScalarGlobalParameter',params,PresentationName='参考流速')
        self.rec(params)['Keys'] = [self.param]
        speed = self.quantity_node(self.param,30.,'m/s')
        self.rec(self.param).update(Quantity=speed,DimensionsVector=self.rec(speed)['DimensionsVector'])
        self.mon = self.reg('MonitorManager',rep)
        self.reports = self.reg('ReportManager',rep)
        for k,axis,value in [('总体升力系数',[0.,0.,1.],.4),('总体阻力系数',[1.,0.,0.],.02),('总体俯仰力矩系数',[0.,1.,0.],-.1)]:
            moment = k.endswith('力矩系数')
            j = add('MomentCoefficientReport' if moment else 'ForceCoefficientReport',self.reports,'star.flow',
                    CoordinateSystem=lab,Units=self.unit[''],PresentationName=k,UseIdealization=False,
                    Representation=self.proxy,PressureOption=0)
            self.rec(self.reports)['Keys'].append(j)
            off = add('PeriodicReportType',j)
            self.rec(j).update(Parts=add('PartGroup',j,Keys=[self.wall],QueryResult={'HasQuery':False}),
                               PeriodicOption=add('PeriodicReportOption',j,rep,Selected=0),PeriodicType=off,PeriodicOffType=off,
                               Direction=self.quantity_node(j,axis),ReferenceArea=self.quantity_node(j,1.,'m^2'),
                               ReferenceDensity=self.quantity_node(j,1.2,'kg/m^3'),ReferencePressure=self.quantity_node(j,0.,'Pa'),
                               ReferenceVelocity=self.quantity_node(j,30.,'m/s','$'+'{参考流速}'),
                               ForceOption=add('ForceReportForceOption',j,'star.flow',Selected=2))
            if moment:
                self.rec(j).update(ReferenceRadius=self.quantity_node(j,1.,'m'),Origin=self.quantity_node(j,[0.,0.,0.],'m'))
            i = add('ReportMonitor',self.mon,rep,Report=j,PresentationName=k+'监视器',SampledIteration=N)
            self.rec(self.mon)['Keys'].append(i)
            stage = add('StarUpdateStageableOfStarUpdate',i)
            update = add('StarUpdate',stage,Enabled=True)
            self.rec(update).update(UpdateMode=add('StarUpdateModeOption',update,Selected=1),
                                    IterationUpdateFrequency=add('IterationUpdateFrequency',update,Enabled=True))
            self.rec(stage)['Keys'] = [update]
            nf = add('MonitorNormalizationOffType',i,rep,Monitor=i)
            self.rec(i).update(StarUpdateStageable=stage,NormalizeOption=add('MonitorNormalizeOption',i,Selected=0),
                               NormalizeFactor=nf,NormalizeOffFactor=nf,XAxisData=add('Array',size=N),
                               MultiYAxisData=add('Axes',values=[add('Array',size=N)]))
            self.samples[i] = [[idx, value+idx/10000000]for idx in range(1,N+1)]
        self.lift, self.drag, self.cm = self.links(self.reports)
        self.ml, self.md, self.mm = self.links(self.mon)


def proof(g):
    return module.resolve_representation(g, g.lift, [g.wall])


def result(g):
    c = Context(g.path, 'STAR-CCM+')
    c.data['evidence'] = [dict(path=g.path.name,sha256=DIGEST)]
    c.metric('overview','iteration','Step',N,'','synthetic')
    module.collect(g,c,lambda i:f'#{i}',N,{g.wall},[{}],set(),star._monitors)
    d = c.data
    wire = json.dumps(d['monitor_review'], sort_keys=True, ensure_ascii=False, separators=(',',':'))
    d.update(build='1'*16,run_id='2'*32,project_id='3'*32,desktop_source=DIGEST,
             monitor_review_wire=wire,monitor_review_sha256=hashlib.sha256(wire.encode()).hexdigest())
    return d


def run():
    g = Graph()
    assert proof(g)['representation']==g.fv
    cases = []
    def check(a, expected):
        doc = result(a)
        packet = doc['monitor_review']
        assert packet['state']==expected, (expected,packet['state'],packet['reason'])
        if expected=='paired':
            assert packet['rows']==[[k,g.samples[g.ml][k-1][1],g.samples[g.md][k-1][1],
                                      g.samples[g.mm][k-1][1],None,None] for k in range(1,N+1)]
        else:
            assert not packet['rows'] and packet['reason'] and packet['recovery']
        if expected not in [x['monitor_review']['state'] for x in cases]:
            cases.append(doc)
    check(g,'paired')
    def mutation(i, **fields):
        v = copy.deepcopy(g)
        v.rec(i).update(**fields)
        return v
    direct = mutation(g.proxy,Representation=g.proxy)
    for j in direct.links(direct.reports):
        direct.rec(j)['Representation'] = g.fv
    check(direct,'paired')
    renamed = mutation(g.ml,PresentationName='力的第一个监视量')
    renamed.rec(g.lift)['PresentationName']='整机升力系数'
    check(renamed,'paired')
    check(mutation(g.proxy,PresentationName='用户自定义名称'),'paired')
    for sample in (mutation(g.proxy,Representation=g.proxy),mutation(g.proxy,Representation=0),
                   mutation(g.proxy,Representation=int(g.fv)), mutation(g.proxy,Representation=g.source),
                   mutation(g.proxy,LastRepresentationName='old'),mutation(g.proxy,UnderConstruction=True),
                   mutation(g.proxy,Source=g.fv),mutation(g.fv,CellCount=59),mutation(g.fv,UnderConstruction=True),
                   mutation(g.source,CountsNeedUpdate=True),mutation(g.source,ErrorDescription='outdated'),
                   mutation(g.side,Boundary=g.lift),mutation(g.side,FaceCount=9),
                   mutation(g.link(g.lift,'Parts'),QueryResult={'HasQuery':True})):
        try:
            proof(sample)
        except Invalid:
            pass
        else:
            raise AssertionError('invalid mesh accepted')
        check(sample,'representation_unverified')
    for sample in (mutation(g.ml,Active=False),mutation(g.lift,ErrorDescription='bad definition'),
                   mutation(g.link(g.lift,'ReferenceVelocity'),Value=70.),
                   mutation(g.link(g.lift,'ReferenceVelocity'),Definition='run()'),
                   mutation(g.link(g.lift,'ReferenceArea'),Value=0.),
                   mutation(g.link(g.param,'Quantity'),Value=29.),
                   mutation(g.link(g.lift,'Direction'),Vector=[0.,0.,-1.]),
                   mutation(g.link(g.ml,'NormalizeOption'),Selected=1),
                   mutation(g.link(g.lift,'PeriodicOption'),Selected=1)):
        check(sample,'excluded')
    missing = copy.deepcopy(g)
    missing._index['ReportMonitor'] = []
    missing.rec(missing.mon)['Keys'] = []
    check(missing,'absent')
    partial = copy.deepcopy(g)
    partial._index['ReportMonitor'].remove(g.md)
    partial.rec(g.mon)['Keys'].remove(g.md)
    check(partial,'unpaired')
    check(mutation(g.link(g.drag,'ReferenceArea'),Value=2.),'unpaired')
    late = copy.deepcopy(g)
    late.samples[g.md][-1][0] += 1
    check(late,'unpaired')
    assert len(cases)==5
    subprocess.run(['node',str(ROOT/'tests/monitor_history.cjs')],check=True,
                   input=json.dumps(cases,ensure_ascii=False,allow_nan=False).encode(),cwd=ROOT)
    print('PASS monitor links, genuine pointer checks, local Chinese parameter definitions, full and partial histories')


if __name__=='__main__':
    try:
        run()
    finally:
        tmp.cleanup()
