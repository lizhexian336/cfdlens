"""Offline STAR 2510 monitor audit. A label, a last value or a cache is not a mesh link.

Only structural records and bounded saved arrays are read. No arbitrary expression
evaluation, heuristic mesh selection, time interpolation or solver connection.
"""
from __future__ import annotations

from collections import defaultdict
import math
import re

from adapters import star_projection as projection
from adapters.star_archive import Invalid, MAX_SAMPLES, integer, number

COEFFICIENTS = projection.COEFFICIENTS
PROXY = 'LatestMeshProxyRepresentation'
FV = 'FvRepresentation'
ERRORS = (ValueError, TypeError, KeyError, IndexError, ArithmeticError)
LIMIT = 32


def require(condition, message):
    if not condition:
        raise Invalid(message)


def one(values, reason):
    result = list(values)
    require(len(result) == 1, reason)
    return result[0]


def typed(a, i, kind, package='star.common'):
    return bool(i and a.typ(i) == kind and a.rec(i).get('ClassName') == package + '.' + kind)


def simulation(a):
    sim = one(a.ids('Simulation'), '模拟根对象不唯一')
    root = a.link(sim, 'ManagerManager')
    require(typed(a, root, 'ManagerManager') and a.link(root, 'Parent') == sim, '模拟管理器链断开')
    return sim, root


def manager(a, kind):
    sim, root = simulation(a)
    m = one((x for x in a.links(root) if a.typ(x) == kind), kind + ' 未注册或不唯一')
    package = ('star.base.report' if kind in ('ReportManager', 'MonitorManager') else
               'star.meshing' if kind == 'SimulationMeshPartDescriptionSourceManager' else 'star.common')
    require(typed(a, m, kind, package) and a.link(m, 'Parent') == sim, f'{kind} 不属于当前模拟')
    return m


def member(a, node, kind):
    m = manager(a, kind)
    require(a.link(node, 'Parent') == m and a.links(m).count(node) == 1,
            f'对象 #{node} 未唯一登记在当前 {kind}')
    return m


def owners(a):
    output = defaultdict(list)
    for c in a.ids('PhysicsContinuum'):
        if a.rec(c).get('IsActive') is not True:
            continue
        require(typed(a, c, 'PhysicsContinuum'), '活动连续体类型不符')
        member(a, c, 'ContinuumManager')
        domain = a.link(c, 'domain')
        for region in a.links(a.link(domain, 'regions'), 'list'):
            output[region].append(c)
    return output


def boundary_kind(a, b):
    stage = a.link(b, 'StageableConditionType')
    if (a.link(stage, 'Parent') != b or
            a.rec(stage).get('IsConditionTypeStaged') is not False):
        return ''
    t = a.link(stage, 'BoundaryType')
    return a.typ(t) if a.typ(t) != 'WallBoundary' or typed(a, t, 'WallBoundary') else ''


def storage(a, node, field, count):
    group = a.link(node, field)
    row = a.rec(group)
    require(a.typ(group) == 'DuplicateStorageManager' and
            a.link(group, 'Simulation') == simulation(a)[0] and
            integer(row.get('SerialSize')) and row['SerialSize'] == count,
            f'#{node} 的 {field} 存储长度与网格计数不一致')
    return group


def complete(a, obj):
    d = a.rec(obj)
    require(d.get('UnderConstruction') is False and d.get('Active', True) is True and d.get('IsActive', True) is True and
            d.get('CountsNeedUpdate', False) is False and not d.get('ErrorDescription'),
            f'表征 #{obj} 未完成、已停用或计数失效')


def volume_proof(a, rep):
    """Tie representation totals to unique registered finite-volume regions and storage."""
    objects = a.link(rep, 'Objects')
    require(typed(a, objects, 'TypedObjectManager') and a.link(objects, 'Parent') == rep,
            f'体网格 #{rep} 的对象管理器归属不一致')
    mgr = one((m for m in a.links(objects) if a.typ(m) == 'FvRegionManager'),
              '体网格没有唯一的有限体积区域管理器')
    require(typed(a, mgr, 'FvRegionManager') and a.link(mgr, 'Parent') == rep, '区域管理器不属于目标体网格')
    fvs = a.links(mgr)
    regions = {}
    used = set()
    sums = defaultdict(int)
    require(fvs and len(fvs) <= 512, '体网格区域为空或超出核验预算')
    for fv in fvs:
        r = a.link(fv, 'Region')
        require(typed(a, fv, 'FvRegion') and a.link(fv, 'Parent') == mgr and
                typed(a, r, 'Region') and r not in regions, f'有限体积区域 #{fv} 归属无效或重复')
        member(a, r, 'RegionManager')
        regions[r] = fv
        for k, field in (('CellCount', 'cells'), ('InteriorFaceCount', 'faces'), ('VertexCount', 'vertices')):
            n = a.rec(fv).get(k)
            require(integer(n) and n > 0, f'有限体积区域 #{fv} 缺少有效的 {k}')
            group = storage(a, fv, field, n)
            require(group not in used, '不同网格实体共用同一存储，无法确认唯一归属')
            used.add(group)
            sums[k] += n
    for k, n in sums.items():
        require(integer(a.rec(rep).get(k)) and n == a.rec(rep)[k],
                f'体网格 #{rep} 的 {k} 与所属区域合计不符')
    return regions


