"""Optional, read-only cross-check of the saved wall fields against STAR 2510 cells.

The compact surface order is joined to native face offsets using boundary identity,
vertex identities, coordinates and face winding. Only selected owner cells are
reconstructed. The stored wall distance and the geometric centroid projection
have different definitions and are always reported separately.
"""
from __future__ import annotations

import base64
import hashlib
import json
import math
from pathlib import Path
import re
import time
import zlib

from adapters import component_loads, field_surface, native_ledger, plane_codec
from adapters import volume_star as star
from adapters.cut_memory import CutMemoryHold

_SCHEMA = "CFDLens.WallGeometry/1"
_MIB = 1024 * 1024
_MAX_INPUT = 20 * _MIB
_MAX_PROFILE = 12 * _MIB
_MAX_FACES = 100_000
_MAX_VERTICES = 130_000
_MAX_VOLUME_FACES = 8_000_000
_MAX_GROUPS = 160
_MAX_OWNER_FACES = 128
_MAX_LOCAL_LINKS = 262_144
_MAX_SECONDS = 22
_HEX = re.compile(r"[0-9a-f]{64}")


class _Reject(ValueError):
    """Only pass caller-independent error codes back to the report."""


def _need(ok, code):
    if not ok:
        raise _Reject(code)


def _finite(x):
    return type(x) in (int, float) and math.isfinite(x)


def _positive(x):
    return _finite(x) and x > 0


def _index(i, size):
    return type(i) is int and 0 <= i < size


def _same(a, b):
    return _finite(a) and _finite(b) and math.isclose(a, b, rel_tol=1.e-11, abs_tol=1.e-13)


def _metadata(d, digest):
    """Refuse displaced fields and ambiguous summaries before decoding geometry."""
    _need(type(digest) is str and _HEX.fullmatch(digest), "source")
    _need(d.get("kind") == "STAR-CCM+" and d.get("source") == "REAL", "case")
    _need(all(d.get(k) in (None, digest) for k in ("desktop_source", "scene_source_sha256")), "source")
    desc = d.get("surface") or {}
    m = desc.get("fields") or {}
    if desc.get("available") is not True or "yplus" not in m:
        return None
    _need(desc.get("sha256") == digest and _HEX.fullmatch(desc["content_sha256"]), "source")
    _need(desc["coordinate_unit"] == "m" and m["yplus"]["unit"] == "1", "unit")
    _need(type(desc["step"]) is int and desc["step"] > 0, "step")
    _need(type(desc["region_id"]) is int and desc["region_id"] > 0, "region")
    _need(0 < desc["bytes"] <= _MAX_INPUT and 0 < desc["face_count"] <= _MAX_FACES and
          0 < desc["vertex_count"] <= _MAX_VERTICES, "surface_budget")
    review = d.get("aero_review")
    if review:
        _need(review.get("source") == digest and review.get("step") == desc["step"], "review")
    return desc


def _snapshot(d, desc):
    s = json.loads(plane_codec.raw_payload(d, "surface"))
    _need(s.get("schema") == "FoamLab.FieldSurface/1" and s.get("version") == "2510 (20.06.007)", "version")
    for key in ("region_id", "step", "region", "sha256", "face_count", "vertex_count", "face_id_kind"):
        _need(s.get(key) == desc.get(key), "surface_" + key)
    n, nv = s["face_count"], s["vertex_count"]
    face_kind = s["face_id_kind"]
    _need(face_kind in ("ProstarFaceId", "local_zero_based"), "face_id_kind")
    _need(s["coordinate_unit"] == "m" and s["coordinate_system"] == "Laboratory XYZ" and
          s["location"] == "face" and s["interpolated"] is False, "surface_scope")
    _need(s["coverage"] == 1 and n == s["expected_faces"] and 0 < len(s["groups"]) <= _MAX_GROUPS and
          s["partitions"] == 1 and not s["ghosts"], "surface_coverage")
    y = s["fields"]["yplus"]
    _need(y["unit"] == "1" and y["location"] == "face" and y["coverage"] == 1, "yplus_unit")
    _need(n == len(s["face_ids"]) == len(s["faces"]) == len(y["values"]) and
          nv == len(s["vertex_ids"]) == len(s["vertices"]), "surface_width")
    _need(len(set(s["face_ids"])) == n and len(set(s["vertex_ids"])) == nv and
          all(_index(i, 2**53) for i in s["face_ids"]), "ids")
    _need(all(_finite(x) and x >= 0 for x in y["values"]), "yplus_values")
    ledger = desc["fields"]["yplus"]
    for k in ("method", "derived", "source_fields"):
        _need(ledger.get(k) == y.get(k), "yplus_origin")
    if y.get("method") == "owner_cells":
        _need(y.get("derived") is True and y.get("source_fields") ==
              ["Ustar", "FaceCellIndex", "WallDistance", "Density", "DynamicViscosityProperty"], "yplus_origin")
    for key, target in (("min", min(y["values"])), ("max", max(y["values"]))):
        i = y[key+"_index"]
        _need(_index(i, n) and i == ledger[key+"_index"] and s["face_ids"][i] == ledger[key+"_id"] and
              _same(y["values"][i], target) and _same(y[key], target) and
              _same(ledger["minimum" if key == "min" else "maximum"], target), "yplus_extrema")
    if face_kind == "local_zero_based":
        _need(all(i == x for i, x in enumerate(s["face_ids"])), "local_ids")
    # Drop unrelated pressure/load arrays before opening coordinate pages.
    s["fields"] = {"yplus": y}
    return s


