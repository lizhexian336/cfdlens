"""Offline regression for saved STAR settings. CPython 3.12, standard library.

The tiny, synthetic state tables below exercise the same bounded metadata
reader as the desktop build. No customer files, STAR installation or solver.
"""
from pathlib import Path
import hashlib
import json
import sys
import tempfile
import unittest
import zipfile


ROOT = Path(__file__).resolve().parents[1]
COMMON = 'star.common.'
MESH = 'star.meshing.'
PRISM = 'star.prismmesher.'


class Link(int):
    """Long-valued reference in the state table's text grammar."""
    def __repr__(self):
        return str(int(self)) + 'L'


class State:
    def __init__(self, control=1, function=0):
        self.rows = [dict(ClassName='Null')]
        self.release = '20.06.007'
        self.sim = self.add(COMMON + 'Simulation', name='do-not-export')
        self.add(COMMON + 'SimulationIterator', self.sim)
        self.ops = self.add(MESH + 'MeshOperationManager', self.sim)
        self.op = self.add(MESH + 'AutoMeshOperation', self.ops, IsDirty=False)
        self.controls = self.add(MESH + 'CustomMeshControlManager', self.op, 'Controls', Keys=[])
        self.defaults = self.add(MESH + 'AutoMeshDefaultValuesManager', self.op, 'DefaultValues')
        self.meshers = self.add(MESH + 'AutoMesherManager', self.op, 'Meshers')
        self.mesher = self.add(PRISM + 'PrismAutoMesher', self.meshers, IsDirty=False)
        self.function = self.add(PRISM + 'PrismStretchingFunction', self.mesher,
                                 'PrismStretchingFunction', Selected=function)
        self.choice = self.add(PRISM + 'PrismStretchingOption', self.mesher, 'StretchingOption',
                               Selected=control)
        self.none = self.unit('', 1., {})
        self.m = self.unit('m', 1., {1: 1})
        self.mm = self.unit('mm', .001, {1: 1})
        self.um = self.unit('µm', 1e-6, {1: 1})
        self.base = self.constant(self.defaults, None, self.m, .2, MESH + 'BaseSize')
        self.prisms = self.add(MESH + 'PrismDefaultValuesManager', self.defaults)
        self.count = self.add(PRISM + 'NumPrismLayers', self.prisms)
        self.integer = self.add(COMMON + 'IntegerValue', self.count, 'NumLayers')
        self.n = self.constant(self.integer, 'Quantity', self.none, 18.)
        self.thick = self.add(PRISM + 'PrismThickness', self.prisms)
        self.size = self.add(MESH + 'RelativeOrAbsoluteOption', self.thick,
                             'RelativeOrAbsolute', Selected=1)
        self.absolute = self.constant(self.thick, 'AbsoluteSize', self.mm, 1.2)
        self.relative = self.constant(self.thick, 'RelativeSize', self.none, 1.)
        self.h = self.constant(self.prisms, None, self.um, 2., PRISM + 'PrismWallThickness')
        self.stretch = self.add(PRISM + 'PrismLayerStretching', self.prisms)
        self.factor = self.constant(self.stretch, 'Stretching', self.none, 1.15)
        self.ratio = self.add(PRISM + 'PrismLayerThicknessRatio', self.prisms)
        self.constant(self.ratio, 'ThicknessRatio', self.none, 23.)
        self.surface = self.add('star.resurfacer.SurfaceGrowthRate', self.defaults, GrowthRateOption=1)
        self.constant(self.surface, 'GrowthRate', self.none, 1.3)
        self.volume = self.add(MESH + 'PartsTetPolyGrowthRate', self.defaults)
        self.constant(self.volume, 'GrowthRate', self.none, 1.2)
        self.reports = self.add('star.base.report.ReportManager', self.sim)
        self.moment = self.add('star.flow.MomentCoefficientReport', self.reports)
        self.radius = self.constant(self.moment, 'ReferenceRadius', self.mm, 141.2)
        self.constant(self.moment, 'ReferenceVelocity', self.none, 50.)
        self.constant(self.moment, 'ReferenceDensity', self.none, 2.)

    def add(self, cls, parent=None, field=None, **data):
        i = Link(len(self.rows))
        if parent is not None:
            data['Parent'] = parent
            if field:
                self.rows[parent][field] = i
            else:
                self.rows[parent].setdefault('Keys', []).append(i)
        self.rows.append(dict(ClassName=cls, **data))
        return i

    def unit(self, name, conversion, dims):
        return self.add(COMMON + 'Units', PresentationName=name, Conversion=conversion, Offset=0.,
                        DimensionsVector=[dims.get(i, 0) for i in range(26)])

    def constant(self, parent, field, unit, value, cls=COMMON + 'ScalarPhysicalQuantity'):
        return self.add(cls, parent, field, Active=True, Definition='', Value=value, Units=unit,
                        DimensionsVector=self.rows[unit]['DimensionsVector'].copy())

    def flow(self):
        pc = self.add(COMMON + 'PhysicsContinuum', self.sim, IsActive=True)
        self.region = self.add(COMMON + 'Region', self.sim)
        domain = self.add('Domain', pc, 'domain')
        self.add('RegionList', domain, 'regions', list=[self.region])
        self.models = self.add(COMMON + 'ModelManager', pc, 'ModelManager', IsStaged=False)
        self.add('star.flow.IdealGasModel', self.models)
        gas = self.add('star.material.SingleComponentGasModel', self.models)
        self.material = self.add('star.material.Gas', gas, 'Material')
        self.props = self.add('star.material.MaterialPropertyManager', self.material,
                              'MaterialPropertyManager')
        mw = self.add('star.material.MolecularWeightProperty', self.props)
        cp = self.add('star.energy.SpecificHeatProperty', self.props)
        self.visc = self.add('star.flow.DynamicViscosityProperty', self.props)
        for prop, cls, unit, value in (
            (mw, 'star.material.ConstantMaterialPropertyMethod', self.unit('kg/kmol', 1., {0: 1, 6: -1}), 28.9664),
            (cp, 'star.energy.ConstantSpecificHeat', self.unit('J/kg-K', 1., {0: -1, 3: -1, 12: 1}), 1003.62),
            (self.visc, 'star.material.ConstantMaterialPropertyMethod', self.unit('Pa-s', 1., {2: 1, 14: 1}), 1.8e-5)
        ):
            m = self.add(cls, prop, 'ActiveMethod')
            self.constant(m, 'Quantity', unit, value)
        self.pressure = self.unit('Pa', 1., {14: 1})
        self.kelvin = self.unit('K', 1., {3: 1})
        objs = self.add(COMMON + 'TypedObjectManager', pc, 'ObjectsManager')
        refs = self.add(COMMON + 'ReferenceValueManager', objs, Continuum=pc)
        self.rows[refs]['Parent'] = pc
        self.ref = self.constant(refs, None, self.pressure, 100000., 'star.flow.ReferencePressure')
        self.bm = self.add(COMMON + 'BoundaryManager', self.region, 'BoundaryManager')
        self.inlet = self.add(COMMON + 'Boundary', self.bm, Region=self.region)
        kind = self.add(COMMON + 'FreeStreamBoundary')
        self.stage = self.add('StageableConditionType<Boundary>', self.inlet, 'StageableConditionType',
                              IsConditionTypeStaged=False, BoundaryType=kind)
        objects = self.add(COMMON + 'TypedObjectManager', self.inlet, 'Objects')
        cond = self.add(COMMON + 'PhysicsConditionManager', objects)
        self.rows[cond]['Parent'] = self.inlet
        self.free = self.add('star.energy.FreeStreamOption', cond, Selected=0)
        self.fields = self.add(COMMON + 'PhysicsValueManager', objects)
        self.rows[self.fields]['Parent'] = self.inlet
        for cls, unit, value in (('star.flow.StaticPressureProfile', self.pressure, -750.),
                                 ('star.energy.StaticTemperatureProfile', self.kelvin, 300.),
                                 ('star.flow.MachNumberProfile', self.none, .75)):
            profile = self.add(cls, self.fields, areDefaultMethodsActive=True, areConditionalMethodsActive=False)
            method = self.add(COMMON + 'ConstantScalarProfileMethod', profile, 'Method')
            self.constant(method, 'Quantity', unit, value)
        rep = self.add(COMMON + 'FvRepresentation', self.sim, CellCount=Link(100))
        rm = self.add(COMMON + 'FvRegionManager', rep)
        self.fv = self.add(COMMON + 'FvRegion', rm, Region=self.region, CellCount=Link(100))

    def encode(self):
        header = b"{'ClassName':'STAR','FileVersion':1,'Version':4,'StatePosition':256L}\n"
        prefix = [{'ClassName': 'StarVersion', 'PresentationVersion': '2510', 'ReleaseNumber': self.release},
                  {'ClassName': 'ObjectRegistry'}]
        lines = [repr(d).replace('True', 'true').replace('False', 'false') for d in prefix + self.rows]
        return header.ljust(256, b'\x00') + ('\n'.join(lines) + '\n__eof__\n').encode()