def resolve_representation(archive, report_id, parts, *, cache=None):
    """Return the exact target and checks, never the first nonempty FV object.

    A proxy must bind one hop to a completed FV representation via a typed
    pointer. The source, registry, selection, counts and topology are separate
    checks. Explicit FV references need no proxy name or source.
    """
    a, j = archive, report_id
    require(a.typ(j) in COEFFICIENTS and typed(a, j, a.typ(j), 'star.flow'), '非受支持的力或力矩系数报告')
    member(a, j, 'ReportManager')
    group = a.link(j, 'Parts')
    ids = tuple(parts or ())
    require(typed(a, group, 'PartGroup') and a.link(group, 'Parent') == j and ids and
            all(integer(b) and b for b in ids) and len(set(ids)) == len(ids) and
            sorted(a.links(group)) == sorted(ids), '报告的原始选面与待核范围不一致、为空或重复')
    query = a.rec(group).get('QueryResult')
    require(isinstance(query, dict) and query.get('HasQuery') is False,
            '动态查选的壁面不能证明历史各步选面相同，请使用明确的壁面列表')
    ref = a.link(j, 'Representation')
    require(ref, f'报告 #{j} 缺少有效的表征引用')
    rm = member(a, ref, 'RepresentationManager')
    require(typed(a, rm, 'RepresentationManager'), '表征管理器类型不符')
    complete(a, ref)
    source = None
    proxy = typed(a, ref, PROXY, 'star.meshing')
    if proxy:
        target = a.link(ref, 'Representation')
        require(target and target != ref and typed(a, target, FV),
                f'代理 #{ref} 未直接指向 FvRepresentation，拒绝空指针、表面、嵌套或循环代理')
        require(member(a, target, 'RepresentationManager') == rm, '代理与体网格不属于同一管理器')
        complete(a, target)
        last = a.rec(ref).get('LastRepresentationName')
        require(isinstance(last, str) and last.strip() and last == a.rec(target).get('PresentationName'),
                f'代理 #{ref} 的上次表征名称与目标 #{target} 不一致或缺失')
        source = a.link(ref, 'Source')
        require(typed(a, source, 'LatestSurfaceVolumeMeshDescriptionSource', 'star.meshing') and
                a.rec(source).get('CountsNeedUpdate') is False and a.rec(source).get('Active', True) is True and
                a.rec(source).get('IsActive', True) is True and not a.rec(source).get('ErrorDescription') and
                a.rec(source).get('UnderConstruction', False) is False,
                f'代理 #{ref} 的 Latest Surface/Volume 来源未核实或计数已过期')
        sm = member(a, source, 'SimulationMeshPartDescriptionSourceManager')
        require(typed(a, sm, 'SimulationMeshPartDescriptionSourceManager', 'star.meshing'),
                '表征的网格描述来源管理器无效')
    else:
        require(typed(a, ref, FV), f'不支持的表征 #{ref} {a.typ(ref)}，禁止按名称选择体网格')
        target = ref
    cache = {} if cache is None else cache
    if (a, target) not in cache:
        cache[a, target] = (volume_proof(a, target), owners(a), projection.wall_index(a))
    regions, active, index = cache[a, target]
    sides = projection.checked_sides(a, index, target, ids)
    face_stores = set()
    for side in sides:
        b, fb, r = side['boundary_id'], side['fv_boundary_id'], side['region_id']
        fv = regions.get(r)
        require(fv and len(active[r]) == 1, f'壁面 #{b} 缺少唯一的活动区域归属')
        bm = a.link(r, 'BoundaryManager')
        require(typed(a, b, 'Boundary') and boundary_kind(a, b) == 'WallBoundary' and
                typed(a, bm, 'BoundaryManager') and a.link(bm, 'Parent') == r and
                a.link(b, 'Parent') == bm and a.links(bm).count(b) == 1,
                f'选面 #{b} 不是该活动区域唯一登记的固定壁面')
        fm = a.link(fv, 'BoundaryMeshes')
        require(typed(a, fb, 'FvBoundary') and typed(a, fm, 'FvBoundaryManager') and
                a.link(fm, 'Parent') == fv and a.links(fm).count(fb) == 1 and
                a.link(fb, 'Parent') == fv and a.link(fb, 'Boundary') == b,
                f'壁面 #{b} 未在目标有限体积区域中唯一登记')
        store = storage(a, fb, 'faces', side['face_count'])
        require(store not in face_stores, '选定壁面共用同一面存储')
        face_stores.add(store)
        if proxy:
            related = [f for f in a.ids('FvRegion') if a.link(f, 'Region') == r]
            require(related == [fv], f'区域 #{r} 对应多个有限体积网格，不能由 Latest 消除歧义')
        side.update(fv_region_id=int(fv), continuum_id=int(active[r][0]))
    return dict(representation=int(target), kind=a.typ(ref), reference=int(ref), name=a.name(ref),
                target_name=a.name(target), manager=int(rm), source=int(source) if source else None,
                cells=int(a.rec(target)['CellCount']), sides=sides)


