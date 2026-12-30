"""Read STAR 2510 mesh defaults and unambiguous setup data from saved metadata.

This is an optional addendum to the existing desktop reader. No executable,
expression, path, text label or cached expression result from a SIM is used.
Only linked, active settings are eligible. They describe intended controls,
never actual layers on a wall. Source bytes are hashed by the calling worker.
"""
from pathlib import Path
import math
import re

from adapters.star_archive import Archive, Invalid, number
from adapters import volume_star_fields as native


# STAR-CCM+ 20.06.007 public option Type.getValue(), checked against the SDK.
_FUNCTION = {0: 'geometric', 1: 'tanh'}
_CONTROL = {0: 'stretch', 1: 'wall', 2: 'ratio'}
_LENGTH = {'m': 1., 'cm': .01, 'mm': .001, 'um': 1e-6, 'µm': 1e-6, 'μm': 1e-6}
_PRESSURE = {'Pa': 1., 'kPa': 1e3, 'MPa': 1e6}
# Unit label, expected stored STAR dimensions, result in SI.
_UNITS = {
    'm': (_LENGTH, {1: 1}), '1': ({'': 1.}, {}),
    'Pa': (_PRESSURE, {14: 1}), 'K': ({'K': 1.}, {3: 1}),
    'Pa·s': ({'Pa-s': 1.}, {2: 1, 14: 1}),
    'kg/m³': ({'kg/m^3': 1.}, {0: 1, 17: -1}),
    'm/s': ({'m/s': 1.}, {15: 1}),
    'kg/kmol': ({'kg/kmol': 1.}, {0: 1, 6: -1}),
    'J/(kg·K)': ({'J/kg-K': 1.}, {0: -1, 3: -1, 12: 1}),
}
_MESH = 'star.meshing.'
_PRISM = 'star.prismmesher.'
_COMMON = 'star.common.'
_SCALARS = (_COMMON + 'ScalarPhysicalQuantity', _COMMON + 'ScalarPhysicalQuantityWithBounds')
_ERRORS = (Invalid, OSError, UnicodeError, ValueError, TypeError, OverflowError, KeyError, IndexError)


def _one(items):
    return items[0] if len(items) == 1 else 0


def _owned(a, parent, key, types):
    """Both ends of an ownership link must agree."""
    if not parent:
        return 0
    child = a.link(parent, key)
    actual = a.rec(child).get('ClassName')
    if actual not in (types if isinstance(types, tuple) else (types,)):
        return 0
    return child if a.link(child, 'Parent') == parent else 0


def _keys(a, manager):
    if not manager:
        return ()
    row = a.rec(manager)
    if row.get('IsStaged') or row.get('StagedClassNames'):
        return ()
    active = a.links(manager)
    ilist = a.link(manager, 'InactiveObjects')
    if row.get('InactiveObjects') and a.typ(ilist) != 'InactiveList':
        raise Invalid('inactive')
    if len(set(active)) != len(active) or set(active).intersection(a.links(ilist, 'list')):
        raise Invalid('membership')
    return active


def _entry(a, manager, cls):
    return _one([i for i in _keys(a, manager)
                 if a.rec(i).get('ClassName') == cls and a.link(i, 'Parent') == manager])


def _selected(a, i, key='Selected'):
    choice = a.rec(i).get(key)
    return choice if type(choice) is int else None


def _value(value, unit, record, field, **data):
    return dict(value=value, unit=unit, record=int(record), field=field, **data)


def _scalar(a, i, unit, signed=False):
    """Accept configured constants, with unit and dimension checks at both ends."""
    d = a.rec(i)
    if (d.get('Active') is not True or d.get('Definition') != '' or d.get('AssemblyCode')
            or d.get('IsDeltaValue')):
        return None
    if d.get('FunctionExpression'):
        e = _owned(a, i, 'FunctionExpression', _COMMON + 'FunctionExpression')
        if a.rec(e).get('Definition') != '':
            return None
    u = a.rec(a.link(i, 'Units'))
    names, shape = _UNITS[unit]
    expected = [shape.get(k, 0) for k in range(26)]
    name = u.get('PresentationName')
    for obj in (d, u):
        dims = obj.get('DimensionsVector')
        if dims != expected or any(type(x) is not int for x in dims):
            return None
    if (u.get('ClassName') != _COMMON + 'Units' or not isinstance(name, str)
            or name not in names or not number(u.get('Conversion'))
            or not number(u.get('Offset')) or u['Offset'] != 0
            or u['Conversion'] != names[name] or not number(d.get('Value'))):
        return None
    x = d['Value'] * names[name]
    if not math.isfinite(x) or abs(x) >= 1e60 or (not signed and x <= 0):
        return None
    return x