def _verify_volume(v, s):
    m = v.meta
    for k in ("region_id", "fv_region_id", "region", "step", "sha256", "version"):
        _need(m[k] == s[k], "volume_" + k)
    _need(m["coordinate_unit"] == "m" and m["coordinate_system"] == s["coordinate_system"], "coordinate")
    _need(v.verts.n == v.cells.n == 1 and not v.cells.ghosts and not v.verts.ghosts and
          all(g.ranks.n == 1 and not g.ranks.ghosts for g in v._groups), "partition")
    _need(m["face_count"] <= _MAX_VOLUME_FACES, "volume_budget")


def _verify_vertices(v, s, tick):
    coords = v.coordinates()
    n = v.verts.total
    keys = s["vertex_ids"]
    _need(all(_index(i, n) for i in keys), "vertex_ids")
    # Ordered reads minimize the number of touched coordinate pages.
    for at, j in enumerate(sorted(range(len(keys)), key=keys.__getitem__)):
        if at % 4096 == 0:
            tick()
        i = keys[j]
        p = s["vertices"][j]
        _need(len(p) == 3 and all(_same(p[k], coords[3*i+k]) for k in range(3)), "coordinates")


def _select(y, start, count):
    ordered = sorted(range(start, start+count), key=y.__getitem__)
    return (("peak", max(range(start, start+count), key=y.__getitem__)), ("median", ordered[(count-1)//2]))


def _columns(v, s, tick):
    owners, velocity, samples = [], [], []
    a = v.a
    by_key = {g.key: g for g in v._groups}
    visited = set()
    table = star._Slots(a)
    index = s["vertex_ids"]
    for j, patch in enumerate(s["groups"]):
        tick()
        start, n, bid = patch["start"], patch["count"], patch["boundary_id"]
        _need(start == len(owners) and type(n) is int and 0 < n <= s["face_count"] - start and
              type(bid) is int and bid not in visited, "patch_range")
        visited.add(bid)
        key = "b" + str(bid)
        group, b = by_key[key], v.meta["boundaries"][key]
        storage = a.link(b["fv_boundary_id"], "faces")
        _need(b["is_wall"] and b["type"] == patch["type"] == "WallBoundary" and
              b["id"] == bid and b["name"] == patch.get("native_name", patch["name"]) and
              b["fv_boundary_id"] == patch["fv_boundary_id"] and storage == patch["group_id"] and
              group.n == b["face_count"] == n, "patch_identity")
        if s["face_id_kind"] == "ProstarFaceId":
            ids = field_surface._raw_ids(component_loads.Arrays(a, None), storage, n)
            _need(ids is not None and all(x == s["face_ids"][start+k] for k, x in enumerate(ids)), "native_ids")
        slot = None
        if "Ustar" in a.rec(storage)["map"]:
            slot = table.field(storage, "Ustar", "d", n)
        for at, widths, ids, owner in group.chunks(v):
            tick()
            size = len(widths)
            _need(start+at == len(owners) and len(owner) == size and all(i < v.cells.total for i in owner), "owners")
            cursor = 0
            for k, width in enumerate(widths):
                face = s["faces"][start+at+k]
                _need(len(face) == width and len(set(face)) == width and all(
                    _index(compact, len(index)) and index[compact] == ids[cursor+l]
                    for l, compact in enumerate(face)), "face_winding")
                cursor += width
            _need(cursor == len(ids), "vertex_counts")
            owners.extend(owner)
            velocity.extend(star._read(a, slot+at*8, "d", size) if slot is not None else [None]*size)
        for role, i in _select(s["fields"]["yplus"]["values"], start, n):
            samples.append(dict(group=j, index=i, face=s["face_ids"][i], offset=i-start, boundary_id=bid,
                                role=role, yplus=s["fields"]["yplus"]["values"][i], owner=owners[i]))
    _need(len(owners) == len(velocity) == s["face_count"], "surface_width")
    return owners, velocity, samples


def _values(v, name, ids):
    if name not in v._fields:
        return [None]*len(ids)
    values = v._selected(v._fields[name], ids)
    return [x if _positive(x) else None for x in values]


def _terms(v, s, owners, velocity, samples, tick, notes):
    ids = sorted(set(owners))
    lookup = {u:j for j,u in enumerate(ids)}
    distance = _values(v, "wall_distance", ids)
    density = _values(v, "density", ids)
    temperature = _values(v, "temperature", ids)
    controllers = v.a.links(v.a.link(v.meta["continuum_id"], "ModelManager"))
    spec = native_ledger.viscosity(v.a, controllers) or {}
    method = spec.get("method")
    mu_const = spec.get("mu_Pas") if method == "constant" else None
    target = s["fields"]["yplus"]
    use_owners = target.get("method") == "owner_cells"
    out = dict(owner=owners, wall_distance_m=[], owner_density_kg_m3=[], ustar_m_s=[], mu_Pas=[])
    check = []
    for i, owner in enumerate(owners):
        if i % 8192 == 0:
            tick()
        j = lookup[owner]
        h, rho, temp = distance[j], density[j], temperature[j]
        u = velocity[i]
        if not _finite(u) or u < 0:
            u = None
        mu = mu_const
        if method == "sutherland" and temp:
            t0, c = spec["T0_K"], spec["S_K"]
            mu = spec["mu_ref_Pas"] * (temp/t0)**1.5 * (t0+c)/(temp+c)
        if not _positive(mu):
            mu = None
        calc = u * h * rho / mu if u is not None and h and rho and mu else None
        if use_owners:
            _need(method == "constant" and _same(calc, target["values"][i]), "yplus_closure")
        elif not _same(calc, target["values"][i]):
            # An exported Wall Y+ can use another wall law. Do not merge
            # the two definitions just because they share a face position.
            calc = u = None
        check.append(calc)
        out["wall_distance_m"].append(h)
        out["owner_density_kg_m3"].append(rho)
        out["ustar_m_s"].append(u)
        out["mu_Pas"].append(mu)
    if any(x is None for x in check):
        notes.append("partial_yplus_closure")
    for sample in samples:
        i = sample["index"]
        sample.update({k:col[i] for k,col in out.items() if k != "owner"})
        sample.update(owner_temperature_K=temperature[lookup[sample["owner"]]],
                      reconstructed_yplus=check[i], shape="unverified", status="geometry_unavailable",
                      cell_faces=None, cell_vertices=None, wall_contacts=None, normal_height_m=None,
                      centroid_normal_m=None)
    return out, sum(x is not None for x in check), method


def _profile(result, columns):
    body = {k:result[k] for k in ("source", "surface_sha256", "region_id", "step", "count")}
    body.update(columns)
    raw = json.dumps(body, ensure_ascii=False, separators=(",", ":"), allow_nan=False).encode("utf8")
    if len(raw) > _MAX_PROFILE:
        result["notes"].append("profile_budget")
        return
    result["profile"] = dict(encoding="zlib+base64", bytes=len(raw), sha256=hashlib.sha256(raw).hexdigest(),
                             data=base64.b64encode(zlib.compress(raw, 2)).decode("ascii"))


def _sub(a, b):
    return tuple(x-y for x, y in zip(a, b))


def _dot(a, b):
    return math.fsum(x*y for x, y in zip(a, b))


def _cross(a, b):
    return (a[1]*b[2]-a[2]*b[1], a[2]*b[0]-a[0]*b[2], a[0]*b[1]-a[1]*b[0])


def _mean(points):
    return tuple(math.fsum(row)/len(points) for row in zip(*points))


def _edges(ids):
    return zip(ids, ids[1:]+ids[:1])


def _opposite(faces, base):
    """Accept an n-gon extrusion only when every side establishes a bijection."""
    floor = set(base)
    n = len(base)
    if n < 3 or len(faces) != n+2:
        return None
    candidates = [p for p in faces if len(p) == n and floor.isdisjoint(p)]
    if len(candidates) != 1:
        return None
    lid = candidates[0]
    top = set(lid)
    links = set()
    for ids in faces:
        if ids in (base, lid):
            continue
        if len(ids) != 4 or len(floor.intersection(ids)) != 2 or len(top.intersection(ids)) != 2:
            return None
        sides = [(i, j) if i in floor else (j, i) for i, j in _edges(ids) if (i in floor) != (j in floor)]
        if len(sides) != 2:
            return None
        links.update(sides)
    if len(links) != n or {i for i, _ in links} != floor or {j for _, j in links} != top:
        return None
    return lid


def _cell(faces, base, xyz):
    """Face normals follow the owner-outward convention.

    Each face is triangulated about its vertex mean. Integrating the closed,
    oriented surface gives a volume centroid for that piecewise-planar cell.
    This projection is not the solver's nearest-wall distance field.
    """
    _need(4 <= len(faces) <= _MAX_OWNER_FACES and faces.count(base) == 1, "cell_faces")
    nodes = {k for p in faces for k in p}
    pts = [xyz[i] for i in sorted(nodes)]
    _need(all(len(x) == 3 and all(_finite(y) for y in x) for x in pts), "cell_coordinates")
    origin = _mean(pts)
    local = {i: _sub(xyz[i], origin) for i in nodes}
    edges, seen, geometry = set(), set(), {}
    volumes, moments = [], [[], [], []]
    for p in faces:
        identity = frozenset(p)
        _need(3 <= len(p) <= 128 and len(p) == len(identity) and identity not in seen, "cell_faces")
        seen.add(identity)
        center = _mean([local[i] for i in p])
        area = [[], [], []]
        weights, centers = [], [[], [], []]
        for i, j in _edges(p):
            _need((i, j) not in edges, "cell_edges")
            edges.add((i, j))
            a, b = local[i], local[j]
            area2 = _cross(_sub(a, center), _sub(b, center))
            norm2 = math.hypot(*area2)
            _need(_positive(norm2), "cell_area")
            weights.append(norm2)
            # Signed tetrahedral volume relative to the local origin.
            volume6 = _dot(center, area2)
            volumes.append(volume6)
            for dim in range(3):
                summed = center[dim]+a[dim]+b[dim]
                area[dim].append(area2[dim])
                moments[dim].append(volume6*summed)
                centers[dim].append(norm2*summed)
        vector = tuple(math.fsum(a) for a in area)
        centroid = tuple(math.fsum(x)/(3*math.fsum(weights)) for x in centers)
        norm = math.hypot(*vector)
        _need(_positive(norm) and norm > 1.e-8*math.fsum(weights), "cell_area")
        geometry[p] = (vector, centroid, norm)
    _need(all((j, i) in edges for i, j in edges) and 2*(len(nodes)+len(faces)-2) == len(edges), "cell_closure")
    total_area = math.fsum(u[2] for u in geometry.values())
    net = [math.fsum(v[d] for v, _, _ in geometry.values()) for d in range(3)]
    _need(math.hypot(*net) <= total_area*1.e-8, "cell_area_closure")
    volume6 = math.fsum(volumes)
    _need(_positive(volume6) and volume6 > 1.e-9*math.fsum(map(abs, volumes)), "cell_volume")
    volume_centroid = tuple(math.fsum(v)/(4*volume6) for v in moments)
    vector, foot, norm = geometry[base]
    normal = tuple(-x/norm for x in vector)
    dist = _dot(normal, _sub(volume_centroid, foot))
    _need(_positive(dist), "centroid")
    lid = _opposite(faces, base)
    if lid is None:
        return dict(shape="transition", status="no_unique_opposite", centroid_normal_m=dist,
                    normal_height_m=None)
    vector, top, _ = geometry[lid]
    height = _dot(normal, _sub(top, foot))
    _need(_positive(height) and height > dist and _dot(vector, normal) > 0, "opposite_orientation")
    return dict(shape="hexahedron" if len(base) == 4 else "prism", status="opposite_verified",
                centroid_normal_m=dist, normal_height_m=height)


def _adjacent(v, owners, tick):
    """One streaming traversal, bounded by selected cell count and local links."""
    found = {i: [] for i in owners}
    links = 0
    for group in v._groups:
        inner = group.key is None
        for start, widths, nodes, pairs in group.chunks(v):
            tick()
            cursor = 0
            for i, width in enumerate(widths):
                left = pairs[2*i] if inner else pairs[i]
                right = pairs[2*i+1] if inner else None
                if left in found or right in found:
                    _need(left != right, "cell_pair")
                    face = tuple(nodes[cursor:cursor+width])
                    for owner in (left, right):
                        if owner not in found:
                            continue
                        links += width
                        _need(links <= _MAX_LOCAL_LINKS and len(found[owner]) < _MAX_OWNER_FACES, "contact_budget")
                        found[owner].append((group.key, start+i, face if owner == left else face[::-1]))
                cursor += width
            _need(cursor == len(nodes), "cell_connection")
    return found


def _geometry(v, s, samples, tick):
    owners = {x["owner"] for x in samples}
    cells = _adjacent(v, owners, tick)
    coords = v.coordinates()
    for row in samples:
        tick()
        links = cells[row["owner"]]
        faces = [p for _, _, p in links]
        key = "b"+str(row["boundary_id"])
        native = [p for k, offset, p in links if k == key and offset == row["offset"]]
        base = tuple(s["vertex_ids"][i] for i in s["faces"][row["index"]])
        _need(native == [base], "cell_anchor")
        ids = {i for face in faces for i in face}
        boundary = [k for k, _, _ in links if k is not None]
        row.update(cell_vertices=len(ids), cell_faces=len(faces), boundary_contacts=len(boundary),
                   wall_contacts=sum(v.meta["boundaries"][k]["is_wall"] for k in boundary))
        xyz = {i: tuple(coords[3*i+j] for j in range(3)) for i in ids}
        try:
            row.update(_cell(faces, base, xyz))
        except (_Reject, ArithmeticError, ValueError):
            row["status"] = "geometry_unverified"


def extract(path: Path, report: dict, source: str) -> dict:
    """Return bounded optional evidence. Missing evidence never changes the input."""
    start = time.monotonic()

    def tick(*_):
        if time.monotonic()-start > _MAX_SECONDS:
            raise _Reject("time_budget")

    def unavailable(code, state="unsupported"):
        return dict(schema=_SCHEMA, source=source if isinstance(source,str) and _HEX.fullmatch(source) else None,
                    step=None, region_id=None, surface_sha256=None, state=state, samples=[], notes=[code])

    try:
        if not isinstance(path, Path) or path.suffix.lower() != ".sim" or not path.is_absolute():
            return unavailable("case")
        desc = _metadata(report, source)
        if desc is None:
            return unavailable("no_yplus", "missing")
        star._resource(cut=True, paged=True)
        s = _snapshot(report, desc)
        notes = []
        result = dict(schema=_SCHEMA, state="ok", source=source, step=s["step"], region_id=s["region_id"],
                      surface_sha256=desc["content_sha256"], count=s["face_count"], notes=notes)
        with star.open_volume(path, "r"+str(s["region_id"]), expected_sha256=source, progress=tick, paged=True) as v:
            _verify_volume(v, s)
            _verify_vertices(v, s, tick)
            owners, velocity, samples = _columns(v, s, tick)
            values, matched, method = _terms(v, s, owners, velocity, samples, tick, notes)
            reference_mu = (report.get("aero_review") or {}).get("mu") or {}
            if reference_mu.get("method") == "constant":
                _need(method == "constant" and _same(reference_mu.get("mu_Pas"), values["mu_Pas"][0]),
                      "viscosity")
            result.update(samples=samples, matched=matched, viscosity=method)
            _profile(result, values)
            del values, owners, velocity
            try:
                _geometry(v, s, samples, tick)
            except _Reject as err:
                if str(err) not in ("contact_budget", "time_budget"):
                    raise
                notes.append("geometry_budget")
        if notes or any(x["shape"] == "unverified" for x in samples):
            result["state"] = "partial"
        return result
    except _Reject as err:
        return unavailable(str(err))
    except (CutMemoryHold, MemoryError):
        return unavailable("memory_hold", "missing")
    except (OSError, ValueError, TypeError, KeyError, IndexError, ArithmeticError,
            AttributeError, RuntimeError, EOFError, zlib.error):
        return unavailable("unverified")