# STAR distinguishes named dimensions (velocity) and their expanded SI forms.
_DIMENSIONS = {
    '': ({},), 'm': ({1: 1},), 'm^2': ({1: 2}, {16: 1}),
    'm/s': ({15: 1}, {1: 1, 2: -1}), 'kg/m^3': ({0: 1, 17: -1}, {0: 1, 1: -3}),
    'Pa': ({14: 1}, {0: 1, 1: -1, 2: -2})
}
_NAME = r'([^{}$\r\n]{1,160})'
_REF = re.compile(r'(\${1,2})\{' + _NAME + r'\}')
_RAD = re.compile(r'\$\{' + _NAME + r'\}\s*\*\s*3\.141592653589793\s*/\s*180(?:\.0+)?')
_TRIG = re.compile(r'(-?)\s*(cos|sin)\(\s*\$\{' + _NAME + r'\}\s*\)')


def dimensions(d, unit):
    vector = d.get('DimensionsVector')
    return (type(vector) is list and len(vector) == 26 and all(type(n) is int for n in vector) and
            {k: v for k, v in enumerate(vector) if v} in _DIMENSIONS.get(unit, ()))


def matches(value, expected):
    if isinstance(expected, list):
        return type(value) is list and len(value) == len(expected) and all(map(matches, value, expected))
    return number(value) and number(expected) and math.isclose(value, expected, rel_tol=1e-11, abs_tol=1e-13)


class CheckedValues:
    """Evaluate a short, closed grammar, recheck every typed cache and retain its dependencies."""
    def __init__(self, a):
        self.a, self.values, self.parameters = a, {}, {}
        self.index = None

    def parameter(self, name, vector, unit, chain):
        a = self.a
        if self.index is None:
            m = manager(a, 'GlobalParameterManager')
            index = defaultdict(list)
            for i in a.links(m):
                if a.link(i, 'Parent') == m:
                    index[a.rec(i).get('PresentationName')].append(i)
            self.index = index
        i = one(self.index.get(name, ()), f'全局参数「{name}」不存在或重名')
        require(typed(a, i, ('Vector' if vector else 'Scalar') + 'GlobalParameter') and
                dimensions(a.rec(i), unit) and a.rec(i).get('Active', True) is True and
                not a.rec(i).get('IsDeltaValue'), f'参数 #{i} 类型、量纲或启用状态不匹配')
        q = a.link(i, 'Quantity')
        require(a.rec(i)['DimensionsVector'] == a.rec(q).get('DimensionsVector'), f'参数 #{i} 的数量量纲不一致')
        value = self.resolve(q, i, unit, vector, chain)
        self.parameters[int(i)] = dict(id=int(i), name=name, quantity=int(q), value=value, unit=unit,
                                       definition=a.rec(q).get('Definition', ''))
        return value

    def resolve(self, q, owner, unit, vector=False, chain=()):
        a, d = self.a, self.a.rec(q)
        require(len(chain) < 10 and q not in chain, '参数引用过深或循环')
        require(typed(a, q, ('Vector' if vector else 'Scalar') + 'PhysicalQuantity') and
                a.link(q, 'Parent') == owner and d.get('Active') is True and not d.get('IsDeltaValue') and
                dimensions(d, unit), f'物理量 #{q} 的类型、归属、启用状态或量纲不符')
        u = a.link(q, 'Units')
        label = a.rec(u)
        require(typed(a, u, 'Units') and label.get('PresentationName') == unit and dimensions(label, unit)
                and number(label.get('Conversion')) and label['Conversion'] == 1
                and number(label.get('Offset')) and label['Offset'] == 0, f'物理量 #{q} 不是已核实的 SI 单位')
        if q in self.values:
            require(self.values[q][1] == unit, '同一物理量在不同单位间复用')
            return self.values[q][0]
        raw = d.get('Vector' if vector else 'Value')
        expr = d.get('Definition', '')
        code = d.get('AssemblyCode', '')
        require(type(expr) is str and len(expr) <= 512 and type(code) is str and len(code) <= 1024,
                f'物理量 #{q} 的定义超出支持范围')
        f = a.link(q, 'FunctionExpression')
        if expr or f:
            require(typed(a, f, 'FunctionExpression') and a.link(f, 'Parent') == q and
                    a.rec(f).get('Definition') == expr and a.rec(f).get('AssemblyCode') == code,
                    f'物理量 #{q} 的表达式记录不一致')
        chain = chain + (q,)
        if not expr:
            computed, expected_code = a.quantity(q)[0], ''
            require(isinstance(computed, list) == vector, f'物理量 #{q} 的分量数不符')
        elif direct := _REF.fullmatch(expr):
            require(vector == (len(direct[1]) == 2), '全局参数的标量与向量引用不匹配')
            computed = self.parameter(direct[2], vector, unit, chain)
            expected_code = expr
        elif not vector and not unit and (angle := _RAD.fullmatch(expr)):
            computed = self.parameter(angle[1], False, '', chain) * math.pi / 180
            expected_code = '(/ (* $' + '{' + angle[1] + '} 3.14159) 180)'
        elif vector and not unit and expr.startswith('[') and expr.endswith(']'):
            computed, instructions = [], []
            entries = expr[1:-1].split(',')
            require(len(entries) == 3, '方向定义应含三个分量')
            for entry in entries:
                token = entry.strip()
                if token in ('0', '1', '-1'):
                    computed.append(float(token))
                    instructions.append(token if token != '-1' else '(- 1)')
                    continue
                trig = _TRIG.fullmatch(token)
                require(trig, f'方向 #{q} 存在未支持的表达式，不能沿用缓存')
                neg, fun, name = trig.groups()
                arg = self.parameter(name, False, '', chain)
                value = (math.sin if fun == 'sin' else math.cos)(arg)
                text = '(' + fun + ' $' + '{' + name + '})'
                instructions.append('(- ' + text + ')' if neg else text)
                computed.append(-value if neg else value)
            expected_code = '(vector ' + ' '.join(instructions) + ')'
        else:
            raise Invalid(f'物理量 #{q} 的表达式不在离线核验范围，不能沿用缓存')
        require(code == expected_code and matches(raw, computed), f'物理量 #{q} 的定义、运算记录或缓存复算不一致')
        self.values[q] = raw, unit
        return raw

    def check_report(self, j):
        a = self.a
        periodic = a.link(j, 'PeriodicOption')
        require(typed(a, periodic, 'PeriodicReportOption', 'star.base.report') and
                a.link(periodic, 'Parent') == j and type(a.rec(periodic).get('Selected')) is int and
                a.rec(periodic)['Selected'] == 0 and a.link(j, 'PeriodicType') == a.link(j, 'PeriodicOffType')
                and a.link(j, 'PeriodicType') and type(a.rec(j).get('PressureOption')) is int and
                a.rec(j)['PressureOption'] == 0 and a.rec(j).get('Smooth', False) is False,
                '报告的周期复制、压力修正或平滑方式未核实')
        fields = [('ReferenceArea', 'm^2'), ('ReferenceDensity', 'kg/m^3'),
                  ('ReferenceVelocity', 'm/s'), ('ReferencePressure', 'Pa'), ('Direction', '')]
        if a.typ(j) == 'MomentCoefficientReport':
            fields.extend([('ReferenceRadius', 'm'), ('Origin', 'm')])
        for field, unit in fields:
            self.resolve(a.link(j, field), j, unit, field in ('Direction', 'Origin'))
        opt = a.link(j, 'ForceOption')
        require(a.link(opt, 'Parent') == j and typed(a, opt, 'ForceReportForceOption', 'star.flow'),
                '报告的力分量选项归属不符')
        require(dimensions(a.rec(a.link(j, 'Units')), ''), '系数报告的量纲不是无量纲')