def _put(a, values, key, i, field, unit='1', *, signed=False, **data):
    x = _scalar(a, i, unit, signed)
    if x is None or (key == 'Pref' and x < 0) or (key in ('r', 'ratio') and x < 1):
        return None
    if unit == 'm':
        data['rawUnit'] = a.rec(a.link(i, 'Units'))['PresentationName']
        data['rawValue'] = a.rec(i)['Value']
    values[key] = _value(x, unit, i, field, **data)
    return x


def _custom(a, op):
    """Inspect enabled custom surface and volume controls. None means unknown."""
    controls = _owned(a, op, 'Controls', _MESH + 'CustomMeshControlManager')
    if (not controls or 'Keys' not in a.rec(controls) or a.rec(controls).get('IsStaged')
            or a.rec(controls).get('StagedClassNames')):
        return None
    unknown = False
    for c in _keys(a, controls):
        enabled = a.rec(c).get('EnableControl')
        if enabled is False:
            continue
        if enabled is not True or a.link(c, 'Parent') != controls:
            unknown = True
            continue
        m = _owned(a, c, 'CustomConditions', _MESH + 'CustomMeshControlConditionManager')
        if a.typ(c) == 'SurfaceCustomMeshControl':
            option = _entry(a, m, _PRISM + 'PartsCustomizePrismMesh')
            mode = _owned(a, option, 'CustomPrismsOptions', _PRISM + 'PartsCustomPrismsOption')
            setup = _owned(a, option, 'CustomPrismControls', _PRISM + 'PartsCustomizePrismMeshControls')
            selected = _selected(a, mode)
            if selected in (1, 2) or a.rec(mode).get('Customized') is True:
                return True
            if selected != 0 or not setup or a.rec(mode).get('Customized') is not False:
                unknown = True
        elif a.typ(c) == 'VolumeCustomMeshControl':
            option = setup = _entry(a, m, _PRISM + 'VolumeControlPrismsOption')
        else:
            unknown = True
            continue
        fields = a.rec(setup)
        flags = [a.rec(option).get('Customized'), fields.get('CustomizeNumLayers'),
                 fields.get('CustomizeTotalThickness'), fields.get('CustomizeStretching'),
                 fields.get('VolumeControlBaseSizeOption', False)]
        flags.extend(x for k, x in fields.items()
                     if isinstance(k, str) and k.startswith(('Customize', 'Override')))
        if any(flag is True for flag in flags):
            return True
        if any(flag is not False for flag in flags):
            unknown = True
    return None if unknown else False


def _prisms(a, mesher, defaults, values, notes):
    mode = _owned(a, mesher, 'PrismStretchingFunction', _PRISM + 'PrismStretchingFunction')
    choice = _owned(a, mesher, 'StretchingOption', _PRISM + 'PrismStretchingOption')
    function = _FUNCTION.get(_selected(a, mode))
    control = _CONTROL.get(_selected(a, choice))
    if function:
        values['mode'] = _value(function, '', mode, 'PrismStretchingFunction.Selected')
    if control:
        values['control'] = _value(control, '', choice, 'PrismStretchingOption.Selected')

    count = _entry(a, defaults, _PRISM + 'NumPrismLayers')
    integer = _owned(a, count, 'NumLayers', _COMMON + 'IntegerValue')
    q = _owned(a, integer, 'Quantity', _SCALARS)
    n = _scalar(a, q, '1')
    if n is not None and n.is_integer() and n <= 2147483647:
        values['N'] = _value(int(n), '1', q, 'NumPrismLayers.NumLayers', owner=int(count))

    thick = _entry(a, defaults, _PRISM + 'PrismThickness')
    size = _owned(a, thick, 'RelativeOrAbsolute', _MESH + 'RelativeOrAbsoluteOption')
    if _selected(a, size) == 1:
        q = _owned(a, thick, 'AbsoluteSize', _SCALARS)
        _put(a, values, 'H', q, 'PrismThickness.AbsoluteSize', 'm', owner=int(thick))
    elif _selected(a, size) == 0 and 'base' in values:
        # 2510 size controls store the displayed percentage, not the fraction.
        q = _owned(a, thick, 'RelativeSize', _SCALARS)
        pct = _scalar(a, q, '1')
        base = values['base']['value']
        if pct is not None and 0 < pct * base / 100 < 1e60:
            values['H'] = _value(pct * base / 100, 'm', q, 'PrismThickness.RelativeSize',
                                 derived=True, owner=int(thick), inputs=dict(base=base, percent=pct))

    # InactiveList can still contain a numeric 1.5 when WALL_THICKNESS is
    # selected. Neither this cached value nor a core/surface rate is a ratio.
    if control == 'wall':
        wall = _entry(a, defaults, _PRISM + 'PrismWallThickness')
        _put(a, values, 'h1', wall, 'PrismWallThickness.Value', 'm')
    elif control == 'stretch' and function:
        entry = _entry(a, defaults, _PRISM + 'PrismLayerStretching')
        q = _owned(a, entry, 'Stretching', _SCALARS)
        key = 'r' if function == 'geometric' else 'stretch'
        _put(a, values, key, q, 'PrismLayerStretching.Stretching', owner=int(entry))
    elif control == 'ratio':
        entry = _entry(a, defaults, _PRISM + 'PrismLayerThicknessRatio')
        q = _owned(a, entry, 'ThicknessRatio', _SCALARS)
        _put(a, values, 'ratio', q, 'PrismLayerThicknessRatio.ThicknessRatio', owner=int(entry))
    if function == 'tanh':
        notes.append('tanh')
    if 'h1' in values and 'H' in values:
        first, total = values['h1']['value'], values['H']['value']
        if first > total or (n == 1 and first != total) or (n and n > 1 and first >= total):
            notes.append('size_conflict')
    required = {'wall': 'h1', 'ratio': 'ratio',
                'stretch': 'r' if function == 'geometric' else 'stretch'}.get(control)
    if not {'N', 'H', 'mode', 'control', required}.issubset(values):
        notes.append('prism_incomplete')


