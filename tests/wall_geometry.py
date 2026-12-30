"""Synthetic wall geometry checks for the packaged 3.12 reader.

No proprietary case, network, solver, or installed simulation package is needed.
"""
from pathlib import Path
from types import SimpleNamespace
from contextlib import contextmanager
from unittest.mock import patch
import base64
import copy
import hashlib
import importlib.util
import json
import math
import re
import sys
import tempfile
import unittest
import zipfile
import zlib

ROOT = Path(__file__).resolve().parents[1]
SOURCE = hashlib.sha256(b"synthetic-owner").hexdigest()


def prism(n=5, height=2.e-4, shift=0.0):
    floor = [(2. + math.cos(i*math.tau/n), -2.+math.sin(i*math.tau/n), 1.) for i in range(n)]
    vertices = floor + [(x+shift, y, z+height) for x, y, z in floor]
    base = tuple(reversed(range(n)))
    cap = tuple(range(n, 2*n))
    walls = [(j, (j+1) % n, n+(j+1) % n, n+j) for j in range(n)]
    return vertices, [base, cap, *walls]


def archive():
    vertices, polys = prism()
    nodes = polys[0]
    # Outward winding and an intentionally non-identity compact ordering.
    compact = list(nodes)
    y = dict(field="yplus", values=[10.], location="face", unit="1", coverage=1.,
             method="owner_cells", derived=True, min=10., max=10., min_index=0, max_index=0,
             source_fields=["Ustar", "FaceCellIndex", "WallDistance", "Density", "DynamicViscosityProperty"])
    group = dict(name="wall", type="WallBoundary", count=1, start=0, boundary_id=8, fv_boundary_id=12, group_id=44)
    surface = dict(schema="FoamLab.FieldSurface/1", version="2510 (20.06.007)", region_id=3,
                   fv_region_id=4, step=99, region="Region", sha256=SOURCE, face_count=1, vertex_count=len(nodes),
                   face_id_kind="local_zero_based", coordinate_unit="m", coordinate_system="Laboratory XYZ",
                   location="face", coverage=1., interpolated=False, faces=[list(range(len(nodes)))],
                   expected_faces=1, partitions=1, ghosts=0, groups=[group], fields={"yplus": y}, face_ids=[0],
                   vertex_ids=compact, vertices=[list(vertices[k]) for k in compact])
    keys = ["region_id", "step", "region", "sha256", "face_count", "vertex_count", "face_id_kind", "coordinate_unit"]
    desc = {k:surface[k] for k in keys}
    desc.update(available=True, encoding="zlib+base64", fields={"yplus":dict(unit='1', derived=True,
        source_fields=y["source_fields"][:], min_index=0, max_index=0, min_id=0, max_id=0,
        method="owner_cells", minimum=10., maximum=10.)})
    d = dict(surface=desc, source="REAL", kind="STAR-CCM+", desktop_source=SOURCE,
             aero_review=dict(source=SOURCE,step=99,mu=dict(method="constant",mu_Pas=2.e-5)))
    pack(d, surface)
    return d, surface


def pack(d, s):
    raw = json.dumps(s, separators=(",", ":")).encode("ascii")
    data = zlib.compress(raw)
    d["surface"].update(bytes=len(raw),compressed_bytes=len(data),
                        content_sha256=hashlib.sha256(raw).hexdigest())
    d["surface_blob"] = base64.b64encode(data).decode("ascii")


class Group:
    def __init__(self, key, faces):
        self.key = key
        self.n = len(faces)
        self.faces = faces
        self.ranks = SimpleNamespace(n=1, ghosts=0)

    def chunks(self, _):
        yield 0, list(map(len, self.faces)), [i for ids in self.faces for i in ids], [0]*self.n


class Volume:
    def __init__(self):
        points, faces = prism()
        self._coords = [x for p in points for x in p]
        self.verts = SimpleNamespace(n=1,ghosts=0,total=len(points))
        self.cells = SimpleNamespace(n=1,ghosts=0,total=1)
        self._fields = {"wall_distance":"d", "density":"rho", "temperature":"T"}
        self._groups = [Group("b8",faces[:1]), Group("b9",faces[1:])]
        self.a = SimpleNamespace(rec=lambda i: {"map":{"Ustar":27}},
                                 link=lambda i,k:44 if k=="faces" else 56,links=lambda i:[98])
        self.meta = dict(region_id=3, fv_region_id=4, region="Region", version="2510 (20.06.007)",
                         coordinate_unit="m", coordinate_system="Laboratory XYZ", sha256=SOURCE,
                         step=99,face_count=len(faces),continuum_id=55,
                         boundaries={"b8":dict(name="wall",is_wall=True,id=8,fv_boundary_id=12,
                                              type="WallBoundary",face_count=1),
                                     "b9":dict(is_wall=False)})
        self.values = dict(d=1.e-4, rho=1., T=250.)

    def coordinates(self):
        return self._coords

    def _selected(self, slot, ids):
        return [self.values[slot] for i in ids]