class VerifiedView:
    """Narrow interface to the original definition checks. No raw record is edited."""
    def __init__(self, archive):
        self.archive = archive
        self.checked = CheckedValues(archive)
        self.targets, self.blocked, self.lifts = {}, {}, set()

    def __getattr__(self, key):
        return getattr(self.archive, key)

    def link(self, i, field):
        if field == 'Representation' and i in self.targets:
            return self.targets[i]
        return self.archive.link(i, field)

    def quantity(self, i):
        if i in self.checked.values:
            return self.checked.values[i]
        return self.archive.quantity(i)

    def series(self, i):
        if i in self.blocked:
            raise Invalid(self.blocked[i])
        return self.archive.series(i)


def steady_state(a, step, walls):
    it = one(a.ids('SimulationIterator'), '迭代器不唯一')
    require(typed(a, it, 'SimulationIterator') and a.link(it, 'Parent') == simulation(a)[0] and
            integer(step) and step > 0 and a.rec(it).get('CurrentIteration') == step, '当前迭代步未核实')
    active = owners(a)
    require(active and walls, '缺少活动壁面或连续体')
    models, domain_walls, streams, open_parts = [], set(), [], set()
    for r, candidates in active.items():
        c = one(candidates, '区域连续体归属不唯一')
        m = a.link(c, 'ModelManager')
        require(typed(a, m, 'ModelManager') and a.link(m, 'Parent') == c and
                a.rec(m).get('IsStaged') is False and not a.rec(m).get('StagedModels'), '模型组未确认或分阶段')
        keys = a.links(m)
        steady = one((k for k in keys if typed(a, k, 'SteadyModel')), '活动模型未确认 Steady 定常')
        count = a.link(steady, 'CurrentIterationCount')
        require(a.link(steady, 'Parent') == m and a.link(steady, 'PhysicsContinuum') == c and
                a.rec(steady).get('Active', True) is True and not any('Unsteady' in a.typ(k) for k in keys) and
                typed(a, count, 'CurrentIterationCount') and a.link(count, 'Parent') == steady and
                a.rec(count).get('CurrentIteration') == step, '定常模型与存档迭代步不符')
        models.append(int(steady))
        for b in a.links(a.link(r, 'BoundaryManager')):
            kind = boundary_kind(a, b)
            require(a.link(b, 'Region') == r and kind, '边界类型或归属未确认')
            if kind == 'WallBoundary':
                domain_walls.add(b)
            elif kind == 'FreeStreamBoundary':
                streams.append((b, c))
            elif kind not in ('SymmetryBoundary', 'AxisBoundary'):
                open_parts.add(b)
    require(domain_walls == set(walls), '报告范围与活动壁面清单不一致')
    return dict(iterator=int(it), models=sorted(set(models))), streams, open_parts