class SavedMesh(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.temp = tempfile.TemporaryDirectory(prefix='CFDLens-mesh-test')
        cls.addClassCleanup(cls.temp.cleanup)
        cls.home = Path(cls.temp.name)
        # Use the reader shipped with this tree, even when STAR is absent.
        with zipfile.ZipFile(ROOT/'desktop'/'engine.zip') as z:
            for name in ('adapters/star_archive.pyc', 'adapters/volume_star_fields.pyc'):
                z.extract(name, cls.home)
        old_path = sys.path.copy()
        try:
            sys.path[:0] = [str(ROOT/'desktop'), str(cls.home)]
            import mesh_archive
            cls.module = mesh_archive
        finally:
            sys.path[:] = old_path

    def read(self, state, payload=None):
        data = state.encode() if payload is None else payload
        file = self.home/'settings.sim'
        file.write_bytes(data)
        digest = hashlib.sha256(data).hexdigest()
        result = self.module.extract(file, digest)
        self.assertEqual(file.read_bytes(), data)
        self.assertEqual(result['source'], digest)
        self.assertEqual(result['schema'], 'CFDLens.MeshArchive/1')
        self.assertNotIn('do-not-export', json.dumps(result, allow_nan=False))
        return result

    def test_wall_only_and_si(self):
        d = self.read(State())
        self.assertEqual((d['state'], d['custom'], d['dirty']), ('ok', False, False))
        v = d['values']
        self.assertEqual(v['mode']['value'], 'geometric')
        self.assertEqual(v['control']['value'], 'wall')
        self.assertEqual(v['base']['value'], .2)
        self.assertEqual(v['N']['value'], 18)
        self.assertEqual(v['H']['value'], .0012)
        self.assertEqual(v['h1']['value'], 2e-6)
        self.assertEqual(v['h1']['unit'], 'm')
        self.assertAlmostEqual(v['L']['value'], .1412)
        self.assertEqual(v['L']['field'], 'MomentCoefficientReport.ReferenceRadius')
        self.assertEqual(v['volumeGrowth']['value'], 1.2)
        self.assertFalse({'r', 'ratio', 'stretch', 'surfaceGrowth', 'V', 'rho'} & v.keys())

    def test_modes_separate_rates_and_inactive(self):
        for function in (0, 1):
            for option, key in ((0, 'stretch' if function else 'r'), (1, 'h1'), (2, 'ratio')):
                with self.subTest(function=function, option=option):
                    s = State(control=option, function=function)
                    s.rows[s.surface]['GrowthRateOption'] = 3
                    v = self.read(s)['values']
                    self.assertEqual(v['surfaceGrowth']['value'], 1.3)
                    self.assertEqual(v['volumeGrowth']['value'], 1.2)
                    self.assertEqual(v['mode']['value'], 'tanh' if function else 'geometric')
                    self.assertEqual({'r', 'ratio', 'h1', 'stretch'} & v.keys(), {key})
                    self.assertEqual(v[key]['value'], {0: 1.15, 1: 2e-6, 2: 23.}[option])

    def test_relative_uses_percent(self):
        s = State()
        s.rows[s.size]['Selected'] = 0
        v = self.read(s)['values']
        self.assertEqual(v['H']['value'], .002)
        self.assertTrue(v['H']['derived'])
        self.assertEqual(v['H']['inputs'], dict(base=.2, percent=1.))
        s.rows[s.base]['Definition'] = '$cached_value'
        self.assertFalse({'base', 'H'} & self.read(s)['values'].keys())

    def test_quarantine_unverified_values(self):
        for source, field, value, key in [
                ('h', 'Definition', '$cached_value', 'h1'), ('h', 'Active', False, 'h1'),
                ('h', 'AssemblyCode', 'ignored', 'h1'), ('h', 'IsDeltaValue', True, 'h1'),
                ('h', 'Parent', Link(1), 'h1'), ('h', 'ClassName', 'other.PrismWallThickness', 'h1'),
                ('h', 'Value', 0., 'h1'), ('h', 'Value', -2., 'h1'), ('h', 'Value', True, 'h1'),
                ('n', 'Value', 0, 'N'), ('n', 'Value', 3.01, 'N'), ('n', 'Value', 2**31, 'N'),
                ('absolute', 'Value', -1, 'H'), ('mm', 'Conversion', 1., 'H'),
                ('absolute', 'DimensionsVector', [0]*26, 'H'), ('mm', 'Offset', 2., 'H'),
                ('size', 'Selected', 99, 'H'), ('size', 'Selected', True, 'H'),
                ('choice', 'Selected', 99, 'h1'), ('function', 'Selected', -1, 'mode'),
                ('prisms', 'StagedClassNames', ['NumPrismLayers'], 'N')]:
            with self.subTest(source=source, field=field, value=value):
                s = State()
                s.rows[getattr(s, source)][field] = value
                d = self.read(s)
                self.assertNotIn(key, d['values'])
                self.assertNotEqual(d['state'], 'ok')

    def test_reference_ambiguity(self):
        s = State()
        s.add('star.flow.MomentCoefficientReport', s.reports)
        d = self.read(s)
        self.assertNotIn('L', d['values'])
        self.assertIn('length_ambiguous', d['notes'])
        self.assertEqual(d['values']['base']['value'], .2)

    def test_unexecuted_and_mismatched(self):
        s = State()
        s.rows[s.op]['IsDirty'] = True
        s.rows[s.h]['Value'] = 4000.
        d = self.read(s)
        self.assertTrue(d['dirty'])
        self.assertEqual(d['state'], 'partial')
        self.assertTrue({'dirty', 'size_conflict'} <= set(d['notes']))

    def test_customized_or_disabled(self):
        s = State()
        c = s.add(MESH + 'VolumeCustomMeshControl', s.controls, EnableControl=True)
        cond = s.add(MESH + 'CustomMeshControlConditionManager', c, 'CustomConditions')
        s.add(PRISM + 'VolumeControlPrismsOption', cond, Customized=True,
              CustomizeNumLayers=True, CustomizeStretching=False, CustomizeTotalThickness=False)
        d = self.read(s)
        self.assertEqual(d['state'], 'partial')
        self.assertTrue(d['custom'])
        s.rows[c]['EnableControl'] = False
        self.assertFalse(self.read(s)['custom'])

    def test_surface_override_and_staged_controls(self):
        s = State()
        c = s.add(MESH + 'SurfaceCustomMeshControl', s.controls, EnableControl=True)
        cond = s.add(MESH + 'CustomMeshControlConditionManager', c, 'CustomConditions')
        p = s.add(PRISM + 'PartsCustomizePrismMesh', cond, Customized=False)
        opt = s.add(PRISM + 'PartsCustomPrismsOption', p, 'CustomPrismsOptions',
                    Customized=False, Selected=0)
        s.add(PRISM + 'PartsCustomizePrismMeshControls', p, 'CustomPrismControls',
              CustomizeNumLayers=False, CustomizeStretching=False, CustomizeTotalThickness=False)
        self.assertFalse(self.read(s)['custom'])
        s.rows[opt]['Selected'] = 2  # disable on selected parts
        self.assertTrue(self.read(s)['custom'])
        s.rows[s.controls]['IsStaged'] = True
        self.assertIsNone(self.read(s)['custom'])

    def test_expression_and_inactive_links(self):
        s = State()
        s.add(COMMON + 'FunctionExpression', s.h, 'FunctionExpression', Definition='stale')
        self.assertNotIn('h1', self.read(s)['values'])
        s = State(control=0)
        s.rows[s.prisms]['Keys'].remove(s.stretch)
        s.add('InactiveList', s.prisms, 'InactiveObjects', list=[s.stretch])
        d = self.read(s)
        self.assertEqual(d['state'], 'partial')
        self.assertFalse({'h1', 'r', 'stretch', 'ratio'} & d['values'].keys())
        s.rows[s.prisms]['Keys'].append(s.stretch)
        self.assertEqual(self.read(s)['state'], 'unsupported')

    def test_geometric_minimum_does_not_apply_to_tanh(self):
        s = State(control=0)
        s.rows[s.factor]['Value'] = .5
        self.assertNotIn('r', self.read(s)['values'])
        s.rows[s.function]['Selected'] = 1
        d = self.read(s)
        self.assertEqual(d['values']['stretch']['value'], .5)
        self.assertNotIn('r', d['values'])

    def test_no_selection_by_order(self):
        s = State()
        s.add(MESH + 'AutoMeshOperation', s.ops)
        d = self.read(s)
        self.assertEqual(d['state'], 'ambiguous')
        self.assertEqual(d['operations'], 2)
        self.assertNotIn('N', d['values'])
        s.rows[s.ops]['Keys'] = []
        self.assertEqual(self.read(s)['state'], 'missing')
        s = State()
        s.rows[s.meshers]['Keys'] = []
        d = self.read(s)
        self.assertEqual(d['state'], 'partial')
        self.assertFalse({'N', 'H', 'mode', 'h1'} & d['values'].keys())

    def test_invalid_archive_and_link(self):
        s = State()
        s.release = '99.00'
        self.assertEqual(self.read(s)['state'], 'unsupported')
        self.assertEqual(self.read(s, b'not STAR')['state'], 'unsupported')
        s = State()
        s.rows[s.prisms]['Keys'].append(s.h)
        self.assertEqual(self.read(s)['state'], 'unsupported')
        with self.assertRaises(ValueError):
            self.module.extract(self.home/'settings.sim', 'not-a-hash')

    def test_physics_sources(self):
        s = State()
        s.flow()
        v = self.read(s)['values']
        self.assertEqual(v['Pg']['value'], -750.)
        self.assertEqual(v['Pref']['value'], 100000.)
        self.assertEqual(v['P']['value'], 99250.)
        self.assertTrue(v['P']['derived'])
        self.assertEqual(v['T']['value'], 300.)
        self.assertEqual(v['Ma']['value'], .75)
        self.assertEqual(v['mu']['value'], 1.8e-5)
        self.assertEqual(v['cells']['value'], 100)
        self.assertAlmostEqual(v['R']['value'], 287.03817589183467)
        self.assertTrue(v['gamma']['derived'])
        self.assertFalse({'V', 'rho', 'Re', 'Tt'} & v.keys())
        s.rows[s.free]['Selected'] = 2
        self.assertFalse({'Ma', 'T', 'P', 'Pg'} & self.read(s)['values'].keys())
        s.rows[s.free]['Selected'] = 0
        s.rows[s.ref]['Definition'] = '$use_cached'
        s.rows[s.fv]['CellCount'] = Link(88)
        self.assertFalse({'Pref', 'P', 'cells'} & self.read(s)['values'].keys())
        s.rows[s.stage]['IsConditionTypeStaged'] = True
        self.assertNotIn('Ma', self.read(s)['values'])

    def test_inactive_material_and_methods(self):
        s = State()
        s.flow()
        law = s.add('star.energy.SutherlandLaw', s.visc, 'ActiveMethod')
        s.constant(law, 'ReferenceValue', s.unit('Pa-s', 1., {2: 1, 14: 1}), 1.716e-5)
        s.constant(law, 'ReferenceTemperature', s.kelvin, 273.15)
        s.constant(law, 'SutherlandConstant', s.kelvin, 110.4)
        v = self.read(s)['values']
        self.assertNotIn('mu', v)
        self.assertEqual([v[k]['value'] for k in ('muRef', 'TRef', 'S')], [1.716e-5, 273.15, 110.4])
        s.rows[s.models]['IsStaged'] = True
        self.assertNotIn('T', self.read(s)['values'])

    def test_pressure_datum_and_sign(self):
        s = State()
        s.flow()
        s.rows[s.ref]['Value'] = 0.
        pressure = s.rows[s.fields]['Keys'][0]
        q = s.rows[s.rows[pressure]['Method']]['Quantity']
        s.rows[q]['Value'] = 90000.
        d = self.read(s)
        self.assertEqual(d['values']['Pref']['value'], 0.)
        self.assertEqual(d['values']['P']['value'], 90000.)
        s.rows[q]['Value'] = -12.
        v = self.read(s)['values']
        self.assertEqual(v['Pg']['value'], -12.)
        self.assertNotIn('P', v)
        s.rows[s.ref]['Value'] = -1.
        self.assertNotIn('Pref', self.read(s)['values'])


if __name__ == '__main__':
    unittest.main()