def _mesh(a, result):
    values, notes = result['values'], result['notes']
    manager = _one(a.ids('MeshOperationManager'))
    if not manager or a.link(manager, 'Parent') != _one(a.ids('Simulation')):
        notes.append('manager_missing')
        return
    ops = [i for i in _keys(a, manager)
           if a.rec(i).get('ClassName') == _MESH + 'AutoMeshOperation' and a.link(i, 'Parent') == manager]
    result['operations'] = len(ops)
    if len(ops) != 1:
        result['state'] = 'ambiguous' if ops else 'missing'
        notes.append('multiple_operations' if ops else 'no_operation')
        return
    op = ops[0]
    result['operation'] = int(op)
    result['custom'] = _custom(a, op)
    managers = _owned(a, op, 'Meshers', _MESH + 'AutoMesherManager')
    defaults = _owned(a, op, 'DefaultValues', _MESH + 'AutoMeshDefaultValuesManager')
    mesher = _entry(a, managers, _PRISM + 'PrismAutoMesher')
    dirty = [a.rec(i).get('IsDirty') for i in (op, mesher)]
    if any(v is True for v in dirty) or a.rec(op).get('IsInPreExecuteState') is True:
        result['dirty'] = True
    elif all(v is False for v in dirty):
        result['dirty'] = False
    if result['dirty'] is not False:
        notes.append('dirty' if result['dirty'] else 'execution_unknown')
    if result['custom'] is not False:
        notes.append('custom' if result['custom'] else 'custom_unknown')
    base = _entry(a, defaults, _MESH + 'BaseSize')
    if _put(a, values, 'base', base, 'BaseSize.Value', 'm') is None:
        notes.append('base_missing')
    # 0/1/2 are presets. Only 3 means the scalar itself is the requested rate.
    surface = _entry(a, defaults, 'star.resurfacer.SurfaceGrowthRate')
    if _selected(a, surface, 'GrowthRateOption') == 3:
        q = _owned(a, surface, 'GrowthRate', _SCALARS)
        _put(a, values, 'surfaceGrowth', q, 'SurfaceGrowthRate.GrowthRate', owner=int(surface))
    volume = _entry(a, defaults, _MESH + 'PartsTetPolyGrowthRate')
    q = _owned(a, volume, 'GrowthRate', _SCALARS)
    _put(a, values, 'volumeGrowth', q, 'PartsTetPolyGrowthRate.GrowthRate', owner=int(volume))
    prism_defaults = _entry(a, defaults, _MESH + 'PrismDefaultValuesManager')
    if mesher and prism_defaults:
        _prisms(a, mesher, prism_defaults, values, notes)
    else:
        notes.append('no_prism')
    result['state'] = 'partial' if any(n != 'tanh' for n in notes) else 'ok'