def freestream(a, streams, values):
    from adapters.star import _axis
    rows, directions = [], []
    lab = one(a.ids('LabCoordinateSystem'), '缺少统一实验室坐标系')
    require(typed(a, lab, 'LabCoordinateSystem') and streams, '未核实唯一远场方向')
    member(a, lab, 'CoordinateSystemManager')
    for b, c in streams:
        objects = a.link(b, 'Objects')
        require(a.link(objects, 'Parent') == b, '远场边界对象管理器归属不符')
        selected = []
        for kind, item in [('PhysicsConditionManager', 'FlowDirectionOption'),
                           ('PhysicsValueManager', 'FlowDirectionProfile')]:
            m = one((k for k in a.links(objects) if a.typ(k) == kind), '远场条件管理器缺失或重复')
            obj = one((x for x in a.links(m) if a.typ(x) == item), '远场方向配置缺失或重复')
            require(a.link(m, 'Parent') == b and a.link(obj, 'Parent') == m and
                    not a.rec(m).get('StagedClassNames') and a.rec(obj).get('Active', True) is True and
                    ('Continuum' not in a.rec(m) or a.link(m, 'Continuum') == c), '远场方向配置归属不符')
            selected.append(obj)
        opt, profile = selected
        mode = a.rec(opt)
        method = a.link(profile, 'Method')
        q = a.link(method, 'Quantity')
        require(typed(a, opt, 'FlowDirectionOption', 'star.flow') and type(mode.get('Selected')) is int and
                mode['Selected'] == 1 and 1 in mode.get('AvailableOptionsVector', ()) and
                1 not in mode.get('inactiveOptionsVector', ()) and a.link(profile, 'CoordinateSystem') == lab and
                typed(a, profile, 'FlowDirectionProfile', 'star.flow') and typed(a, method, 'ConstantVectorProfileMethod') and
                a.link(method, 'Parent') == profile, '需使用已核实的实验室系常量来流方向分量')
        direction = values.resolve(q, method, '', True)
        directions.append(_axis(direction))
        rows.append(dict(boundary=int(b), profile=int(profile), option=int(opt), quantity=int(q)))
    require(all(math.dist(v, directions[0]) < 1e-10 for v in directions), '多个远场方向不一致')
    return dict(direction=list(directions[0]), lab=int(lab), profiles=rows)


def monitor_config(a, i, j, step):
    member(a, i, 'MonitorManager')
    member(a, j, 'ReportManager')
    require(typed(a, i, 'ReportMonitor', 'star.base.report') and a.rec(i).get('Active', True) is True and
            a.rec(i).get('Enabled', True) is True and a.rec(j).get('Active', True) is True and
            not a.rec(j).get('ErrorDescription'), '监视器、报告被停用或报告本身有错误')
    require(integer(a.rec(i).get('SampledIteration')) and a.rec(i)['SampledIteration'] == step,
            f'采样记录止于 {a.rec(i).get("SampledIteration", "未知")}，当前为 {step}')
    norm = a.link(i, 'NormalizeOption')
    factor = a.link(i, 'NormalizeFactor')
    require(typed(a, norm, 'MonitorNormalizeOption') and a.link(norm, 'Parent') == i and
            type(a.rec(norm).get('Selected')) is int and a.rec(norm)['Selected'] == 0 and
            typed(a, factor, 'MonitorNormalizationOffType', 'star.base.report') and
            factor == a.link(i, 'NormalizeOffFactor') and a.link(factor, 'Monitor') == i,
            '监视器并非已确认的未归一化报告值')
    stage = a.link(i, 'StarUpdateStageable')
    update = one(a.links(stage), '采样规则缺失或存在多阶段采样')
    mode = a.link(update, 'UpdateMode')
    freq = a.link(update, 'IterationUpdateFrequency')
    require(typed(a, stage, 'StarUpdateStageableOfStarUpdate') and a.link(stage, 'Parent') == i and
            typed(a, update, 'StarUpdate') and a.link(update, 'Parent') == stage and
            a.rec(update).get('Enabled') is True and a.link(mode, 'Parent') == update and
            type(a.rec(mode).get('Selected')) is int and a.rec(mode)['Selected'] == 1 and
            a.link(freq, 'Parent') == update and a.rec(freq).get('Enabled') is True,
            '更新已停用或无法确认按迭代步采样')


def cross(u, v):
    return [u[i-2]*v[i-1]-u[i-1]*v[i-2] for i in range(3)]


RECOVER = {
    'representation_unverified': '在报告的 Representation 核对代理目标、体网格与活动区域。用同一保存步的明确 Volume Mesh 和对应壁面重新导出报告历史。',
    'absent': '检查是否创建并保存了总体升力与阻力报告监视器。可导入同一工况、含迭代列的历史 CSV。',
    'excluded': '核实监视器启用、报告参考量、力轴、选面及归一化，确认使用同一保存步和唯一总体报告。',
    'unpaired': '按相同迭代索引导出总体 CL 和 CD，核对采样频率、重启分段、缺步及末步，禁止按行拼接。',
    'mass_scope': '分区流量仅作局部参考。改用完整外边界净流量或同一步逐面通量，避免与进出流分区重复计数。',
    'projection': '在实验室坐标系核对来流、升力正向、俯仰轴和总体选面。局部投影保留在原始曲线中。',
    'limit': '从同一存档单独导出目标报告、迭代步和参考量，核实全局唯一性。',
    'solver': '确认定常模型、迭代器及各活动区域的当前步一致。瞬态记录请按物理时间单独检查。'
}