class GeometryTest(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.home = tempfile.TemporaryDirectory(prefix="CFDLens-wall-geometry-")
        cls.addClassCleanup(cls.home.cleanup)
        # Test the shipped source with the same pinned, compiled adapters as on Desktop.
        folder = Path(cls.home.name)
        with zipfile.ZipFile(ROOT/"desktop"/"engine.zip") as z:
            for name in z.namelist():
                assert re.fullmatch(r"[A-Za-z_0-9/]+\.pyc",name)
                z.extract(name,folder)
        spec=importlib.util.spec_from_file_location("cf_test_wall",ROOT/"desktop"/"wall_geometry.py")
        old = sys.path[:]
        try:
            sys.path.insert(0,str(folder))
            cls.wg=importlib.util.module_from_spec(spec)
            spec.loader.exec_module(cls.wg)
        finally:
            sys.path[:]=old

    def setUp(self):
        self.volume = Volume()
        self.d, self.s = archive()
        self.velocity = 2.
        self.viscosity = dict(method="constant",mu_Pas=2.e-5)

    def extract(self, custom=None):
        @contextmanager
        def open_volume(*args, **kwargs):
            self.assertEqual(args[1],"r3")
            self.assertEqual(kwargs["expected_sha256"],SOURCE)
            self.assertTrue(kwargs["paged"])
            yield self.volume

        w = self.wg
        with patch.object(w.star, "_resource"), patch.object(w.star, "open_volume", open_volume), \
             patch.object(w.star, "_Slots", return_value=SimpleNamespace(field=lambda *args:155)), \
             patch.object(w.star, "_read", return_value=[self.velocity]), \
             patch.object(w.native_ledger,"viscosity",return_value=self.viscosity):
            return w.extract(Path(self.home.name)/"state.sim", self.d if custom is None else custom, SOURCE)

    def test_oriented_polygon_stacks(self):
        for n in (3, 4, 5, 6, 9):
            for h in (.025, 5.e-5, 1.e-6):
                with self.subTest(n=n, h=h):
                    v,f=prism(n, h, shift=.00015)
                    g=self.wg._cell(f, f[0], v)
                    self.assertAlmostEqual(g["normal_height_m"],h,places=13)
                    self.assertAlmostEqual(g["centroid_normal_m"],h/2,places=13)
                    self.assertEqual(g["shape"],"hexahedron" if n==4 else "prism")

    def test_tetra_is_transition(self):
        v=[(0,0,0),(1,0,0),(0,1,0),(0,0,3)]
        f=[(0,2,1),(0,1,3),(1,2,3),(2,0,3)]
        g=self.wg._cell(f,f[0],v)
        self.assertEqual(g["shape"],"transition")
        self.assertEqual(g["status"],"no_unique_opposite")
        self.assertIsNone(g["normal_height_m"])
        self.assertAlmostEqual(g["centroid_normal_m"],.75)

    def test_reject_broken_cells(self):
        p, faces=prism(5,.001)
        for f in [faces[:-1],faces+[faces[-1]],faces[:-1]+[faces[-1][::-1]],
                  [row[::-1] for row in faces],faces[:-1]+[(0,1,2,2)]]:
            with self.assertRaises(ValueError):
                self.wg._cell(f,f[0],p)
        bad=copy.deepcopy(p);bad[-1]=(2.,3.,float("nan"))
        with self.assertRaises(ValueError):
            self.wg._cell(faces,faces[0],bad)

    def test_selection_order_ties(self):
        self.assertEqual(self.wg._select([100,2,8,8,3],1,4),(("peak",2),("median",4)))
        self.assertEqual(self.wg._select([100,.3,1,2,20,5],1,5),(("peak",4),("median",3)))

    def test_verified_compact_order(self):
        before=copy.deepcopy(self.d)
        row=self.extract()
        self.assertEqual(row["state"],"ok")
        self.assertEqual(row["surface_sha256"],self.d["surface"]["content_sha256"])
        self.assertEqual(row["region_id"],3)
        self.assertEqual(self.d,before)
        self.assertEqual(row["matched"],1)
        for s in row["samples"]:
            self.assertEqual(s["owner"],0)
            self.assertEqual(s["cell_faces"],7)
            self.assertEqual(s["cell_vertices"],10)
            self.assertEqual(s["wall_contacts"],1)
            self.assertEqual(s["shape"],"prism")
            self.assertAlmostEqual(s["normal_height_m"],2.e-4)
            self.assertAlmostEqual(s["centroid_normal_m"],1.e-4)
            self.assertEqual(s["reconstructed_yplus"],10.)
        p=row["profile"]
        raw=zlib.decompress(base64.b64decode(p["data"],validate=True))
        self.assertEqual(hashlib.sha256(raw).hexdigest(),p["sha256"])
        self.assertEqual(len(raw),p["bytes"])
        obj=json.loads(raw)
        self.assertEqual(obj["wall_distance_m"],[1.e-4])
        self.assertEqual(obj["mu_Pas"],[2.e-5])
        self.assertEqual(obj["owner"],[0])
        self.assertEqual(obj["ustar_m_s"],[2.])
        self.assertEqual(obj["owner_density_kg_m3"],[1.])

    def test_source_and_coverage(self):
        for update in [dict(desktop_source='b'*64),dict(scene_source_sha256='b'*64),dict(kind='OpenFOAM'),
                       dict(aero_review=dict(step=100,source=SOURCE)),dict(source='UNVERIFIED')]:
            result=self.extract({**self.d,**update})
            self.assertEqual(result["state"],"unsupported")
            self.assertNotIn("profile",result)
        for field, value in [("region_id",38),("step",100),("coordinate_unit","mm"),
                             ("face_id_kind","untracked"),("vertex_count",2000000),
                             ("content_sha256",'c'*64),("bytes",21*1024**2)]:
            record=copy.deepcopy(self.d)
            record["surface"][field]=value
            self.assertNotIn("profile",self.extract(record))

    def test_verified_wire_but_wrong_origin(self):
        for change in [
            lambda s:s["faces"][0].reverse(),
            lambda s:s["vertex_ids"].reverse(),
            lambda s:s["vertices"][0].__setitem__(0, .1),
            lambda s:s["groups"][0].update(start=1),
            lambda s:s["groups"][0].update(name="other"),
            lambda s:s["groups"][0].update(group_id=21),
            lambda s:s["groups"][0].update(boundary_id=21),
            lambda s:s["groups"][0].update(count=21),
            lambda s:s["fields"]["yplus"].update(method="other"),
            lambda s:s["fields"]["yplus"].update(max=1.e-8),
            lambda s:s["fields"]["yplus"].update(unit="m"),
            lambda s:s.update(coverage=.7),
            lambda s:s.update(interpolated=True),
            lambda s:s.update(partitions=2),
            lambda s:s.update(fv_region_id=51),
        ]:
            d,s=archive()
            change(s)
            pack(d,s)
            self.assertNotIn("profile",self.extract(d))

    def test_reject_wrong_reconstruction(self):
        self.velocity=2.3
        result=self.extract()
        self.assertEqual(result["notes"],["yplus_closure"])
        self.assertNotIn("profile",result)
        self.velocity=2.
        self.d["aero_review"]["mu"]["mu_Pas"]=3.e-6
        self.assertEqual(self.extract()["notes"],["viscosity"])

    def test_distinct_external_wall_definition(self):
        for data in (self.d["surface"],self.s):
            data["fields"]["yplus"].update(derived=False,source_fields=["wall.csv"])
            del data["fields"]["yplus"]["method"]
        pack(self.d,self.s)
        self.velocity=2.3
        result=self.extract()
        self.assertEqual(result["state"],"partial")
        self.assertIsNone(result["samples"][0]["ustar_m_s"])
        self.assertIsNone(result["samples"][0]["reconstructed_yplus"])
        self.assertEqual(result["samples"][0]["wall_distance_m"],1.e-4)

    def test_profile_cap_and_metadata_only(self):
        with patch.object(self.wg,"_MAX_PROFILE",8):
            result=self.extract()
            self.assertNotIn("profile",result)
            self.assertEqual(result["state"],"partial")
            self.assertEqual(len(result["samples"]),2)
        del self.d["surface"]["fields"]["yplus"]
        self.assertEqual(self.extract()["state"],"missing")

    def test_no_layer_inference_from_incomplete_connectivity(self):
        self.volume._groups[1].faces.pop()
        result=self.extract()
        self.assertEqual(result["state"],"partial")
        for witness in result["samples"]:
            self.assertEqual(witness["shape"],"unverified")
            self.assertIsNone(witness["normal_height_m"])
            self.assertIsNone(witness["centroid_normal_m"])

    def test_wrong_time_and_ghosts(self):
        self.volume.meta["step"]=100
        self.assertNotIn("profile",self.extract())
        self.volume.meta["step"]=99
        self.volume.verts.ghosts=1
        self.assertNotIn("profile",self.extract())


if __name__=="__main__":
    unittest.main()