def _reference(a, values, notes):
    """A moment normalization length is a candidate only. Never equate it to x."""
    manager = _one(a.ids('ReportManager'))
    if not manager or a.link(manager, 'Parent') != _one(a.ids('Simulation')):
        return
    moments = [i for i in _keys(a, manager)
               if a.rec(i).get('ClassName') == 'star.flow.MomentCoefficientReport']
    if len(moments) > 1:
        notes.append('length_ambiguous')
        return
    report = _one(moments)
    if report and a.link(report, 'Parent') == manager:
        q = _owned(a, report, 'ReferenceRadius', _SCALARS)
        if _put(a, values, 'L', q, 'MomentCoefficientReport.ReferenceRadius', 'm',
                owner=int(report)) is not None:
            notes.append('moment_reference')


def _objects(a, owner, key, cls):
    if not owner:
        return 0
    group = _owned(a, owner, key, _COMMON + 'TypedObjectManager')
    return _one([i for i in _keys(a, group)
                 if a.typ(i) == cls and a.link(i, 'Parent') == owner])


def _material(a, active, values):
    model = _one(active.get('SingleComponentGasModel', ()))
    gas = _owned(a, model, 'Material', 'star.material.Gas')
    props = _owned(a, gas, 'MaterialPropertyManager', 'star.material.MaterialPropertyManager')
    if not props:
        return

    def constant(cls, method='star.material.ConstantMaterialPropertyMethod'):
        prop = _entry(a, props, cls)
        selected = _owned(a, prop, 'ActiveMethod', method)
        return _owned(a, selected, 'Quantity', _SCALARS)

    viscosity = _entry(a, props, 'star.flow.DynamicViscosityProperty')
    law = _owned(a, viscosity, 'ActiveMethod', 'star.energy.SutherlandLaw')
    if law:
        for key, field, unit in [('muRef', 'ReferenceValue', 'Pa·s'),
                                 ('TRef', 'ReferenceTemperature', 'K'),
                                 ('S', 'SutherlandConstant', 'K')]:
            q = _owned(a, law, field, _SCALARS)
            _put(a, values, key, q, 'SutherlandLaw.' + field, unit, owner=int(law))
    else:
        q = constant('star.flow.DynamicViscosityProperty')
        _put(a, values, 'mu', q, 'DynamicViscosityProperty.ActiveMethod', 'Pa·s')
    if 'ConstantDensityModel' in active and 'IdealGasModel' not in active:
        q = constant('star.flow.ConstantDensityProperty')
        _put(a, values, 'rho', q, 'ConstantDensityProperty.ActiveMethod', 'kg/m³')
    if 'IdealGasModel' not in active or 'ConstantDensityModel' in active:
        return

    # Keep the same material-property and gas equation as the field reader.
    mw = constant('star.material.MolecularWeightProperty')
    cp = constant('star.energy.SpecificHeatProperty', 'star.energy.ConstantSpecificHeat')
    molecular = _scalar(a, mw, 'kg/kmol')
    specific = _scalar(a, cp, 'J/(kg·K)')
    if molecular is None or specific is None:
        return
    state = native._gas(a, active)
    if not state or state['mw_kg_kmol'] != molecular or state['cp_J_kg_K'] != specific:
        return
    inputs = dict(mw=molecular, cp=specific)
    values['R'] = _value(state['R_J_kg_K'], 'J/(kg·K)', mw, 'MolecularWeightProperty.ActiveMethod',
                         derived=True, inputs=inputs, owner=int(gas))
    values['gamma'] = _value(state['gamma'], '1', cp, 'SpecificHeatProperty.ActiveMethod',
                             derived=True, inputs=inputs, owner=int(gas))