def reject(entry, code, why, recovery=None):
    entry.update(status=code, reason=str(why)[:300], recovery=RECOVER[recovery or code])


def raw_history(a, i, entry):
    x = a.link(i, 'XAxisData')
    entry['declared'] = int(a.rec(x)['size']) if integer(a.rec(x).get('size')) else None
    y = a.links(a.link(i, 'MultiYAxisData'), 'values')
    if ((not x and not y and not a.rec(i).get('XAxisData') and not a.rec(i).get('MultiYAxisData')) or
            (entry['declared'] == 0 and (not y or all(a.rec(yi).get('size') == 0 for yi in y)))):
        reject(entry, 'absent', '没有保存 X/Y 历史样本')
        return None
    total, pts = a.series(i)
    require(0 < len(pts) == min(total, MAX_SAMPLES) and all(integer(t) and number(v) for t, v in pts) and
            all(b[0] > p[0] for p, b in zip(pts, pts[1:])), '历史存在非数值、重复步、回退或样本数异常')
    entry.update(samples=len(pts), total=int(total), start=pts[0][0], end=pts[-1][0], last=pts[-1][1])
    return pts


def inspect_monitors(archive, step, walls, checksum, *, view=None):
    """Only comparable, unique overall coefficients can create a steady window."""
    from adapters.star import _definition
    a = archive
    v = view or VerifiedView(a)
    reports = a.ids('ReportMonitor')
    packet = dict(schema='CFDLens.MonitorAudit/1', source=checksum, step=step, state='absent',
                  count=len(reports), inventory=[], rows=[], roles={}, parameters=[],
                  time='unknown', reason='', recovery='', columns=['step', 'cl', 'cd', 'cm', 'cdp', 'cdf'])
    items = packet['inventory']
    mesh_cache, candidates = {}, defaultdict(list)
    control_error = flow_error = ''
    flow = None
    live = set()
    try:
        steady, streams, other = steady_state(a, step, walls)
        packet.update(time='steady', **steady)
        live = set(walls) | other | {x for x, _ in streams}
        require(not other, '存在其他开口，无法从远场确认唯一来流')
        field = freestream(a, streams, v.checked)
        packet['flow'] = field
        flow = field['direction']
    except ERRORS as exc:
        if packet['time'] == 'steady':
            flow_error = str(exc)
        else:
            control_error = str(exc)
    wall_links = 0
    for i in reports[:LIMIT]:
        j = a.link(i, 'Report')
        kind = a.typ(j)
        coefficient = kind in COEFFICIENTS
        item = dict(id=int(i), name=a.name(i), report=int(j), report_name=a.name(j) if j else '',
                    kind=kind, coefficient=coefficient, status='observed', samples=0)
        items.append(item)
        code = 'excluded'
        try:
            pts = raw_history(a, i, item)
            if pts is None:
                continue
            require(j, '报告引用丢失')
            code = 'unpaired'
            require(pts[-1][0] == step, f'历史止于第 {pts[-1][0]} 步，存档第 {step} 步')
            code = 'excluded'
            monitor_config(a, i, j, step)
            if kind == 'MassFlowReport':
                selected = a.links(a.link(j, 'Parts'))
                if any(a.typ(b) == 'ThresholdPart' for b in selected):
                    item['parts'] = [int(x) for x in selected]
                    reject(item, 'excluded', 'ThresholdPart 阈值分区不等同于完整外边界，不参与净流量合计', 'mass_scope')
                elif (a.name(a.link(j, 'Units')) != 'kg/s' or not selected or len(set(selected)) != len(selected)
                      or live and not set(selected).issubset(live)):
                    reject(item, 'excluded', '质量流量单位或边界归属未确认', 'mass_scope')
                continue
            if not coefficient:
                continue
            parts = a.links(a.link(j, 'Parts'))
            wall_links += len(parts)
            require(wall_links <= projection.MAX_WALL_LINKS, '载荷选面引用超出核验预算')
            ref = a.link(j, 'Representation')
            item.update(reference=int(ref), representation_type=a.typ(ref), selected=sorted(map(int, parts)),
                        overall=set(parts) == set(walls))
            code = 'representation_unverified'
            proof = resolve_representation(a, j, parts, cache=mesh_cache)
            item['mesh'] = proof
            code = 'excluded'
            v.checked.check_report(j)
            v.targets[j] = proof['representation']
            scope, axis, direction, component = _definition(v, j, walls)
            info = projection.describe(v, i, j, item['total'], pts, item['name'], scope, axis, direction, component,
                                       proof['sides'], flow)
            item.update(axis=list(axis), component=component, reference_values=info['reference'],
                        lab=info['coordinate_system_id'])
            role, why = projection.identify(role_label(a.name(j)), axis, flow, component, kind, item['overall'],
                                            monitor_name=role_label(item['name']))
            if not item['overall']:
                item.update(status='component', reason=why or '活动壁面子集，单独保留')
                continue
            require(not control_error, control_error)
            require(not flow_error, flow_error)
            require(len(reports) <= LIMIT, '报告清单超出检查预算，无法确认总体报告唯一性')
            require(item['lab'] == packet['flow']['lab'], '报告与来流坐标系不同')
            if role is None:
                reject(item, 'projection', why)
                continue
            item.update(status='candidate', role=role)
            candidates[role].append((item, scope, pts))
        except ERRORS as exc:
            reject(item, code, exc)
        finally:
            # Never weaken the legacy path for explicit FV references. Keep
            # unproved proxies out of it, even when another report is valid.
            if coefficient and a.typ(a.link(j, 'Representation')) != FV and item['status'] in (
                    'excluded', 'representation_unverified', 'absent', 'unpaired'):
                v.blocked[i] = item['reason']
    packet['parameters'] = list(v.checked.parameters.values())
    force = [x for x in items if x['coefficient'] or not x['report']]
    packet['available'] = sum(bool(x['samples']) for x in force)
    packet['max_samples'] = max((x['samples'] for x in force), default=0)

    def stop(state, why, fix=None):
        packet.update(state=state, reason=str(why)[:300], recovery=RECOVER[fix or state])
        for row in items:
            if row['status'] == 'candidate':
                reject(row, 'unpaired', why, fix or state)
        return packet

    if len(reports) > LIMIT:
        return stop('excluded', f'共有 {len(reports)} 个报告监视器，仅检查前 {LIMIT} 个，整体唯一性未知', 'limit')
    if not force or all(x['status'] == 'absent' for x in force):
        return stop('absent', '没有保存可识别的总体力系数监视器历史')
    if any(len(candidates[k]) > 1 for k in ('cl', 'cd')):
        return stop('excluded', '同一物理分量存在多个总体报告，不能按名称择一')
    if not candidates['cl'] or not candidates['cd']:
        for state in ('representation_unverified', 'excluded', 'projection'):
            issue = next((x for x in force if x['status'] == state and x.get('overall', True)), None)
            if issue:
                return stop('excluded' if state == 'projection' else state,
                            f"#{issue['id']} {issue['name']} · {issue['reason']}", state)
        if control_error:
            return stop('excluded', control_error, 'solver')
        return stop('unpaired', '缺少同一范围、相同迭代步的总体 CL 或 CD')
    lift, ls, lp = candidates['cl'][0]
    drag, ds, dp = candidates['cd'][0]
    if ls != ds:
        return stop('unpaired', '总体 CL 与 CD 的作用面、参考值或实际体网格不一致')
    steps = [p[0] for p in lp]
    if ([p[0] for p in dp] != steps or any(y != x + 1 for x, y in zip(steps, steps[1:])) or
            not steps or steps[-1] != step):
        return stop('unpaired', '升阻力迭代索引有缺口、错位或未到保存步，未按行强行配对')
    selected = {'cl': (lift, lp), 'cd': (drag, dp)}
    for k in ('cm', 'cdp', 'cdf'):
        for row, scope, pts in candidates[k]:
            if (len(candidates[k]) != 1 or scope != ds or [p[0] for p in pts] != steps or
                    k != 'cm' and math.dist(row['axis'], drag['axis']) > 1e-7):
                reject(row, 'unpaired', '分量不唯一，或与总体载荷作用面、参考量、轴向、迭代索引不匹配')
            else:
                selected[k] = row, pts
    # A perpendicular force alone is not a positive lift axis in 3-D.
    # Verify the oriented triad against an explicit pitch report or the XY plane.
    cm = selected.get('cm')
    is_pitch = cm and re.search(r'俯仰|pitch|^c[_ ]?m(?:$|[^a-z])', cm[0]['report_name'], re.I)
    if (is_pitch and abs(sum(a*b for a, b in zip(cm[0]['axis'], flow))) < 1e-6
            and math.dist(cross(flow, cm[0]['axis']), lift['axis']) < 1e-6):
        packet['axis_check'] = 'flow_cross_pitch'
    elif (not a.ids('ThreeDimensionalModel') and a.ids('TwoDimensionalModel') and
          abs(flow[2]) < 1e-6 and math.dist([-flow[1], flow[0], 0], lift['axis']) < 1e-6):
        packet['axis_check'] = 'xy'
        if cm and math.dist(cm[0]['axis'], [0, 0, 1]) >= 1e-6:
            reject(cm[0], 'projection', '力矩轴与当前二维平面法向不一致')
            selected.pop('cm')
    else:
        return stop('excluded', '未核实升力正向与来流、俯仰轴的关系，仅保留原始投影', 'projection')
    if math.dist(drag['axis'], flow) > 1e-6:
        return stop('excluded', '阻力轴与来流方向不一致', 'projection')
    if not re.fullmatch('[0-9a-f]{64}', checksum or ''):
        return stop('excluded', '缺少原始存档的 SHA-256 关联')
    for k, (item, pts) in selected.items():
        item['status'] = 'paired'
        packet['roles'][k] = item['id']
    if lift['mesh']['kind'] == PROXY:
        v.lifts.add(lift['report'])
    packet.update(state='paired', start=steps[0], end=step,
                  rows=[[s] + [selected[k][1][n][1] if k in selected else None for k in packet['columns'][1:]]
                        for n, s in enumerate(steps)])
    return packet


def role_label(label):
    # Common Chinese spelling variations are hints only. Do not translate
    # selections for wings, bodies, trim parts or load directions.
    name = re.sub(r'[\s_·-]+(?=[\u3400-\u9fff])', '', label.strip())
    return re.sub(r'^(?:全机|整机|整体|飞机总体|全车)(?:总)?(?=升力|阻力|俯仰|压力阻力|摩擦阻力)', '总体', name)


def empty_continuum_scope(a,step):
    """Recover a missing inventory only when one region has a unique
    participating continuum and the extra active continua own no region.
    Never overwrite a conflicting, nonempty selection.
    """
    active=owners(a)
    require(len(active)==1,'未找到唯一区域')
    r=next(iter(active))
    c=one(active[r],'区域重复关联')
    require(set(a.ids('Region'))=={r},'存在未核实区域')
    empty=[]
    for item in a.ids('PhysicsContinuum'):
        if item==c or a.rec(item).get('IsActive')is not True:continue
        domain=a.link(item,'domain')
        require(domain and a.link(domain,'regions')and not a.links(a.link(domain,'regions'),'list'),
                '其他物理连续体的关联未核实')
        empty.append(int(item))
    require(empty,'没有已核实的空连续体')
    main=a.link(r,'BoundaryManager')
    require(a.link(main,'Parent')==r,'边界管理器归属不符')
    parts=set(a.links(main))
    require(parts=={b for b in a.ids('Boundary')if a.link(b,'Region')==r},'原始边界清单不一致')
    selected={i for i in parts if boundary_kind(a,i)=='WallBoundary'}
    _,streams,other=steady_state(a,step,selected)
    require(selected and streams and not other,'只有核实壁面和远场的定常模型可补读')
    finite=one((v for v in a.ids('FvRegion')if a.link(v,'Region')==r),'体区域不唯一')
    rep=a.link(a.link(finite,'Parent'),'Parent')
    require(typed(a,rep,'FvRepresentation')and volume_proof(a,rep).get(r)==finite,'无体网格注册')
    return selected,{i for i,k in streams},dict(region=int(r),continuum=int(c),unused=empty,rep=int(rep))