def _boundary(a, region, values, ideal):
    """Require a unique explicitly configured far field or velocity inlet."""
    manager = _owned(a, region, 'BoundaryManager', _COMMON + 'BoundaryManager')
    candidates = []
    for b in _keys(a, manager):
        if a.typ(b) != 'Boundary' or a.link(b, 'Region') != region or a.link(b, 'Parent') != manager:
            return
        control = a.link(b, 'StageableConditionType')
        if a.rec(control).get('IsConditionTypeStaged') is not False or a.link(control, 'Parent') != b:
            return
        kind = a.typ(a.link(control, 'BoundaryType'))
        if kind in ('FreeStreamBoundary', 'InletBoundary'):
            candidates.append((b, kind))
        elif kind not in ('WallBoundary', 'SymmetryBoundary', 'PressureBoundary', 'AxisBoundary'):
            return
    if len(candidates) != 1:
        return
    b, kind = candidates[0]
    cond = _objects(a, b, 'Objects', 'PhysicsConditionManager')
    profiles = _objects(a, b, 'Objects', 'PhysicsValueManager')

    def read(key, cls, unit, signed=False):
        profile = _entry(a, profiles, cls)
        row = a.rec(profile)
        if row.get('areDefaultMethodsActive') is not True or row.get('areConditionalMethodsActive') is not False:
            return
        method = _owned(a, profile, 'Method', _COMMON + 'ConstantScalarProfileMethod')
        q = _owned(a, method, 'Quantity', _SCALARS)
        _put(a, values, key, q, cls.split('.')[-1] + '.Method', unit, signed=signed, owner=int(profile))

    if kind == 'FreeStreamBoundary':
        if _selected(a, _entry(a, cond, 'star.energy.FreeStreamOption')) != 0:
            return
        read('Ma', 'star.flow.MachNumberProfile', '1')
        read('T', 'star.energy.StaticTemperatureProfile', 'K')
        read('Pg', 'star.flow.StaticPressureProfile', 'Pa', signed=True)
        if ideal and 'Pg' in values and 'Pref' in values:
            ref, gauge = values['Pref'], values['Pg']
            absolute = ref['value'] + gauge['value']
            if 0 < absolute < 1e60:
                values['P'] = _value(absolute, 'Pa', gauge['record'], 'StaticPressureProfile.Method',
                                    derived=True, inputs=dict(Pref=ref['value'], Pg=gauge['value']),
                                    reference=ref['record'])
    elif (_selected(a, _entry(a, cond, 'star.flow.InletVelocityOption')) == 1
          and _selected(a, _entry(a, cond, 'star.motion.ReferenceFrameOption')) == 0):
        read('V', 'star.flow.VelocityMagnitudeProfile', 'm/s')


def _physics(a, values):
    region = _one(a.ids('Region'))
    pc = _one([i for i in a.ids('PhysicsContinuum') if a.rec(i).get('IsActive') is True
               and region in a.links(a.link(a.link(i, 'domain'), 'regions'), 'list')])
    if not pc or not region or a.rec(pc).get('IsActive') is not True:
        return
    regions = a.link(a.link(pc, 'domain'), 'regions')
    if a.links(regions, 'list') != [region]:
        return
    models = _owned(a, pc, 'ModelManager', _COMMON + 'ModelManager')
    if not models or a.rec(models).get('IsStaged') is not False:
        return
    active = native._state(a, pc)
    if any(len(ids) != 1 or a.link(ids[0], 'Parent') != models for ids in active.values()):
        return
    if ('IdealGasModel' in active) == ('ConstantDensityModel' in active):
        return
    refs = _objects(a, pc, 'ObjectsManager', 'ReferenceValueManager')
    if a.link(refs, 'Continuum') == pc:
        ref = _entry(a, refs, 'star.flow.ReferencePressure')
        _put(a, values, 'Pref', ref, 'ReferencePressure.Value', 'Pa', signed=True)
    _material(a, active, values)
    _boundary(a, region, values, 'IdealGasModel' in active)
    # Region and global counts must be a matching, positive pair. Zero on
    # an unmeshed setup is not an estimate of the eventual grid size.
    rep = _one(a.ids('FvRepresentation'))
    fv = _one(a.ids('FvRegion'))
    n = a.rec(fv).get('CellCount')
    manager = a.link(fv, 'Parent')
    if (rep and fv and a.link(fv, 'Region') == region and a.link(manager, 'Parent') == rep
            and _keys(a, manager) == [fv] and isinstance(n, int) and not isinstance(n, bool)
            and 0 < n < 2**53 and n == a.rec(rep).get('CellCount')):
        values['cells'] = _value(int(n), '1', fv, 'FvRegion.CellCount', owner=int(rep))


def extract(path: Path, source: str) -> dict:
    """Read metadata once. source is the worker's pre- and post-checked SHA-256."""
    if not isinstance(source, str) or not re.fullmatch('[a-f0-9]{64}', source):
        raise ValueError('source')
    out = dict(schema='CFDLens.MeshArchive/1', source=source, state='unsupported',
               operations=0, operation=None, dirty=None, custom=None, values={}, notes=[])
    try:
        with Archive(Path(path)) as a:
            _mesh(a, out)
            for read in ('reference', 'physics'):
                extra = {}
                try:
                    if read == 'reference':
                        _reference(a, extra, out['notes'])
                    else:
                        _physics(a, extra)
                except _ERRORS:
                    out['notes'].append(read + '_unverified')
                else:
                    out['values'].update(extra)
    except _ERRORS:
        out.update(state='unsupported', operation=None, dirty=None, custom=None,
                   values={}, notes=['invalid_archive'])
    return out