def collect(a, c, source, step, walls, fields, open_faces, legacy):
    """Retain all existing residual, selection and normalization checks."""
    checksum = next((x.get('sha256') for x in c.data['evidence'] if x.get('path') == a.path.name), None)
    v = VerifiedView(a)
    recovery=None
    if not walls and not open_faces and not fields:
        try:
            walls,open_faces,recovery=empty_continuum_scope(a,step)
        except ERRORS:
            pass
    try:
        packet = inspect_monitors(a, step, walls, checksum, view=v)
    except ERRORS as exc:
        # Optional audit failure must not bypass the original FV guard.
        packet = dict(schema='CFDLens.MonitorAudit/1', source=checksum, step=step, time='unknown',
                      state='excluded', count=len(a.ids('ReportMonitor')), available=0, max_samples=0,
                      inventory=[], parameters=[], roles={}, rows=[],
                      columns=['step', 'cl', 'cd', 'cm', 'cdp', 'cdf'],
                      reason=str(exc)[:300], recovery=RECOVER['excluded'])
        v = VerifiedView(a)
    if recovery is not None:
        packet['scopeRecovery']=recovery
        if packet.get('flow') and packet['state']=='paired':
            fields=[dict(FlowDirectionProfile=(packet['flow']['direction'],'')) for v0 in packet['flow']['profiles']]
    c.data['monitor_review'] = packet
    # Surface integration has its own stricter scope. Leave it untouched.
    # Do not change the existing route for literal, directly linked FV reports.
    extension = bool(v.blocked or v.checked.parameters or
                     any(x.get('representation_type') == PROXY for x in packet['inventory']))
    flow = packet.get('flow')
    if extension and flow and fields and len(fields) == len(flow['profiles']):
        fields = [dict(f, FlowDirectionProfile=(flow['direction'], '')) for f in fields]
    legacy(v if extension else a, c, source, step, walls, fields, open_faces)
    if packet['state'] == 'paired':
        for role, i in packet['roles'].items():
            col = packet['columns'].index(role)
            hits = [x for x in c.data['curves'] if (x.get('projection') or {}).get('monitor_id') == i]
            if len(hits) != 1 or hits[0]['points'] != [[r[0], r[col]] for r in packet['rows']]:
                reason = f'#{i} 原始数组无法与已保留的报告投影逐点复核'
                packet.update(state='excluded', reason=reason, recovery=RECOVER['excluded'], rows=[], roles={})
                for item in packet['inventory']:
                    if item['status'] == 'paired':
                        reject(item, 'excluded', reason)
                break
            next(x for x in packet['inventory'] if x['id'] == i)['curve'] = hits[0]['key']
