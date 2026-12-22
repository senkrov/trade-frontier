"""
Trade Frontier — Blender 4.3.2 Procedural Diorama Kit (`tools/blender/kit.py`)

Shared geometry, color-physics, custom-normal, socket, and glTF 2.0 export utilities
implementing the exact Quack (`playquack.xyz`) shader & visual contract in
`docs/VISUAL_ARCHITECTURE.md`.
"""

from __future__ import annotations

import json
import math
import os
import random
import struct
from dataclasses import dataclass, field
from typing import Iterable, Sequence

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector
from mathutils.bvhtree import BVHTree


def _build_cosine_hemisphere_rays(count: int = 24) -> tuple[tuple[float, float, float], ...]:
    """Deterministic cosine-weighted Fibonacci hemisphere (grazing rays lifted >= 0.14)."""
    rays: list[tuple[float, float, float]] = []
    golden_angle = math.pi * (3.0 - math.sqrt(5.0))
    for i in range(count):
        u = (i + 0.5) / count
        # Cosine-weighted elevation lifted slightly off the tangent plane to prevent coplanar self-hits
        r = math.sqrt(max(0.0, u * 0.94))
        z = math.sqrt(max(0.02, 1.0 - r * r))
        theta = i * golden_angle
        x = r * math.cos(theta)
        y = r * math.sin(theta)
        inv_len = 1.0 / math.sqrt(x * x + y * y + z * z)
        rays.append((x * inv_len, y * inv_len, z * inv_len))
    return tuple(rays)


_HEMI_RAYS_24: tuple[tuple[float, float, float], ...] = _build_cosine_hemisphere_rays(24)

# ---------------------------------------------------------------------------
# 1. Strict Color Physics (sRGB -> Linear, Luminance Window [#121617, #EDD5B2])
# ---------------------------------------------------------------------------

VALID_MAT_PREFIXES = (
    "Mat_Arch_",
    "Mat_Foliage_",
    "Mat_Trunk_",
    "Mat_Rock_",
    "Mat_Prop_",
    "Mat_Char_",
    "Mat_GroundNoOutline_",
)

EMISSIVE_MAT_COLORS = {
    "Emissive_Window": "#2D4759",
    "Emissive_Lantern": "#F5DEB0",
    "Emissive_Hearth": "#F2AE52",
}

MIN_SRGB_CHANNEL = 0x12 / 255.0  # #121617 scene floor
MAX_SRGB_CHANNEL = 0xF5 / 255.0  # Clean non-clipping highlight ceiling (zero muddy tint)


def srgb_channel_to_linear(c: float) -> float:
    """Exact IEC 61966-2-1 sRGB to linear conversion."""
    c = max(0.0, min(1.0, c))
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def hex_to_srgb_floats(hex_str: str) -> tuple[float, float, float]:
    h = hex_str.strip().lstrip("#")
    if len(h) != 6:
        raise ValueError(f"Invalid HEX color '{hex_str}'")
    r = int(h[0:2], 16) / 255.0
    g = int(h[2:4], 16) / 255.0
    b = int(h[4:6], 16) / 255.0
    # Enforce strict [#121617, #EDD5B2] dynamic range window
    r = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, r))
    g = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, g))
    b = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, b))
    return (r, g, b)


def hex_to_linear_rgba(
    hex_str: str,
    jitter: float = 0.0,
    rng: random.Random | None = None,
) -> tuple[float, float, float, float]:
    """Convert `#RRGGBB` to clamped linear `(r, g, b, 1.0)` with optional subtle sRGB value jitter."""
    r, g, b = hex_to_srgb_floats(hex_str)
    if jitter > 0.0 and rng is not None:
        delta = rng.uniform(-jitter, jitter)
        r = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, r + delta))
        g = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, g + delta))
        b = max(MIN_SRGB_CHANNEL, min(MAX_SRGB_CHANNEL, b + delta))
    return (
        srgb_channel_to_linear(r),
        srgb_channel_to_linear(g),
        srgb_channel_to_linear(b),
        1.0,
    )


# ---------------------------------------------------------------------------
# 2. Scene Reset & Material Factory
# ---------------------------------------------------------------------------


def clear_scene() -> None:
    """Reset Blender to a clean empty scene with zero orphaned datablocks."""
    bpy.ops.wm.read_factory_settings(use_empty=True)


def get_vc_material(name: str, roughness: float = 0.88) -> bpy.types.Material:
    """
    Create or fetch a vertex-colored material whose name matches `quackShader.ts` prefixes.
    Links `ShaderNodeVertexColor('COLOR_0') -> Principled BSDF Base Color` so glTF 2.0
    exports `COLOR_0` automatically and keeps `baseColorFactor = [1, 1, 1, 1]`.
    """
    if not name.startswith(VALID_MAT_PREFIXES):
        raise ValueError(
            f"Material '{name}' must start with one of {VALID_MAT_PREFIXES}"
        )
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0

    vc_node = nt.nodes.new("ShaderNodeVertexColor")
    vc_node.layer_name = "COLOR_0"
    nt.links.new(vc_node.outputs["Color"], bsdf.inputs["Base Color"])
    return mat


def get_emissive_material(name: str) -> bpy.types.Material:
    """
    Create or fetch an emissive socket material (`Emissive_Window`, `Emissive_Lantern`,
    or `Emissive_Hearth`) with exact sRGB-to-Linear `Principled BSDF Base Color`.
    """
    if name not in EMISSIVE_MAT_COLORS:
        raise ValueError(
            f"Unknown emissive material '{name}', expected {list(EMISSIVE_MAT_COLORS)}"
        )
    existing = bpy.data.materials.get(name)
    if existing is not None:
        return existing

    lin_rgba = hex_to_linear_rgba(EMISSIVE_MAT_COLORS[name])
    mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = lin_rgba
    bsdf.inputs["Roughness"].default_value = 0.38 if name == "Emissive_Window" else 0.55
    bsdf.inputs["Metallic"].default_value = 0.0
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    return mat


# ---------------------------------------------------------------------------
# 3. Vertex-Colored BMesh PartBuilder & Emissive MeshBuilder
# ---------------------------------------------------------------------------


def make_transform(
    pos: Sequence[float] = (0.0, 0.0, 0.0),
    rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
    scale: Sequence[float] = (1.0, 1.0, 1.0),
) -> Matrix:
    t = Matrix.Translation(Vector(pos))
    r = Euler(
        (
            math.radians(rot_deg[0]),
            math.radians(rot_deg[1]),
            math.radians(rot_deg[2]),
        ),
        "XYZ",
    ).to_matrix().to_4x4()
    s = Matrix.Diagonal((scale[0], scale[1], scale[2], 1.0))
    return t @ r @ s


class EmissiveBuilder:
    """Accumulates clean emissive meshes (without COLOR_0, preserving exact baseColorFactor)."""

    def __init__(self) -> None:
        self.bm = bmesh.new()
        self.mat_names: list[str] = []
        self._mat_map: dict[str, int] = {}

    def _mat_idx(self, mat_name: str) -> int:
        if mat_name not in self._mat_map:
            get_emissive_material(mat_name)
            self._mat_map[mat_name] = len(self.mat_names)
            self.mat_names.append(mat_name)
        return self._mat_map[mat_name]

    def is_empty(self) -> bool:
        return len(self.bm.faces) == 0

    def add_solid(
        self,
        verts: Sequence[Sequence[float]],
        faces: Sequence[Sequence[int]],
        mat_name: str,
        xform: Matrix | None = None,
    ) -> None:
        midx = self._mat_idx(mat_name)
        bm_verts = []
        pts = []
        for v in verts:
            vec = Vector(v)
            if xform is not None:
                vec = xform @ vec
            pts.append(vec)
            bm_verts.append(self.bm.verts.new(vec))
        centroid = sum(pts, Vector((0.0, 0.0, 0.0))) / max(1, len(pts))
        for f_idx in faces:
            try:
                f = self.bm.faces.new([bm_verts[i] for i in f_idx])
            except ValueError:
                continue
            f.material_index = midx
            f.normal_update()
            if (f.calc_center_median() - centroid).dot(f.normal) < 0.0:
                f.normal_flip()

    def add_box(
        self,
        center: Sequence[float],
        size: Sequence[float],
        mat_name: str,
        rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
    ) -> None:
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        verts = [
            (-hx, -hy, -hz),
            (hx, -hy, -hz),
            (hx, hy, -hz),
            (-hx, hy, -hz),
            (-hx, -hy, hz),
            (hx, -hy, hz),
            (hx, hy, hz),
            (-hx, hy, hz),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        self.add_solid(verts, faces, mat_name, make_transform(center, rot_deg))

    def add_tapered_prism(
        self,
        center: Sequence[float],
        r_bottom: float,
        r_top: float,
        height: float,
        sides: int,
        mat_name: str,
        rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
    ) -> None:
        hz = height * 0.5
        verts = []
        for ring_z, rad in ((-hz, r_bottom), (hz, r_top)):
            for i in range(sides):
                ang = (2.0 * math.pi * i) / sides + math.pi / sides
                verts.append((math.cos(ang) * rad, math.sin(ang) * rad, ring_z))
        faces: list[tuple[int, ...]] = [tuple(reversed(range(sides)))]
        faces.append(tuple(range(sides, 2 * sides)))
        for i in range(sides):
            ni = (i + 1) % sides
            faces.append((i, ni, sides + ni, sides + i))
        self.add_solid(verts, faces, mat_name, make_transform(center, rot_deg))

    def to_object(
        self,
        name: str,
        collection: bpy.types.Collection | None = None,
        parent: bpy.types.Object | None = None,
        location: Sequence[float] = (0.0, 0.0, 0.0),
    ) -> bpy.types.Object | None:
        if self.is_empty():
            self.bm.free()
            return None
        mesh = bpy.data.meshes.new(f"{name}_Mesh")
        self.bm.to_mesh(mesh)
        self.bm.free()
        for mname in self.mat_names:
            mesh.materials.append(get_emissive_material(mname))
        mesh.update()
        obj = bpy.data.objects.new(name, mesh)
        obj.location = Vector(location)
        if parent is not None:
            obj.parent = parent
        target_col = collection or bpy.context.collection
        target_col.objects.link(obj)
        return obj


class PartBuilder:
    """
    Procedural low-poly diorama builder with exact per-face/per-corner `COLOR_0` linear RGBA,
    automatic outward-normal validation, beveled masonry/timber primitives, and optional
    custom blended crown-dome split normals (`Wind_Foliage`).
    """

    def __init__(self, seed: int = 42) -> None:
        self.bm = bmesh.new()
        self.color_layer = self.bm.faces.layers.int.new("color_idx")
        # Optional per-vertex color & AO override layers (`0` / `0.0` = unset -> zero change to existing models!)
        self.vert_color_layer = self.bm.verts.layers.int.new("vert_color_idx")
        self.vert_ao_layer = self.bm.verts.layers.float.new("vert_ao_override")
        self.palette_rgba: list[tuple[float, float, float, float]] = [
            (1.0, 1.0, 1.0, 1.0)
        ]
        self._rgba_cache: dict[tuple[int, int, int], int] = {}
        self.mat_names: list[str] = []
        self._mat_map: dict[str, int] = {}
        self.rng = random.Random(seed)

    def _mat_idx(self, mat_name: str) -> int:
        if mat_name not in self._mat_map:
            get_vc_material(mat_name)
            self._mat_map[mat_name] = len(self.mat_names)
            self.mat_names.append(mat_name)
        return self._mat_map[mat_name]

    def _color_id(
        self,
        hex_str: str,
        jitter: float = 0.0,
    ) -> int:
        rgba = hex_to_linear_rgba(hex_str, jitter=jitter, rng=self.rng)
        key = (
            round(rgba[0] * 65535),
            round(rgba[1] * 65535),
            round(rgba[2] * 65535),
        )
        cid = self._rgba_cache.get(key)
        if cid is None:
            cid = len(self.palette_rgba)
            self.palette_rgba.append(rgba)
            self._rgba_cache[key] = cid
        return cid

    def set_vert_color(
        self,
        vert: bmesh.types.BMVert,
        hex_color: str,
        jitter: float = 0.0,
    ) -> None:
        """Assign a smooth per-vertex linear RGBA palette color (`COLOR_0` Gouraud interpolation)."""
        vert[self.vert_color_layer] = self._color_id(hex_color, jitter=jitter)

    def set_vert_ao(self, vert: bmesh.types.BMVert, ao: float) -> None:
        """
        Override baked cavity AO (`_AO` / `COLOR_0.a`) directly on a vertex (e.g. `0.96` so road-seam
        vertices match `RoadRibbon_Dirt`'s `occlusion = 0.04` 1:1). Stored as `ao + 1.0` so BMesh's
        default `0.0` unambiguously means "unset / use normal BVH AO".
        """
        vert[self.vert_ao_layer] = max(0.0, min(1.0, float(ao))) + 1.0

    def is_empty(self) -> bool:
        return len(self.bm.faces) == 0

    def add_solid(
        self,
        verts: Sequence[Sequence[float]],
        faces: Sequence[Sequence[int]],
        mat_name: str,
        hex_color: str,
        xform: Matrix | None = None,
        jitter: float = 0.0,
        bevel: float = 0.0,
        recalc_manifold: bool = False,
    ) -> list[bmesh.types.BMFace]:
        midx = self._mat_idx(mat_name)
        cid = self._color_id(hex_color, jitter=jitter)
        bm_verts = []
        pts = []
        for v in verts:
            vec = Vector(v)
            if xform is not None:
                vec = xform @ vec
            pts.append(vec)
            bm_verts.append(self.bm.verts.new(vec))
        centroid = sum(pts, Vector((0.0, 0.0, 0.0))) / max(1, len(pts))
        created_faces: list[bmesh.types.BMFace] = []
        for f_idx in faces:
            try:
                f = self.bm.faces.new([bm_verts[i] for i in f_idx])
            except ValueError:
                continue
            f.material_index = midx
            f[self.color_layer] = cid
            f.normal_update()
            if not recalc_manifold and (f.calc_center_median() - centroid).dot(f.normal) < 0.0:
                f.normal_flip()
            created_faces.append(f)

        if recalc_manifold and created_faces:
            bmesh.ops.recalc_face_normals(self.bm, faces=created_faces)
            for f in created_faces:
                f.normal_update()

        if bevel > 1e-4 and created_faces:
            # v0.6.0 Mesh Diet: skip sub-pixel micro-bevels (< 1.5cm) or tiny <14cm hardware/slats/rails
            # (keeps crisp bevels on hero stonework/plinths while cutting 3.67x tri bloat on tiny strips!)
            xs = [p.x for p in pts]
            ys = [p.y for p in pts]
            zs = [p.z for p in pts]
            min_dim = min(max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
            if bevel >= 0.015 and min_dim >= 0.14:
                edges = list({e for f in created_faces for e in f.edges})
                res = bmesh.ops.bevel(
                    self.bm,
                    geom=edges,
                    offset=bevel,
                    offset_type="OFFSET",
                    segments=1,
                    profile=0.5,
                    affect="EDGES",
                    clamp_overlap=True,
                )
                all_new_faces = set(created_faces) | set(res.get("faces", []))
                for nf in all_new_faces:
                    if nf.is_valid:
                        nf.material_index = midx
                        nf[self.color_layer] = cid
                        nf.normal_update()
                        if (nf.calc_center_median() - centroid).dot(nf.normal) < 0.0:
                            nf.normal_flip()
                created_faces = [nf for nf in all_new_faces if nf.is_valid]

        return created_faces

    def add_box(
        self,
        center: Sequence[float],
        size: Sequence[float],
        mat_name: str,
        hex_color: str,
        rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
        bevel: float = 0.0,
        jitter: float = 0.0,
    ) -> list[bmesh.types.BMFace]:
        hx, hy, hz = size[0] * 0.5, size[1] * 0.5, size[2] * 0.5
        verts = [
            (-hx, -hy, -hz),
            (hx, -hy, -hz),
            (hx, hy, -hz),
            (-hx, hy, -hz),
            (-hx, -hy, hz),
            (hx, -hy, hz),
            (hx, hy, hz),
            (-hx, hy, hz),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        return self.add_solid(
            verts,
            faces,
            mat_name,
            hex_color,
            xform=make_transform(center, rot_deg),
            jitter=jitter,
            bevel=bevel,
        )

    def add_beam_between(
        self,
        p0: Sequence[float],
        p1: Sequence[float],
        width: float,
        depth: float | str,
        mat_name: str,
        hex_color: str | None = None,
        bevel: float = 0.0,
        jitter: float = 0.008,
    ) -> None:
        if isinstance(depth, str):
            # Shorthand square beam: add_beam_between(p0, p1, size, mat_name, hex_color)
            hex_color = mat_name
            mat_name = depth
            depth = width
        assert hex_color is not None
        v0 = Vector(p0)
        v1 = Vector(p1)
        delta = v1 - v0
        length = delta.length
        if length < 1e-4:
            return
        mid = (v0 + v1) * 0.5
        z_axis = delta.normalized()
        ref = Vector((0.0, 1.0, 0.0)) if abs(z_axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_axis = ref.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        rot_m = Matrix((x_axis, y_axis, z_axis)).transposed().to_4x4()
        xform = Matrix.Translation(mid) @ rot_m

        hx, hy, hz = width * 0.5, depth * 0.5, length * 0.5
        verts = [
            (-hx, -hy, -hz),
            (hx, -hy, -hz),
            (hx, hy, -hz),
            (-hx, hy, -hz),
            (-hx, -hy, hz),
            (hx, -hy, hz),
            (hx, hy, hz),
            (-hx, hy, hz),
        ]
        faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        self.add_solid(
            verts, faces, mat_name, hex_color, xform=xform, jitter=jitter, bevel=bevel
        )

    def add_frustum(
        self,
        center: Sequence[float],
        r_bottom: float,
        r_top: float,
        height: float,
        sides: int,
        mat_name: str,
        hex_color: str,
        rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
        scale_xy: tuple[float, float] = (1.0, 1.0),
        bevel: float = 0.0,
        jitter: float = 0.0,
        phase_rad: float = 0.0,
    ) -> list[bmesh.types.BMFace]:
        hz = height * 0.5
        sx, sy = scale_xy
        verts = []
        for ring_z, rad in ((-hz, r_bottom), (hz, r_top)):
            for i in range(sides):
                ang = (2.0 * math.pi * i) / sides + phase_rad
                verts.append(
                    (math.cos(ang) * rad * sx, math.sin(ang) * rad * sy, ring_z)
                )
        faces: list[tuple[int, ...]] = [tuple(reversed(range(sides)))]
        faces.append(tuple(range(sides, 2 * sides)))
        for i in range(sides):
            ni = (i + 1) % sides
            faces.append((i, ni, sides + ni, sides + i))
        return self.add_solid(
            verts,
            faces,
            mat_name,
            hex_color,
            xform=make_transform(center, rot_deg),
            jitter=jitter,
            bevel=bevel,
        )

    def add_segmented_limb(
        self,
        points: Sequence[Sequence[float]],
        radii: Sequence[float],
        sides: int,
        mat_name: str,
        ring_colors: Sequence[str] | str,
        furrow_amp: float = 0.0,
        cap_ends: bool = True,
        jitter: float = 0.008,
    ) -> None:
        """
        Extrude an organic tapered/curved tube along 3D `points` with optional bark furrows
        and per-segment ring colors (e.g., birch dark lenticel bands!).
        """
        n = len(points)
        if n < 2:
            return
        midx = self._mat_idx(mat_name)
        pts = [Vector(p) for p in points]
        rings: list[list[bmesh.types.BMVert]] = []
        prev_up = Vector((0.0, 1.0, 0.0))

        for idx, p in enumerate(pts):
            if idx == 0:
                tangent = (pts[1] - pts[0]).normalized()
            elif idx == n - 1:
                tangent = (pts[-1] - pts[-2]).normalized()
            else:
                t_sum = (pts[idx] - pts[idx - 1]).normalized() + (
                    pts[idx + 1] - pts[idx]
                ).normalized()
                tangent = (
                    t_sum.normalized()
                    if t_sum.length > 1e-5
                    else (pts[idx + 1] - pts[idx]).normalized()
                )

            if abs(tangent.dot(prev_up)) > 0.92:
                prev_up = Vector((1.0, 0.0, 0.0))
            side_a = prev_up.cross(tangent).normalized()
            side_b = tangent.cross(side_a).normalized()
            prev_up = side_b

            rad = max(0.006, radii[idx])
            ring_v: list[bmesh.types.BMVert] = []
            for s in range(sides):
                ang = (2.0 * math.pi * s) / sides
                furrow = (
                    1.0 + furrow_amp * math.cos(ang * (sides // 2))
                    if furrow_amp > 0.0
                    else 1.0
                )
                r_eff = rad * furrow
                offset = side_a * (math.cos(ang) * r_eff) + side_b * (
                    math.sin(ang) * r_eff
                )
                ring_v.append(self.bm.verts.new(p + offset))
            rings.append(ring_v)

        for seg in range(n - 1):
            hex_c = (
                ring_colors
                if isinstance(ring_colors, str)
                else ring_colors[min(seg, len(ring_colors) - 1)]
            )
            cid = self._color_id(hex_c, jitter=jitter)
            seg_mid = (pts[seg] + pts[seg + 1]) * 0.5
            r0 = rings[seg]
            r1 = rings[seg + 1]
            for s in range(sides):
                ns = (s + 1) % sides
                try:
                    f = self.bm.faces.new([r0[s], r0[ns], r1[ns], r1[s]])
                except ValueError:
                    continue
                f.material_index = midx
                f[self.color_layer] = cid
                f.normal_update()
                if (f.calc_center_median() - seg_mid).dot(f.normal) < 0.0:
                    f.normal_flip()

        if cap_ends:
            c0_hex = ring_colors if isinstance(ring_colors, str) else ring_colors[0]
            c1_hex = ring_colors if isinstance(ring_colors, str) else ring_colors[-1]
            try:
                fb = self.bm.faces.new(list(reversed(rings[0])))
                fb.material_index = midx
                fb[self.color_layer] = self._color_id(c0_hex, jitter=jitter)
                fb.normal_update()
                if (pts[0] - pts[1]).dot(fb.normal) < 0.0:
                    fb.normal_flip()
            except ValueError:
                pass
            try:
                ft = self.bm.faces.new(rings[-1])
                ft.material_index = midx
                ft[self.color_layer] = self._color_id(c1_hex, jitter=jitter)
                ft.normal_update()
                if (pts[-1] - pts[-2]).dot(ft.normal) < 0.0:
                    ft.normal_flip()
            except ValueError:
                pass

    def add_gable_prism(
        self,
        ridge_axis: str,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z_eave: float,
        z_peak: float,
        mat_name: str,
        hex_color: str,
        jitter: float = 0.01,
    ) -> None:
        """Triangular gable attic infill prism with ridge along `'X'` or `'Y'`."""
        if ridge_axis.upper() == "X":
            ym = 0.5 * (y0 + y1)
            verts = [
                (x0, y0, z_eave),
                (x0, y1, z_eave),
                (x0, ym, z_peak),
                (x1, y0, z_eave),
                (x1, y1, z_eave),
                (x1, ym, z_peak),
            ]
        else:
            xm = 0.5 * (x0 + x1)
            verts = [
                (x0, y0, z_eave),
                (x1, y0, z_eave),
                (xm, y0, z_peak),
                (x0, y1, z_eave),
                (x1, y1, z_eave),
                (xm, y1, z_peak),
            ]
        faces = [
            (0, 2, 1),
            (3, 4, 5),
            (0, 1, 4, 3),
            (1, 2, 5, 4),
            (2, 0, 3, 5),
        ]
        self.add_solid(verts, faces, mat_name, hex_color, jitter=jitter)

    # -----------------------------------------------------------------------
    # 4. Signature Quack Architectural & Natural Craft Generators
    # -----------------------------------------------------------------------

    def add_stone_plinth(
        self,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z0: float,
        z1: float,
        mat_name: str = "Mat_Arch_Plinth",
        stone_palette: Sequence[str] = ("#9AA3A8", "#889299", "#AEB6BB", "#7D878E"),
        mortar_hex: str = "#6B757D",
        course_h: float = 0.28,
        palette: Sequence[str] | None = None,
    ) -> None:
        """
        Dressed ashlar fieldstone plinth resting directly on `z0` (default `0.0`):
        recessed mortar core + individual beveled perimeter stone blocks with
        staggered courses and `COLOR_0` stone variation. ZERO dirt/grass baseplates!
        """
        if palette is not None:
            stone_palette = palette
        inset = 0.032
        self.add_box(
            center=((x0 + x1) * 0.5, (y0 + y1) * 0.5, (z0 + z1) * 0.5),
            size=(max(0.1, x1 - x0 - inset * 2), max(0.1, y1 - y0 - inset * 2), z1 - z0 - 0.01),
            mat_name=mat_name,
            hex_color=mortar_hex,
        )

        total_h = z1 - z0
        n_courses = max(1, round(total_h / course_h))
        ch = total_h / n_courses
        block_depth = 0.13
        gap = 0.012

        for c in range(n_courses):
            zc = z0 + (c + 0.5) * ch
            bh = ch - 0.010
            stagger = 0.21 if (c % 2 == 1) else 0.0

            # Front (-Y) and Back (+Y) courses
            for y_face, sign in ((y0, 1.0), (y1, -1.0)):
                yc = y_face + sign * (block_depth * 0.5)
                span = x1 - x0
                cursor = x0
                first_w = 0.34 + stagger
                idx = 0
                while cursor < x1 - 0.06:
                    target_w = first_w if idx == 0 else self.rng.uniform(0.46, 0.64)
                    if cursor + target_w > x1 - 0.14:
                        target_w = x1 - cursor
                    bw = max(0.08, target_w - gap)
                    xc = cursor + target_w * 0.5
                    col = stone_palette[(c * 5 + idx + (0 if sign > 0 else 2)) % len(stone_palette)]
                    self.add_box(
                        center=(xc, yc, zc),
                        size=(bw, block_depth, bh),
                        mat_name=mat_name,
                        hex_color=col,
                        bevel=0.0,
                        jitter=0.012,
                    )
                    cursor += target_w
                    idx += 1

            # Left (-X) and Right (+X) courses between front/back corners
            iy0 = y0 + block_depth
            iy1 = y1 - block_depth
            if iy1 - iy0 > 0.14:
                for x_face, sign in ((x0, 1.0), (x1, -1.0)):
                    xc = x_face + sign * (block_depth * 0.5)
                    cursor = iy0
                    idx = 0
                    while cursor < iy1 - 0.06:
                        target_w = (0.38 + stagger * 0.6) if idx == 0 else self.rng.uniform(0.44, 0.62)
                        if cursor + target_w > iy1 - 0.14:
                            target_w = iy1 - cursor
                        bw = max(0.08, target_w - gap)
                        yc = cursor + target_w * 0.5
                        col = stone_palette[(c * 3 + idx + (1 if sign > 0 else 3)) % len(stone_palette)]
                        self.add_box(
                            center=(xc, yc, zc),
                            size=(block_depth, bw, bh),
                            mat_name=mat_name,
                            hex_color=col,
                            bevel=0.0,
                            jitter=0.012,
                        )
                        cursor += target_w
                        idx += 1

    def add_stepping_stones(
        self,
        stones: Sequence[tuple[float, float, float, float]],
        mat_name: str = "Mat_GroundNoOutline_Sandstone",
        palette: Sequence[str] = ("#AF8B61", "#916244", "#BA9970", "#9E7A53"),
    ) -> None:
        """
        Add organic flat beveled sandstone pavers (`outlineMask = 0.0`) resting on `z = 0`.
        Each entry is `(x, y, rx, ry)`.
        """
        for idx, (sx, sy, rx, ry) in enumerate(stones):
            sides = 8
            h = self.rng.uniform(0.030, 0.044)
            yaw = self.rng.uniform(0.0, 360.0)
            verts = []
            for ring_z, shrink in ((0.0, 1.0), (h, 0.86)):
                for s in range(sides):
                    ang = (2.0 * math.pi * s) / sides
                    wobble = 1.0 + self.rng.uniform(-0.10, 0.10)
                    verts.append(
                        (
                            math.cos(ang) * rx * shrink * wobble,
                            math.sin(ang) * ry * shrink * wobble,
                            ring_z,
                        )
                    )
            faces: list[tuple[int, ...]] = [tuple(reversed(range(sides)))]
            faces.append(tuple(range(sides, 2 * sides)))
            for s in range(sides):
                ns = (s + 1) % sides
                faces.append((s, ns, sides + ns, sides + s))
            col = palette[idx % len(palette)]
            self.add_solid(
                verts,
                faces,
                mat_name,
                col,
                xform=make_transform((sx, sy, 0.0), (0.0, 0.0, yaw)),
                jitter=0.014,
            )

    def add_shingle_slope(
        self,
        eave_p0: Sequence[float],
        eave_p1: Sequence[float],
        ridge_p0: Sequence[float],
        ridge_p1: Sequence[float],
        shingle_palette: Sequence[str],
        mat_roof: str = "Mat_Arch_Roof",
        mat_trim: str = "Mat_Arch_Timber",
        subroof_hex: str = "#6E472B",
        shingle_w: float = 0.25,
        course_step: float = 0.24,
        shingle_thick: float = 0.042,
        eave_kick_deg: float = 7.0,
        shingle_h: float | None = None,
    ) -> None:
        """
        Build a complete 3D staggered roof slope:
        1. Solid timber sub-roof slab so zero light leaks through.
        2. Overlapping staggered courses of beveled 3D shingles/slates with
           `7°` eave kick on the lowest 2 courses and deterministic 4-tone `COLOR_0`.
        """
        if shingle_h is not None:
            course_step = max(0.28, shingle_h)
        else:
            course_step = max(0.28, course_step)
        shingle_w = max(0.29, shingle_w)
        ep0 = Vector(eave_p0)
        ep1 = Vector(eave_p1)
        rp0 = Vector(ridge_p0)
        rp1 = Vector(ridge_p1)

        u_vec = ep1 - ep0
        width = u_vec.length
        u_dir = u_vec.normalized()

        v_vec = rp0 - ep0
        slope_len = v_vec.length
        v_dir = v_vec.normalized()

        # Ensure `n_dir` points upward (+Z) out of the roof surface
        n_dir = u_dir.cross(v_dir).normalized()
        if n_dir.z < 0.0:
            n_dir = -n_dir

        # Sub-roof backing deck (recessed slightly inside eaves/gables)
        deck_thick = 0.055
        inset_u = 0.03
        d0 = ep0 + u_dir * inset_u
        d1 = ep1 - u_dir * inset_u
        d2 = rp1 - u_dir * inset_u
        d3 = rp0 + u_dir * inset_u
        dn = -n_dir * deck_thick
        deck_verts = [
            tuple(d0 + dn),
            tuple(d1 + dn),
            tuple(d2 + dn),
            tuple(d3 + dn),
            tuple(d0),
            tuple(d1),
            tuple(d2),
            tuple(d3),
        ]
        deck_faces = [
            (0, 3, 2, 1),
            (4, 5, 6, 7),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (2, 3, 7, 6),
            (3, 0, 4, 7),
        ]
        self.add_solid(deck_verts, deck_faces, mat_trim, subroof_hex)

        # Courses of overlapping 3D shingles from eave (t=0) to ridge (t=1)
        n_courses = max(3, round(slope_len / course_step))
        actual_step = slope_len / n_courses
        shingle_len = actual_step * 1.18

        for c in range(n_courses):
            t_start = c / n_courses
            row_origin = ep0.lerp(rp0, t_start)
            row_end = ep1.lerp(rp1, t_start)
            row_span = (row_end - row_origin).length
            row_dir = (row_end - row_origin).normalized()

            # Slight 7-degree eave kick on lowest 2 courses + overlap tilt
            kick_deg = (
                eave_kick_deg
                if c == 0
                else (eave_kick_deg * 0.45 if c == 1 else 0.0)
            )
            overlap_deg = 3.8 + kick_deg
            rot_kick = Matrix.Rotation(math.radians(-overlap_deg), 3, row_dir)
            s_v = (rot_kick @ v_dir).normalized()
            s_n = row_dir.cross(s_v).normalized()
            if s_n.z < 0.0:
                s_n = -s_n

            stagger = (shingle_w * 0.5) if (c % 2 == 1) else 0.0
            cursor = 0.0
            s_idx = 0
            while cursor < row_span - 0.04:
                target_w = (shingle_w * 0.55 + stagger) if s_idx == 0 else shingle_w
                if cursor + target_w > row_span - 0.09:
                    target_w = row_span - cursor
                w_eff = max(0.06, target_w - 0.010)
                u_mid = cursor + target_w * 0.5

                # Subtle individual craftsmanship variation
                yaw_jit = math.radians(self.rng.uniform(-1.3, 1.3))
                len_eff = min(
                    shingle_len * self.rng.uniform(0.96, 1.04),
                    slope_len - c * actual_step + 0.04,
                )
                lift = 0.006 + (0.012 if c == 0 else 0.0)
                base_center = row_origin + row_dir * u_mid + n_dir * lift

                # Local basis matrix for this shingle
                su = (Matrix.Rotation(yaw_jit, 3, s_n) @ row_dir).normalized()
                sv = s_n.cross(su).normalized()
                if sv.dot(v_dir) < 0.0:
                    sv = -sv
                rot_m = Matrix((su, sv, s_n)).transposed().to_4x4()
                xform = Matrix.Translation(base_center + sv * (len_eff * 0.46) + s_n * (shingle_thick * 0.5)) @ rot_m

                # Slightly tapered shingle tile (crisp lower drip edge)
                hx0 = w_eff * 0.5
                hx1 = w_eff * 0.48
                hy = len_eff * 0.5
                hz = shingle_thick * 0.5
                s_verts = [
                    (-hx0, -hy, -hz * 0.6),
                    (hx0, -hy, -hz * 0.6),
                    (hx1, hy, -hz),
                    (-hx1, hy, -hz),
                    (-hx0, -hy, hz),
                    (hx0, -hy, hz),
                    (hx1, hy, hz * 0.45),
                    (-hx1, hy, hz * 0.45),
                ]
                s_faces = [
                    (0, 3, 2, 1),
                    (4, 5, 6, 7),
                    (0, 1, 5, 4),
                    (1, 2, 6, 5),
                    (2, 3, 7, 6),
                    (3, 0, 4, 7),
                ]
                p_idx = (c * 7 + s_idx * 3 + self.rng.randint(0, 1)) % len(shingle_palette)
                self.add_solid(
                    s_verts,
                    s_faces,
                    mat_roof,
                    shingle_palette[p_idx],
                    xform=xform,
                    jitter=0.014,
                )
                cursor += target_w
                s_idx += 1

    def add_gable_roof(
        self,
        ridge_axis: str,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z_eave: float,
        z_peak: float,
        shingle_palette: Sequence[str],
        bargeboard_hex: str = "#7C4E2E",
        ridge_hex: str | None = None,
        gable_overhang: float = 0.15,
        eave_overhang: float = 0.16,
        shingle_w: float = 0.25,
        course_step: float = 0.24,
        timber_hex: str | None = None,
        overhang: float | None = None,
        shingle_h: float | None = None,
    ) -> None:
        """
        Complete 2-slope staggered shingle gable roof with proud gable bargeboards,
        rafter tails, matching color ridge cap tiles, and `7°` eave kick!
        """
        if timber_hex is not None:
            bargeboard_hex = timber_hex
        if ridge_hex is None:
            ridge_hex = shingle_palette[min(2, len(shingle_palette) - 1)]
        if overhang is not None:
            gable_overhang = overhang
            eave_overhang = overhang
        if shingle_h is not None:
            course_step = shingle_h
        if ridge_axis.upper() == "X":
            rx0 = x0 - gable_overhang
            rx1 = x1 + gable_overhang
            ey0 = y0 - eave_overhang
            ey1 = y1 + eave_overhang
            ym = 0.5 * (y0 + y1)

            # Front (-Y) slope & Back (+Y) slope
            self.add_shingle_slope(
                (rx0, ey0, z_eave),
                (rx1, ey0, z_eave),
                (rx0, ym, z_peak),
                (rx1, ym, z_peak),
                shingle_palette,
                shingle_w=shingle_w,
                course_step=course_step,
            )
            self.add_shingle_slope(
                (rx1, ey1, z_eave),
                (rx0, ey1, z_eave),
                (rx1, ym, z_peak),
                (rx0, ym, z_peak),
                shingle_palette,
                shingle_w=shingle_w,
                course_step=course_step,
            )

            # Proud gable bargeboards on -X and +X ends
            for gx in (rx0 + 0.045, rx1 - 0.045):
                self.add_beam_between(
                    (gx, ey0 - 0.03, z_eave - 0.03),
                    (gx, ym, z_peak + 0.05),
                    width=0.09,
                    depth=0.12,
                    mat_name="Mat_Arch_Timber",
                    hex_color=bargeboard_hex,
                )
                self.add_beam_between(
                    (gx, ey1 + 0.03, z_eave - 0.03),
                    (gx, ym, z_peak + 0.05),
                    width=0.09,
                    depth=0.12,
                    mat_name="Mat_Arch_Timber",
                    hex_color=bargeboard_hex,
                )

            # Segmented ridge cap tiles along X
            span = rx1 - rx0
            n_caps = max(4, round(span / 0.28))
            cw = span / n_caps
            for i in range(n_caps):
                cx = rx0 + (i + 0.5) * cw
                self.add_box(
                    center=(cx, ym, z_peak + 0.045),
                    size=(cw - 0.012, 0.15, 0.085),
                    mat_name="Mat_Arch_Roof",
                    hex_color=ridge_hex,
                    bevel=0.014,
                    jitter=0.012,
                )
        else:
            ry0 = y0 - gable_overhang
            ry1 = y1 + gable_overhang
            ex0 = x0 - eave_overhang
            ex1 = x1 + eave_overhang
            xm = 0.5 * (x0 + x1)

            # Left (-X) slope & Right (+X) slope
            self.add_shingle_slope(
                (ex0, ry1, z_eave),
                (ex0, ry0, z_eave),
                (xm, ry1, z_peak),
                (xm, ry0, z_peak),
                shingle_palette,
                shingle_w=shingle_w,
                course_step=course_step,
            )
            self.add_shingle_slope(
                (ex1, ry0, z_eave),
                (ex1, ry1, z_eave),
                (xm, ry0, z_peak),
                (xm, ry1, z_peak),
                shingle_palette,
                shingle_w=shingle_w,
                course_step=course_step,
            )

            # Proud gable bargeboards on -Y and +Y ends
            for gy in (ry0 + 0.045, ry1 - 0.045):
                self.add_beam_between(
                    (ex0 - 0.03, gy, z_eave - 0.03),
                    (xm, gy, z_peak + 0.05),
                    width=0.09,
                    depth=0.12,
                    mat_name="Mat_Arch_Timber",
                    hex_color=bargeboard_hex,
                )
                self.add_beam_between(
                    (ex1 + 0.03, gy, z_eave - 0.03),
                    (xm, gy, z_peak + 0.05),
                    width=0.09,
                    depth=0.12,
                    mat_name="Mat_Arch_Timber",
                    hex_color=bargeboard_hex,
                )

            # Segmented ridge cap tiles along Y
            span = ry1 - ry0
            n_caps = max(4, round(span / 0.28))
            cw = span / n_caps
            for i in range(n_caps):
                cy = ry0 + (i + 0.5) * cw
                self.add_box(
                    center=(xm, cy, z_peak + 0.045),
                    size=(0.15, cw - 0.012, 0.085),
                    mat_name="Mat_Arch_Roof",
                    hex_color=ridge_hex,
                    bevel=0.014,
                    jitter=0.012,
                )

    def add_recessed_window(
        self,
        emissive: EmissiveBuilder,
        sockets: dict[str, tuple[float, float, float]] | Sequence[float],
        socket_name: str | float,
        center: Sequence[float] | float,
        width: float | str = 0.44,
        height: float = 0.48,
        facing: str = "-Y",
        frame_hex: str = "#7C4E2E",
        sill_hex: str = "#C4CCD1",
        shutters: bool = False,
        shutter_hex: str = "#3D7E96",
        flowerbox: bool = False,
        mullions: bool = True,
    ) -> None:
        """
        Recessed slate glass pane (`Emissive_Window`), proud warm-oak outer frame, muntin
        crossbars, sill, optional open shutters & blooming flowerbox!
        Supports both `(em, sockets, socket_name, center, w, h, facing, ...)` and
        shorthand `(em, center, w, h, facing=..., frame_hex=..., mullions=...)`.
        """
        _ = mullions
        real_sockets: dict[str, tuple[float, float, float]] | None
        real_sock_name: str | None
        if not isinstance(sockets, dict):
            # Shorthand: add_recessed_window(em, center, width, height, facing=..., frame_hex=...)
            if isinstance(width, str):
                facing = width
            height = float(center)  # type: ignore[arg-type]
            width = float(socket_name)
            center = sockets  # type: ignore[assignment]
            real_sockets = None
            real_sock_name = None
        else:
            real_sockets = sockets
            real_sock_name = str(socket_name)
            width = float(width)
        cx, cy, cz = center  # type: ignore[misc]
        facing_map = {
            "-Y": (Vector((0.0, -1.0, 0.0)), Vector((1.0, 0.0, 0.0)), 0.0),
            "+Y": (Vector((0.0, 1.0, 0.0)), Vector((-1.0, 0.0, 0.0)), 180.0),
            "+X": (Vector((1.0, 0.0, 0.0)), Vector((0.0, 1.0, 0.0)), 90.0),
            "-X": (Vector((-1.0, 0.0, 0.0)), Vector((0.0, -1.0, 0.0)), -90.0),
        }
        n_dir, u_dir, yaw_deg = facing_map[facing]
        up = Vector((0.0, 0.0, 1.0))
        base = Vector((cx, cy, cz))

        def place_local(
            lx: float, ly_out: float, lz: float, sx: float, sy_depth: float, sz: float, mat: str, col: str, bev: float = 0.008
        ) -> None:
            p = base + u_dir * lx + n_dir * ly_out + up * lz
            self.add_box(p, (sx, sy_depth, sz), mat, col, rot_deg=(0.0, 0.0, yaw_deg), bevel=bev, jitter=0.008)

        # Emissive glass pane cleanly proud of wall/clapboards (+0.024u center, +0.042u outer face)
        # while recessed inside the +0.072u proud outer dark-oak jambs!
        ft = 0.058
        hw = width * 0.5
        hh = height * 0.5

        glass_p = base + n_dir * 0.024
        emissive.add_box(
            glass_p,
            (width - ft * 0.65, 0.036, height - ft * 0.65),
            "Emissive_Window",
            rot_deg=(0.0, 0.0, yaw_deg),
        )

        # Proud outer dark-oak jambs, head, sill, and single crisp vertical center mullion
        place_local(-hw, 0.034, 0.0, ft, 0.082, height + ft, "Mat_Arch_Timber", frame_hex)
        place_local(hw, 0.034, 0.0, ft, 0.082, height + ft, "Mat_Arch_Timber", frame_hex)
        place_local(0.0, 0.034, hh, width + ft, 0.088, ft, "Mat_Arch_Timber", frame_hex)
        place_local(0.0, 0.042, -hh - 0.015, width + ft * 1.9, 0.118, ft * 1.05, "Mat_Arch_Plinth", sill_hex, bev=0.012)

        # Single vertical mullion (+0.048u) leaves two generous glowing casement panes!
        place_local(0.0, 0.046, 0.0, 0.024, 0.022, height - ft, "Mat_Arch_Timber", frame_hex, bev=0.0)

        if shutters:
            sw = max(0.15, width * 0.42)
            place_local(-hw - sw * 0.5 - 0.035, 0.036, 0.0, sw, 0.035, height, "Mat_Arch_Timber", shutter_hex)
            place_local(hw + sw * 0.5 + 0.035, 0.036, 0.0, sw, 0.035, height, "Mat_Arch_Timber", shutter_hex)

        if flowerbox:
            bw = width + 0.14
            place_local(0.0, 0.105, -hh - 0.105, bw, 0.16, 0.13, "Mat_Arch_Timber", "#7E5338", bev=0.010)
            place_local(0.0, 0.105, -hh - 0.052, bw - 0.04, 0.12, 0.04, "Mat_Arch_Timber", "#49362A", bev=0.0)
            # Lush green foliage pads + coral & buttercup blooms nestled along the sill
            flower_cols = ("#D98B6C", "#E2BE6B", "#D98B6C", "#7A72A6", "#E2BE6B")
            n_tufts = 5
            for i in range(n_tufts):
                tx = -bw * 0.36 + (bw * 0.72 * i) / max(1, n_tufts - 1)
                place_local(tx, 0.11 + (i % 2) * 0.02, -hh - 0.010, 0.12, 0.12, 0.09, "Mat_Foliage_Flowerbox", "#516539", bev=0.018)
                place_local(
                    tx + self.rng.uniform(-0.02, 0.02),
                    0.125,
                    -hh + 0.038,
                    0.068,
                    0.068,
                    0.058,
                    "Mat_Prop_Blossom",
                    flower_cols[i % len(flower_cols)],
                    bev=0.012,
                )

        # Empty light socket just outside the window pane
        sock_pos = base + n_dir * 0.18
        if real_sockets is not None and real_sock_name is not None:
            real_sockets[real_sock_name] = (round(sock_pos.x, 4), round(sock_pos.y, 4), round(sock_pos.z, 4))

    def add_lantern(
        self,
        emissive: EmissiveBuilder,
        sockets: dict[str, tuple[float, float, float]] | Sequence[float],
        socket_name: str | None = None,
        cage_center: Sequence[float] | None = None,
        bracket_from: Sequence[float] | None = None,
        iron_hex: str = "#3B4652",
        scale: float = 1.0,
    ) -> tuple[float, float, float]:
        """
        Wrought-iron lantern with glowing `Emissive_Lantern` cage, pyramid hood cap,
        and `light_lantern_*` socket! Supports both `(em, sockets, name, cage_center, ...)`
        and shorthand `(em, cage_center, scale=...)` returning `cage_center`.
        """
        real_sockets: dict[str, tuple[float, float, float]] | None
        if not isinstance(sockets, dict):
            cage_center = sockets
            real_sockets = None
            socket_name = None
        else:
            real_sockets = sockets
        assert cage_center is not None
        cx, cy, cz = cage_center
        s = scale
        if bracket_from is not None:
            bx, by, bz = bracket_from
            self.add_beam_between(
                (bx, by, bz),
                (cx, cy, cz + 0.17 * s),
                width=0.042 * s,
                depth=0.042 * s,
                mat_name="Mat_Prop_Iron",
                hex_color=iron_hex,
                bevel=0.005,
            )
            # Decorative diagonal brace
            self.add_beam_between(
                (bx, by, bz - 0.14 * s),
                (0.5 * (bx + cx), 0.5 * (by + cy), cz + 0.15 * s),
                width=0.030 * s,
                depth=0.030 * s,
                mat_name="Mat_Prop_Iron",
                hex_color=iron_hex,
                bevel=0.004,
            )

        # Glowing glass lantern core (chunky ~3x4 texel warm beacon at 352p!)
        emissive.add_tapered_prism(
            (cx, cy, cz),
            r_bottom=0.118 * s,
            r_top=0.152 * s,
            height=0.26 * s,
            sides=4,
            mat_name="Emissive_Lantern",
        )
        # Iron hood cap & bottom dish + finial
        self.add_frustum(
            (cx, cy, cz + 0.165 * s),
            r_bottom=0.20 * s,
            r_top=0.035 * s,
            height=0.10 * s,
            sides=4,
            mat_name="Mat_Prop_Iron",
            hex_color=iron_hex,
            phase_rad=math.pi / 4.0,
        )
        self.add_frustum(
            (cx, cy, cz - 0.145 * s),
            r_bottom=0.042 * s,
            r_top=0.125 * s,
            height=0.065 * s,
            sides=4,
            mat_name="Mat_Prop_Iron",
            hex_color=iron_hex,
            phase_rad=math.pi / 4.0,
        )
        # Hanging ring at top
        self.add_box(
            (cx, cy, cz + 0.225 * s),
            (0.042 * s, 0.042 * s, 0.045 * s),
            "Mat_Prop_Iron",
            iron_hex,
        )
        pos_out = (round(cx, 4), round(cy, 4), round(cz, 4))
        if real_sockets is not None and socket_name is not None:
            real_sockets[socket_name] = pos_out
        return pos_out

    def add_leaf_shingle_wedge(
        self,
        pos: Sequence[float],
        outward_dir: Sequence[float],
        width: float,
        length: float,
        thickness: float,
        droop_deg: float,
        mat_name: str,
        hex_color: str,
        roll_deg: float = 0.0,
    ) -> None:
        """
        Sculpted 10-vertex beveled leaf-shingle bough pad (`~0.35-0.70u` wide, `~0.18-0.28u` thick):
        cushioned inner shoulder, ridged sunlit upper face, and crisp outward-tilted foliage tip
        matching Quack's layered Ghibli foliage clusters (`crop_jpg_trees_rock_fountain.png`).
        """
        out_v = Vector(outward_dir)
        if out_v.length < 1e-5:
            out_v = Vector((0.0, -1.0, 0.3))
        horiz = Vector((out_v.x, out_v.y, 0.0))
        if horiz.length < 1e-4:
            horiz = Vector((0.0, -1.0, 0.0))
        horiz.normalize()

        # Forward axis tilts outward and slightly downward by `droop_deg`
        right = horiz.cross(Vector((0.0, 0.0, 1.0))).normalized()
        tilt_rad = math.radians(-droop_deg)
        fwd = (Matrix.Rotation(tilt_rad, 3, right) @ horiz).normalized()
        up = right.cross(fwd).normalized()
        if roll_deg != 0.0:
            rm = Matrix.Rotation(math.radians(roll_deg), 3, fwd)
            right = (rm @ right).normalized()
            up = (rm @ up).normalized()

        rot_m = Matrix((right, fwd, up)).transposed().to_4x4()
        xform = Matrix.Translation(Vector(pos)) @ rot_m

        hw = width * 0.5
        hl = length * 0.5
        ht = thickness * 0.5

        # 10-vertex faceted cushioned foliage shingle pad (legacy compatibility)
        verts = [
            (-hw * 0.72, -hl * 0.78, -ht * 0.65),
            (hw * 0.72, -hl * 0.78, -ht * 0.65),
            (hw * 0.88, hl * 0.25, -ht * 0.72),
            (-hw * 0.88, hl * 0.25, -ht * 0.72),
            (-hw * 0.78, -hl * 0.70, ht * 0.52),
            (hw * 0.78, -hl * 0.70, ht * 0.52),
            (hw * 0.96, hl * 0.22, ht * 0.42),
            (-hw * 0.96, hl * 0.22, ht * 0.42),
            (0.0, -hl * 0.08, ht * 1.05),
            (0.0, hl * 1.02, -ht * 0.12),
        ]
        faces = [
            (0, 3, 2, 1),
            (3, 9, 2),
            (0, 1, 5, 4),
            (1, 2, 6, 5),
            (3, 0, 4, 7),
            (2, 9, 6),
            (9, 3, 7),
            (4, 5, 8),
            (5, 6, 8),
            (7, 4, 8),
            (6, 9, 8),
            (8, 9, 7),
        ]
        self.add_solid(verts, faces, mat_name, hex_color, xform=xform, jitter=0.015)

    def add_smooth_ellipsoid(
        self,
        center: Sequence[float],
        radii: Sequence[float],
        mat_name: str,
        hex_color: str,
        u_segs: int = 8,
        v_segs: int = 5,
        rot_deg: Sequence[float] = (0.0, 0.0, 0.0),
        wobble: float = 0.06,
        flatten_bottom: float = 0.0,
        jitter: float = 0.012,
    ) -> list[bmesh.types.BMFace]:
        """
        Smooth subdivided organic ellipsoid/pillow (ideal for soft painterly bough billows,
        rounded riverstones, moss cushions, sacks, and smooth organic foliage clouds).
        """
        rx, ry, rz = radii
        verts: list[tuple[float, float, float]] = []
        # Bottom pole (0)
        bot_z = -rz * (1.0 - flatten_bottom * 0.55)
        verts.append((0.0, 0.0, bot_z))
        # Intermediate latitude rings (1 .. v_segs - 1)
        phase_a = self.rng.uniform(0.0, math.pi * 2.0)
        phase_b = self.rng.uniform(0.0, math.pi * 2.0)
        for iv in range(1, v_segs):
            phi = -0.5 * math.pi + (math.pi * iv) / v_segs
            cp = math.cos(phi)
            sp = math.sin(phi)
            z_mod = sp * rz
            if sp < 0.0 and flatten_bottom > 0.0:
                z_mod *= 1.0 - flatten_bottom * 0.55
            for iu in range(u_segs):
                th = (2.0 * math.pi * iu) / u_segs
                w = 1.0 + wobble * (
                    0.65 * math.sin(3.0 * th + phase_a + phi * 1.6)
                    + 0.35 * math.cos(5.0 * th + phase_b - phi * 2.1)
                )
                verts.append((math.cos(th) * cp * rx * w, math.sin(th) * cp * ry * w, z_mod * (1.0 + wobble * 0.35 * math.sin(2.0 * th + phase_a))))
        # Top pole (last)
        top_idx = len(verts)
        verts.append((0.0, 0.0, rz))

        faces: list[tuple[int, ...]] = []
        # Bottom fan
        for iu in range(u_segs):
            nu = (iu + 1) % u_segs
            faces.append((0, 1 + nu, 1 + iu))
        # Quad bands
        for iv in range(v_segs - 2):
            r0 = 1 + iv * u_segs
            r1 = 1 + (iv + 1) * u_segs
            for iu in range(u_segs):
                nu = (iu + 1) % u_segs
                faces.append((r0 + iu, r0 + nu, r1 + nu, r1 + iu))
        # Top fan
        last_ring = 1 + (v_segs - 2) * u_segs
        for iu in range(u_segs):
            nu = (iu + 1) % u_segs
            faces.append((last_ring + iu, last_ring + nu, top_idx))

        return self.add_solid(
            verts,
            faces,
            mat_name,
            hex_color,
            xform=make_transform(center, rot_deg),
            jitter=jitter,
        )

    def add_sweeping_bough_cluster(
        self,
        origin: Sequence[float],
        outward_dir: Sequence[float],
        length: float,
        width: float,
        thickness: float,
        arch_up: float,
        tip_droop: float,
        mat_name: str,
        hex_color: str,
        roll_deg: float = 0.0,
        u_segs: int = 7,
        ring_sides: int = 8,
    ) -> list[bmesh.types.BMFace]:
        """
        Flowy, curved painterly leaf-bough plume sweeping gracefully outward from `origin`
        with soft undulating scalloped contour (ZERO flat diamonds or spiky icospheres!).
        """
        out_v = Vector(outward_dir)
        horiz = Vector((out_v.x, out_v.y, 0.0))
        if horiz.length < 1e-4:
            horiz = Vector((0.0, -1.0, 0.0))
        horiz.normalize()
        up_w = Vector((0.0, 0.0, 1.0))
        right = horiz.cross(up_w).normalized()
        if roll_deg != 0.0:
            rm = Matrix.Rotation(math.radians(roll_deg), 3, horiz)
            right = (rm @ right).normalized()
            up_w = (rm @ up_w).normalized()

        rot_m = Matrix((right, horiz, up_w)).transposed().to_4x4()
        xform = Matrix.Translation(Vector(origin)) @ rot_m

        verts: list[tuple[float, float, float]] = []
        # Base tip (0)
        verts.append((0.0, -length * 0.14, 0.0))
        phase = self.rng.uniform(0.0, math.pi * 2.0)

        for i in range(1, u_segs):
            t = i / u_segs  # 0..1 along bough length
            # Full plump teardrop/leaf-fan profile peaking around t=0.45 and tapering smoothly to tip
            profile = math.sin(t * math.pi) ** 0.72
            scallop = 1.0 + 0.12 * math.sin(t * math.pi * 3.0 + phase)
            y_pos = -length * 0.14 + t * length * 1.14
            # Graceful arch up then soft organic droop toward outer bough tip
            z_center = math.sin(t * math.pi * 0.85) * arch_up - (t * t) * tip_droop
            rw = max(0.015, width * 0.5 * profile * scallop)
            rt = max(0.012, thickness * 0.5 * (math.sin(t * math.pi) ** 0.82))

            for s in range(ring_sides):
                ang = (2.0 * math.pi * s) / ring_sides
                ca = math.cos(ang)
                sa = math.sin(ang)
                # Slightly flattened underside, softly domed sunlit top
                zt = rt * (1.12 if sa > 0.0 else 0.62)
                verts.append((ca * rw, y_pos, z_center + sa * zt))

        tip_idx = len(verts)
        verts.append((0.0, length, arch_up * 0.18 - tip_droop))

        faces: list[tuple[int, ...]] = []
        for s in range(ring_sides):
            ns = (s + 1) % ring_sides
            faces.append((0, 1 + ns, 1 + s))
        for i in range(u_segs - 2):
            r0 = 1 + i * ring_sides
            r1 = 1 + (i + 1) * ring_sides
            for s in range(ring_sides):
                ns = (s + 1) % ring_sides
                faces.append((r0 + s, r0 + ns, r1 + ns, r1 + s))
        last_r = 1 + (u_segs - 2) * ring_sides
        for s in range(ring_sides):
            ns = (s + 1) % ring_sides
            faces.append((last_r + s, last_r + ns, tip_idx))

        return self.add_solid(verts, faces, mat_name, hex_color, xform=xform, jitter=0.012)

    def add_round_log(
        self,
        p0: Sequence[float],
        p1: Sequence[float],
        radius: float,
        mat_name: str = "Mat_Arch_Timber",
        bark_hex: str = "#5A4636",
        end_hex: str = "#B29166",
        sides: int = 8,
        taper: float = 0.94,
    ) -> None:
        """Rough unpeeled frontier round log with bark body & sawn pale wood end-caps."""
        v0 = Vector(p0)
        v1 = Vector(p1)
        delta = v1 - v0
        length = delta.length
        if length < 1e-4:
            return
        mid = (v0 + v1) * 0.5
        z_axis = delta.normalized()
        ref = Vector((0.0, 1.0, 0.0)) if abs(z_axis.y) < 0.9 else Vector((1.0, 0.0, 0.0))
        x_axis = ref.cross(z_axis).normalized()
        y_axis = z_axis.cross(x_axis).normalized()
        rot_m = Matrix((x_axis, y_axis, z_axis)).transposed().to_4x4()
        xform = Matrix.Translation(mid) @ rot_m

        hz = length * 0.5
        verts = []
        for rz, rad in ((-hz, radius), (hz, radius * taper)):
            for i in range(sides):
                ang = (2.0 * math.pi * i) / sides
                w = 1.0 + self.rng.uniform(-0.05, 0.05)
                verts.append((math.cos(ang) * rad * w, math.sin(ang) * rad * w, rz))
        side_faces = [(i, (i + 1) % sides, sides + ((i + 1) % sides), sides + i) for i in range(sides)]
        self.add_solid(verts, side_faces, mat_name, bark_hex, xform=xform, jitter=0.014)
        # Cut timber end-caps
        cap_r = radius * 0.88
        for end_z, cap_s in ((-hz - 0.004, 1.0), (hz + 0.004, taper)):
            self.add_frustum(
                center=xform @ Vector((0.0, 0.0, end_z)),
                r_bottom=cap_r * cap_s,
                r_top=cap_r * cap_s,
                height=0.016,
                sides=sides,
                mat_name=mat_name,
                hex_color=end_hex,
                rot_deg=tuple(math.degrees(a) for a in rot_m.to_euler("XYZ")),
            )

    def add_canvas_tarp(
        self,
        corners_xy_z: Sequence[tuple[float, float, float]],
        mat_name: str = "Mat_Prop_Canvas",
        hex_color: str = "#B8AA90",
        sag: float = 0.14,
        thick: float = 0.045,
        grid_n: int = 5,
    ) -> None:
        """
        Smoothly sagging cloth/canvas tarp stretched between 4 corners
        `[p00, p10, p11, p01]` with realistic catenary droop & folded perimeter hem.
        """
        p00, p10, p11, p01 = [Vector(c) for c in corners_xy_z]
        verts_top: list[tuple[float, float, float]] = []
        verts_bot: list[tuple[float, float, float]] = []
        n1 = grid_n + 1
        for iy in range(n1):
            v = iy / grid_n
            for ix in range(n1):
                u = ix / grid_n
                p = (
                    p00 * ((1 - u) * (1 - v))
                    + p10 * (u * (1 - v))
                    + p11 * (u * v)
                    + p01 * ((1 - u) * v)
                )
                # Natural catenary droop strongest at center, gently scalloped along edges
                center_droop = math.sin(u * math.pi) * math.sin(v * math.pi) * sag
                edge_droop = (math.sin(u * math.pi) + math.sin(v * math.pi)) * sag * 0.22
                crease = math.sin((u * 3.0 + v * 2.0) * math.pi) * 0.012
                p.z -= center_droop + edge_droop - crease
                verts_top.append((p.x, p.y, p.z))
                verts_bot.append((p.x, p.y, p.z - thick))

        all_verts = verts_top + verts_bot
        off = n1 * n1
        faces: list[tuple[int, ...]] = []
        for iy in range(grid_n):
            for ix in range(grid_n):
                a = iy * n1 + ix
                b = a + 1
                c = a + n1 + 1
                d = a + n1
                faces.append((a, b, c, d))
                faces.append((off + a, off + d, off + c, off + b))
        # Stitch edges
        for ix in range(grid_n):
            a, b = ix, ix + 1
            faces.append((a, off + a, off + b, b))
            c, d = grid_n * n1 + ix, grid_n * n1 + ix + 1
            faces.append((c, d, off + d, off + c))
        for iy in range(grid_n):
            a, b = iy * n1, (iy + 1) * n1
            faces.append((a, b, off + b, off + a))
            c, d = iy * n1 + grid_n, (iy + 1) * n1 + grid_n
            faces.append((c, off + c, off + d, d))
        self.add_solid(all_verts, faces, mat_name, hex_color, jitter=0.014, recalc_manifold=True)

    def add_cobble_foundation(
        self,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z1: float = 0.34,
        stone_palette: Sequence[str] = ("#5C6462", "#4E5755", "#6B726E", "#525D52"),
        moss_hex: str = "#5D7242",
    ) -> None:
        """Organic dry-stacked riverstone cobble footing resting directly on z=0 (no boxy plinth!)."""
        inset = 0.06
        self.add_box(
            ((x0 + x1) * 0.5, (y0 + y1) * 0.5, z1 * 0.48),
            (max(0.2, x1 - x0 - inset * 2), max(0.2, y1 - y0 - inset * 2), z1 * 0.96),
            "Mat_Arch_Plinth",
            "#3B423F",
        )
        step = 0.34
        # Perimeter cobble boulders along all 4 sides
        perimeter_pts: list[tuple[float, float]] = []
        for side_y in (y0, y1):
            nx = max(2, round((x1 - x0) / step))
            for i in range(nx + 1):
                perimeter_pts.append((x0 + (x1 - x0) * (i / nx), side_y))
        for side_x in (x0, x1):
            ny = max(2, round((y1 - y0) / step))
            for i in range(1, ny):
                perimeter_pts.append((side_x, y0 + (y1 - y0) * (i / ny)))

        for idx, (px, py) in enumerate(perimeter_pts):
            rx = self.rng.uniform(0.15, 0.23)
            ry = self.rng.uniform(0.14, 0.21)
            rz = self.rng.uniform(z1 * 0.48, z1 * 0.64)
            col = stone_palette[idx % len(stone_palette)]
            self.add_smooth_ellipsoid(
                (px + self.rng.uniform(-0.03, 0.03), py + self.rng.uniform(-0.03, 0.03), rz * 0.72),
                (rx, ry, rz),
                "Mat_Arch_Plinth",
                col,
                u_segs=8,
                v_segs=5,
                rot_deg=(0.0, 0.0, self.rng.uniform(0, 180)),
                wobble=0.09,
                flatten_bottom=0.55,
            )
            if idx % 5 == 0:
                self.add_smooth_ellipsoid(
                    (px, py, z1 * 0.92),
                    (rx * 0.68, ry * 0.62, 0.06),
                    "Mat_Rock_Moss",
                    moss_hex,
                    u_segs=7,
                    v_segs=4,
                    wobble=0.10,
                    flatten_bottom=0.4,
                )

    def add_thatch_gable_roof(
        self,
        ridge_axis: str,
        x0: float,
        x1: float,
        y0: float,
        y1: float,
        z_eave: float,
        z_peak: float,
        thatch_palette: Sequence[str] = ("#E6BE5C", "#D6A946", "#F0CC70", "#C8983B"),
        pole_hex: str = "#855635",
        moss_hex: str | None = None,
        overhang: float = 0.22,
    ) -> None:
        """
        Plump, sunny storybook golden-straw thatch gable roof with layered straw tiers
        and warm honey-oak ridge finials (zero green/olive mold patches!).
        """
        _ = moss_hex  # Explicitly ignored: zero green/moldy roof blobs allowed!
        is_x = ridge_axis.upper() == "X"
        rx0 = x0 - overhang
        rx1 = x1 + overhang
        ry0 = y0 - overhang
        ry1 = y1 + overhang
        xm = 0.5 * (x0 + x1)
        ym = 0.5 * (y0 + y1)

        def build_thatch_slope(p_e0: Vector, p_e1: Vector, p_r0: Vector, p_r1: Vector) -> None:
            u_dir = (p_e1 - p_e0).normalized()
            v_dir = (p_r0 - p_e0).normalized()
            n_dir = u_dir.cross(v_dir).normalized()
            if n_dir.z < 0.0:
                n_dir = -n_dir
            # Dark timber sub-deck beneath thatch so zero light leaks
            deck_v = [
                tuple(p_e0 - n_dir * 0.05),
                tuple(p_e1 - n_dir * 0.05),
                tuple(p_r1 - n_dir * 0.05),
                tuple(p_r0 - n_dir * 0.05),
                tuple(p_e0 + n_dir * 0.03),
                tuple(p_e1 + n_dir * 0.03),
                tuple(p_r1 + n_dir * 0.03),
                tuple(p_r0 + n_dir * 0.03),
            ]
            deck_f = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            self.add_solid(deck_v, deck_f, "Mat_Arch_Timber", pole_hex)

            # 4 overlapping thick layered golden-straw thatch courses stepping from eave to ridge!
            n_tiers = 4
            span = (p_e1 - p_e0).length
            n_bun = max(6, round(span / 0.24))
            for ti in range(n_tiers):
                t0 = ti / n_tiers
                t1 = min(1.0, (ti + 1.22) / n_tiers)
                tier_lift = 0.045 + ti * 0.024
                tier_col = thatch_palette[ti % len(thatch_palette)]

                # Continuous plump undulating golden-straw blanket with soft fluted reed ridges
                nu = n_bun * 2
                nv = 3
                top_v: list[tuple[float, float, float]] = []
                bot_v: list[tuple[float, float, float]] = []
                for iv in range(nv + 1):
                    v_frac = iv / nv
                    tv = t0 + (t1 - t0) * v_frac
                    # Plump rounded overhang drip lip tapering cleanly under upper tier
                    thick = 0.165 * (1.0 - 0.56 * v_frac)
                    for iu in range(nu + 1):
                        tu = iu / nu
                        bp = p_e0.lerp(p_e1, tu).lerp(p_r0.lerp(p_r1, tu), tv)
                        straw_ridge = math.sin(tu * math.pi * (n_bun * 2.0) + ti * 1.4) * 0.020 * (1.0 - 0.35 * v_frac)
                        eave_wave = (math.sin(tu * math.pi * n_bun + ti * 0.9) * 0.042 + self.rng.uniform(-0.008, 0.008)) * (1.0 - v_frac)
                        pt = bp + n_dir * (tier_lift + thick + straw_ridge) - v_dir * eave_wave
                        pb_p = bp + n_dir * (tier_lift - 0.02)
                        top_v.append(tuple(pt))
                        bot_v.append(tuple(pb_p))

                n_pts = (nu + 1) * (nv + 1)
                all_v = top_v + bot_v
                faces: list[tuple[int, ...]] = []
                for iv in range(nv):
                    for iu in range(nu):
                        a = iv * (nu + 1) + iu
                        b = a + 1
                        c = a + (nu + 1) + 1
                        d = a + (nu + 1)
                        faces.append((a, b, c, d))
                        faces.append((n_pts + a, n_pts + d, n_pts + c, n_pts + b))
                for iu in range(nu):
                    a, b = iu, iu + 1
                    faces.append((a, n_pts + a, n_pts + b, b))
                    c, d = nv * (nu + 1) + iu, nv * (nu + 1) + iu + 1
                    faces.append((c, d, n_pts + d, n_pts + c))
                for iv in range(nv):
                    a, b = iv * (nu + 1), (iv + 1) * (nu + 1)
                    faces.append((a, b, n_pts + b, n_pts + a))
                    c, d = iv * (nu + 1) + nu, (iv + 1) * (nu + 1) + nu
                    faces.append((c, n_pts + c, n_pts + d, d))
                self.add_solid(all_v, faces, "Mat_Arch_Roof", tier_col, jitter=0.014, recalc_manifold=True)

        if is_x:
            build_thatch_slope(Vector((rx0, ry0, z_eave)), Vector((rx1, ry0, z_eave)), Vector((rx0, ym, z_peak)), Vector((rx1, ym, z_peak)))
            build_thatch_slope(Vector((rx1, ry1, z_eave)), Vector((rx0, ry1, z_eave)), Vector((rx1, ym, z_peak)), Vector((rx0, ym, z_peak)))
            # Clean warm oak ridge beam & crossed gable finials
            self.add_round_log((rx0 - 0.05, ym, z_peak + 0.12), (rx1 + 0.05, ym, z_peak + 0.12), 0.075, "Mat_Arch_Timber", pole_hex)
            for px in (rx0 + 0.14, rx1 - 0.14):
                self.add_round_log((px, ym - 0.38, z_peak - 0.16), (px, ym + 0.12, z_peak + 0.28), 0.044, "Mat_Arch_Timber", pole_hex)
                self.add_round_log((px, ym + 0.38, z_peak - 0.16), (px, ym - 0.12, z_peak + 0.28), 0.044, "Mat_Arch_Timber", pole_hex)
        else:
            build_thatch_slope(Vector((rx0, ry1, z_eave)), Vector((rx0, ry0, z_eave)), Vector((xm, ry1, z_peak)), Vector((xm, ry0, z_peak)))
            build_thatch_slope(Vector((rx1, ry0, z_eave)), Vector((rx1, ry1, z_eave)), Vector((xm, ry0, z_peak)), Vector((xm, ry1, z_peak)))
            self.add_round_log((xm, ry0 - 0.05, z_peak + 0.12), (xm, ry1 + 0.05, z_peak + 0.12), 0.075, "Mat_Arch_Timber", pole_hex)
            for py in (ry0 + 0.14, ry1 - 0.14):
                self.add_round_log((xm - 0.38, py, z_peak - 0.16), (xm + 0.12, py, z_peak + 0.28), 0.044, "Mat_Arch_Timber", pole_hex)
                self.add_round_log((xm + 0.38, py, z_peak - 0.16), (xm - 0.12, py, z_peak + 0.28), 0.044, "Mat_Arch_Timber", pole_hex)

    def add_leafy_cloud_cluster(
        self,
        center: Sequence[float],
        radius: float,
        mat_name: str,
        palette: Sequence[str],
        lobes: int = 4,
        flatten: float = 0.80,
        spread: float = 0.46,
        core_segs: tuple[int, int] = (7, 4),
        lobe_segs: tuple[int, int] = (6, 4),
    ) -> None:
        """
        Airy, multi-lobed overlapping cluster of soft rounded painterly leaf puffs.
        Creates lively leafy silhouettes with zero vertical jellyfish ribs or rigid spheres!
        """
        cx, cy, cz = center
        rng = self.rng
        # Core central puff (mobile-optimized smooth normals — silky & fast at 60fps!)
        self.add_smooth_ellipsoid(
            (cx, cy, cz + radius * 0.06),
            (radius * 0.88, radius * 0.86, radius * flatten * 0.86),
            mat_name,
            palette[min(len(palette) - 1, 1)],
            u_segs=core_segs[0],
            v_segs=core_segs[1],
            rot_deg=(rng.uniform(-8, 8), rng.uniform(-8, 8), rng.uniform(0, 360)),
            wobble=0.045,
            flatten_bottom=0.22,
        )
        # Surrounding overlapping organic leaf puffs
        base_ang = rng.uniform(0.0, math.pi * 2.0)
        eff_lobes = max(1, min(lobes, 3))
        for i in range(eff_lobes):
            ang = base_ang + (2.0 * math.pi * i) / eff_lobes + rng.uniform(-0.32, 0.32)
            dist = radius * spread * rng.uniform(0.76, 1.10)
            lobe_r = radius * rng.uniform(0.56, 0.74)
            lz = cz + rng.uniform(-0.16, 0.22) * radius
            col = palette[(i + rng.randint(0, 1)) % len(palette)]
            self.add_smooth_ellipsoid(
                (cx + math.cos(ang) * dist, cy + math.sin(ang) * dist, lz),
                (lobe_r, lobe_r * rng.uniform(0.88, 1.08), lobe_r * flatten * rng.uniform(0.84, 1.04)),
                mat_name,
                col,
                u_segs=lobe_segs[0],
                v_segs=lobe_segs[1],
                rot_deg=(rng.uniform(-12, 12), rng.uniform(-12, 12), rng.uniform(0, 360)),
                wobble=0.055,
                flatten_bottom=0.20,
            )

    def add_striped_awning(
        self,
        center_xy: Sequence[float],
        width: float,
        depth: float,
        z_top: float,
        drop: float,
        facing: str = "-Y",
        stripe_a: str = "#C94338",
        stripe_b: str = "#F2E9D5",
        timber_hex: str = "#7A4F30",
        stripes: int = 7,
    ) -> None:
        """Crisp striped storybook shop/bakery/dock awning with scalloped valance & oak brackets."""
        cx, cy = center_xy
        # Direction pointing outward from wall
        if facing == "-Y":
            out = Vector((0.0, -1.0, 0.0))
            tan = Vector((1.0, 0.0, 0.0))
        elif facing == "+Y":
            out = Vector((0.0, 1.0, 0.0))
            tan = Vector((-1.0, 0.0, 0.0))
        elif facing == "-X":
            out = Vector((-1.0, 0.0, 0.0))
            tan = Vector((0.0, -1.0, 0.0))
        else:
            out = Vector((1.0, 0.0, 0.0))
            tan = Vector((0.0, 1.0, 0.0))

        base = Vector((cx, cy, z_top))
        strip_w = width / max(1, stripes)
        thick = 0.045
        for i in range(stripes):
            u0 = -width * 0.5 + i * strip_w
            u1 = u0 + strip_w
            col = stripe_a if i % 2 == 0 else stripe_b

            p00 = base + tan * u0
            p10 = base + tan * u1
            p01 = base + tan * u0 + out * depth - Vector((0.0, 0.0, drop))
            p11 = base + tan * u1 + out * depth - Vector((0.0, 0.0, drop))
            up = Vector((0.0, 0.0, thick))
            verts = [
                tuple(p00), tuple(p10), tuple(p11), tuple(p01),
                tuple(p00 + up), tuple(p10 + up), tuple(p11 + up), tuple(p01 + up),
            ]
            faces = [(0, 3, 2, 1), (4, 5, 6, 7), (0, 1, 5, 4), (1, 2, 6, 5), (2, 3, 7, 6), (3, 0, 4, 7)]
            self.add_solid(verts, faces, "Mat_Arch_Awning", col)

            # Front hanging valance tab
            v00 = p01 + up * 0.6
            v10 = p11 + up * 0.6
            v01 = p01 - Vector((0.0, 0.0, 0.14))
            v11 = p11 - Vector((0.0, 0.0, 0.14))
            vt = out * 0.03
            v_verts = [
                tuple(v00), tuple(v10), tuple(v11), tuple(v01),
                tuple(v00 + vt), tuple(v10 + vt), tuple(v11 + vt), tuple(v01 + vt),
            ]
            self.add_solid(v_verts, faces, "Mat_Arch_Awning", col)

        # Warm oak support brackets on left & right
        for side in (-width * 0.44, width * 0.44):
            wall_bot = base + tan * side - Vector((0.0, 0.0, drop + 0.18))
            tip = base + tan * side + out * (depth * 0.90) - Vector((0.0, 0.0, drop + 0.01))
            self.add_beam_between(wall_bot, tip, 0.055, "Mat_Arch_Timber", timber_hex)

    def add_shuttered_window(
        self,
        em: EmissiveBuilder,
        center: Sequence[float],
        width: float,
        height: float,
        facing: str = "-Y",
        frame_hex: str = "#6B4429",
        shutter_hex: str | None = "#3B778F",
        flower_colors: Sequence[str] | None = ("#E35244", "#F2C849", "#F2EAD8"),
    ) -> None:
        """Recessed glowing Emissive_Window with proud oak frame, painted shutters & optional flower box."""
        self.add_recessed_window(
            em,
            center,
            width,
            height,
            facing=facing,
            frame_hex=frame_hex,
            mullions=True,
        )
        cx, cy, cz = center
        if facing == "-Y":
            out = Vector((0.0, -1.0, 0.0))
            tan = Vector((1.0, 0.0, 0.0))
            rot_z = 0.0
        elif facing == "+Y":
            out = Vector((0.0, 1.0, 0.0))
            tan = Vector((-1.0, 0.0, 0.0))
            rot_z = 180.0
        elif facing == "-X":
            out = Vector((-1.0, 0.0, 0.0))
            tan = Vector((0.0, -1.0, 0.0))
            rot_z = -90.0
        else:
            out = Vector((1.0, 0.0, 0.0))
            tan = Vector((0.0, 1.0, 0.0))
            rot_z = 90.0

        c_vec = Vector((cx, cy, cz))
        if shutter_hex:
            sw = width * 0.40
            for sign in (-1.0, 1.0):
                sp = c_vec + tan * (sign * (width * 0.5 + sw * 0.5 + 0.03)) + out * 0.045
                self.add_box(
                    sp,
                    (sw, 0.042, height + 0.04),
                    "Mat_Arch_Timber",
                    shutter_hex,
                    rot_deg=(0.0, 0.0, rot_z),
                    bevel=0.008,
                )

        if flower_colors:
            box_p = c_vec + out * 0.10 - Vector((0.0, 0.0, height * 0.5 + 0.10))
            self.add_box(
                box_p,
                (width + 0.14, 0.16, 0.13),
                "Mat_Arch_Timber",
                "#8A5937",
                rot_deg=(0.0, 0.0, rot_z),
                bevel=0.010,
            )
            # Lush green planter foliage & bright blooms
            for bi in range(4):
                u = -width * 0.36 + (width * 0.72 * bi) / 3.0
                fp = box_p + tan * u + Vector((0.0, 0.0, 0.085))
                self.add_smooth_ellipsoid(
                    fp,
                    (0.085, 0.075, 0.055),
                    "Mat_Foliage_Box",
                    "#4A9942",
                    u_segs=6,
                    v_segs=4,
                    wobble=0.08,
                )
                bp = fp + Vector((0.0, 0.0, 0.048)) + out * 0.015
                self.add_smooth_ellipsoid(
                    bp,
                    (0.042, 0.042, 0.035),
                    "Mat_Prop_Flower",
                    flower_colors[bi % len(flower_colors)],
                    u_segs=6,
                    v_segs=4,
                    wobble=0.0,
                )

    def add_hanging_signboard(
        self,
        origin: Sequence[float],
        facing: str = "-Y",
        bracket_hex: str = "#38414A",
        board_hex: str = "#9E6A3E",
        accent_hex: str = "#F0C24B",
    ) -> None:
        """Wrought-iron wall bracket with warm painted guild signboard & golden emblem."""
        if facing == "-Y":
            out = Vector((0.0, -1.0, 0.0))
            rot_z = 0.0
        elif facing == "+Y":
            out = Vector((0.0, 1.0, 0.0))
            rot_z = 180.0
        elif facing == "-X":
            out = Vector((-1.0, 0.0, 0.0))
            rot_z = -90.0
        else:
            out = Vector((1.0, 0.0, 0.0))
            rot_z = 90.0

        o = Vector(origin)
        tip = o + out * 0.44
        self.add_beam_between(o, tip, 0.032, "Mat_Prop_Iron", bracket_hex)
        self.add_beam_between(o - Vector((0.0, 0.0, 0.22)), o + out * 0.26, 0.025, "Mat_Prop_Iron", bracket_hex)
        board_c = o + out * 0.28 - Vector((0.0, 0.0, 0.20))
        self.add_box(board_c, (0.045, 0.34, 0.26), "Mat_Arch_Timber", board_hex, rot_deg=(0.0, 0.0, rot_z), bevel=0.008)
        # Golden guild emblem on both faces of the hanging sign
        self.add_smooth_ellipsoid(board_c, (0.038, 0.11, 0.095), "Mat_Prop_Gold", accent_hex, u_segs=8, v_segs=5, wobble=0.0)

    # -----------------------------------------------------------------------
    # 5. Finalize Mesh (`COLOR_0`, Baked AO/Weathering & Smooth Custom Normals)
    # -----------------------------------------------------------------------

    def to_object(
        self,
        name: str,
        collection: bpy.types.Collection | None = None,
        parent: bpy.types.Object | None = None,
        location: Sequence[float] = (0.0, 0.0, 0.0),
        crown_dome_center: Sequence[float] | None = None,
        dome_blend: float = 0.86,
        smooth_all: bool = False,
        smooth_angle_deg: float | None = 36.0,
        bake_ground_ao: bool = True,
        foliage_gradient_colors: tuple[str, str, str] | None = None,
        foliage_z_range: tuple[float, float] | None = None,
    ) -> bpy.types.Object:
        mesh = bpy.data.meshes.new(f"{name}_Mesh" if name != "Wind_Foliage" else "Wind_Foliage")
        # Snapshot face colors and optional per-vertex color/AO overrides before converting BMesh
        self.bm.faces.ensure_lookup_table()
        self.bm.verts.ensure_lookup_table()
        face_cids = [f[self.color_layer] for f in self.bm.faces]
        vert_cids = [v[self.vert_color_layer] for v in self.bm.verts]
        vert_ao_raw = [v[self.vert_ao_layer] for v in self.bm.verts]
        self.bm.to_mesh(mesh)
        self.bm.free()

        for mname in self.mat_names:
            mesh.materials.append(get_vc_material(mname))

        # Apply smooth shading on curved surfaces / organic canopies (zero faceted shortcuts!)
        if smooth_all or crown_dome_center is not None:
            for poly in mesh.polygons:
                poly.use_smooth = True
        elif smooth_angle_deg is not None:
            # Smooth-shade every polygon whose neighbors bend gently (< smooth_angle_deg)
            mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))

        # Compute per-vertex smooth normal for AO & smooth shading
        vert_normals = [Vector((0.0, 0.0, 0.0)) for _ in range(len(mesh.vertices))]
        for poly in mesh.polygons:
            pn = Vector(poly.normal)
            for vi in poly.vertices:
                vert_normals[vi] += pn
        for vi in range(len(vert_normals)):
            if vert_normals[vi].length > 1e-6:
                vert_normals[vi].normalize()
            else:
                vert_normals[vi] = Vector((0.0, 0.0, 1.0))

        # Optional per-vertex painterly canopy color gradient (deep emerald shadow underside -> sunlit crown!)
        grad_lin: tuple[tuple[float, float, float, float], ...] | None = None
        if foliage_gradient_colors is not None:
            grad_lin = tuple(hex_to_linear_rgba(h) for h in foliage_gradient_colors)
        if foliage_z_range is not None:
            z_lo, z_hi = foliage_z_range
        elif len(mesh.vertices) > 0:
            zs = [v.co.z for v in mesh.vertices]
            z_lo, z_hi = min(zs), max(zs)
        else:
            z_lo, z_hi = 0.0, 1.0
        z_span = max(0.05, z_hi - z_lo)

        dome_c_vec = Vector(crown_dome_center) if crown_dome_center is not None else None
        max_rad = 0.2
        if dome_c_vec is not None and len(mesh.vertices) > 0:
            max_rad = max(0.2, max((v.co - dome_c_vec).length for v in mesh.vertices))

        # 1. Compute Custom Split Normals FIRST so raytraced cavity AO uses exact oriented bevel/face normals!
        custom_vert_normals: list[Vector] | None = None
        loop_normals: list[Vector] | None = None
        if crown_dome_center is not None and len(mesh.vertices) > 0:
            center_v = Vector(crown_dome_center)
            custom_vert_normals = []
            local_w = 1.0 - dome_blend
            for vi, v in enumerate(mesh.vertices):
                loc_n = vert_normals[vi]
                dome_v = v.co - center_v
                dome_v.z += 0.22
                if dome_v.length > 1e-6:
                    dome_v.normalize()
                else:
                    dome_v = Vector((0.0, 0.0, 1.0))

                blended = dome_v * dome_blend + loc_n * local_w
                if blended.length > 1e-6:
                    blended.normalize()
                else:
                    blended = dome_v
                custom_vert_normals.append(blended)
        elif not smooth_all and smooth_angle_deg is not None and len(mesh.loops) > 0:
            # Angle-weighted crisp/smooth split normals (Blender 4.3 compatible!)
            cos_thresh = math.cos(math.radians(smooth_angle_deg))
            vert_polys: list[list[bpy.types.MeshPolygon]] = [[] for _ in range(len(mesh.vertices))]
            for poly in mesh.polygons:
                for vi in poly.vertices:
                    vert_polys[vi].append(poly)
            loop_normals = [Vector((0.0, 0.0, 1.0))] * len(mesh.loops)
            for poly in mesh.polygons:
                pn = Vector(poly.normal)
                for li in poly.loop_indices:
                    vi = mesh.loops[li].vertex_index
                    acc = Vector((0.0, 0.0, 0.0))
                    for np in vert_polys[vi]:
                        npn = Vector(np.normal)
                        if pn.dot(npn) >= cos_thresh:
                            acc += npn * max(1e-5, np.area)
                    if acc.length > 1e-6:
                        acc.normalize()
                        loop_normals[li] = acc
                    else:
                        loop_normals[li] = pn

        # 2. Build local BVHTree for deterministic 24-ray geometric cavity AO (`_AO` float attribute)
        #    Note: each PartBuilder builds an isolated mesh (`*_Body` is naturally isolated from
        #    toggleable `WheatPile_*` stages and spinning rotors, preventing baked ghost shadows!).
        bvh: BVHTree | None = None
        if crown_dome_center is None and len(mesh.polygons) >= 4:
            occ_polys = [
                tuple(p.vertices)
                for p in mesh.polygons
                if not self.mat_names[p.material_index].startswith(
                    ("Mat_Prop_Flame", "Mat_GroundNoOutline_")
                )
            ]
            if len(occ_polys) >= 4:
                verts_co = [v.co.copy() for v in mesh.vertices]
                bvh = BVHTree.FromPolygons(verts_co, occ_polys, all_triangles=False)

        is_root_grounded = (
            bake_ground_ao
            and parent is None
            and abs(location[2]) < 0.05
        )
        ao_max_dist = 1.15
        ao_inv_dist = 1.0 / ao_max_dist
        ray_count_f = float(len(_HEMI_RAYS_24))
        small_poly_ao_cache: dict[tuple[int, int, int, int, bool], float] = {}

        # 3. Populate linear `COLOR_0` albedo + accumulate `_AO` geometric occlusion values!
        color_attr = mesh.color_attributes.new(
            name="COLOR_0", type="BYTE_COLOR", domain="CORNER"
        )
        ao_vals = [1.0] * len(mesh.loops)

        for poly in mesh.polygons:
            base_rgba = self.palette_rgba[face_cids[poly.index]]
            mname = self.mat_names[poly.material_index] if poly.material_index < len(self.mat_names) else ""
            is_flame = mname.startswith("Mat_Prop_Flame")
            is_ground_decal = mname.startswith("Mat_GroundNoOutline_")
            poly_center = poly.center
            use_cache = poly.area < 0.065

            for loop_idx in poly.loop_indices:
                vi = mesh.loops[loop_idx].vertex_index
                vco = mesh.vertices[vi].co
                vn = vert_normals[vi]

                vcid = vert_cids[vi] if vi < len(vert_cids) else 0
                r, g, b, _a = self.palette_rgba[vcid] if vcid > 0 else base_rgba
                ao_override_raw = vert_ao_raw[vi] if vi < len(vert_ao_raw) else 0.0
                cavity_ao = 1.0

                if is_flame:
                    cavity_ao = 1.0
                elif ao_override_raw > 0.0:
                    cavity_ao = max(0.0, min(1.0, ao_override_raw - 1.0))
                elif grad_lin is not None and dome_c_vec is not None:
                    # Smooth vertical + radial painterly canopy color blend (eliminates flat patches!)
                    h_t = max(0.0, min(1.0, (vco.z - z_lo) / z_span))
                    rad_t = max(0.0, min(1.0, (vco - dome_c_vec).length / max_rad))
                    sun_t = max(0.0, min(1.0, h_t * 0.72 + rad_t * 0.28 + vn.z * 0.14))
                    if sun_t < 0.5:
                        u = sun_t * 2.0
                        gr = grad_lin[0][0] * (1 - u) + grad_lin[1][0] * u
                        gg = grad_lin[0][1] * (1 - u) + grad_lin[1][1] * u
                        gb = grad_lin[0][2] * (1 - u) + grad_lin[1][2] * u
                    else:
                        u = (sun_t - 0.5) * 2.0
                        gr = grad_lin[1][0] * (1 - u) + grad_lin[2][0] * u
                        gg = grad_lin[1][1] * (1 - u) + grad_lin[2][1] * u
                        gb = grad_lin[1][2] * (1 - u) + grad_lin[2][2] * u
                    # Blend 58% continuous painterly gradient with 42% per-bough hue variation
                    r = r * 0.42 + gr * 0.58
                    g = g * 0.42 + gg * 0.58
                    b = b * 0.42 + gb * 0.58
                    # Subtle inner canopy depth AO near center
                    ao_in = 0.72 + 0.28 * rad_t
                    r *= ao_in
                    g *= ao_in
                    b *= ao_in
                    cavity_ao = 0.86 + 0.14 * rad_t
                else:
                    ln = (
                        loop_normals[loop_idx]
                        if loop_normals is not None
                        else (custom_vert_normals[vi] if custom_vert_normals is not None else vn)
                    )
                    if bvh is not None:
                        use_ground = is_root_grounded and not is_ground_decal
                        cache_key = (
                            vi,
                            int(round(ln.x * 32.0)),
                            int(round(ln.y * 32.0)),
                            int(round(ln.z * 32.0)),
                            use_ground,
                        )
                        cached_val = small_poly_ao_cache.get(cache_key) if use_cache else None
                        if cached_val is not None:
                            raw_ao = cached_val
                        else:
                            # Orthonormal tangent frame around split normal `ln`
                            ref = Vector((0.0, 0.0, 1.0)) if abs(ln.z) < 0.88 else Vector((1.0, 0.0, 0.0))
                            tan_u = ref.cross(ln)
                            if tan_u.length > 1e-6:
                                tan_u.normalize()
                            else:
                                tan_u = Vector((1.0, 0.0, 0.0))
                            tan_v = ln.cross(tan_u)

                            # Nudge slightly inward onto the polygon face + 6.5mm along normal so
                            # concave mortar/timber/shingle joints occlude crisply while convex edges stay clean!
                            orig = vco * 0.93 + poly_center * 0.07 + ln * 0.0065
                            occ = 0.0
                            for rx, ry, rz in _HEMI_RAYS_24:
                                wdir = tan_u * rx + tan_v * ry + ln * rz
                                hit_loc, _hit_norm, _hit_idx, hit_dist = bvh.ray_cast(
                                    orig, wdir, ao_max_dist
                                )
                                best_d = hit_dist if hit_loc is not None and hit_dist is not None else None
                                if use_ground and wdir.z < -0.025 and orig.z > 0.004:
                                    t_g = -orig.z / wdir.z
                                    if 0.0 < t_g < ao_max_dist and (best_d is None or t_g < best_d):
                                        best_d = t_g
                                if best_d is not None and best_d < ao_max_dist:
                                    falloff = 1.0 - best_d * ao_inv_dist
                                    occ += falloff * math.sqrt(falloff)
                            raw_ao = max(0.0, min(1.0, 1.0 - occ / ray_count_f))
                            if use_cache:
                                small_poly_ao_cache[cache_key] = raw_ao

                        if is_ground_decal:
                            cavity_ao = max(0.84, min(1.0, 0.84 + 0.16 * raw_ao))
                        else:
                            cavity_ao = max(0.34, min(1.0, raw_ao))
                    elif is_root_grounded and not is_ground_decal:
                        g_t = max(0.0, min(1.0, vco.z / 0.48))
                        ground_ao = 0.84 + 0.16 * (g_t * g_t * (3.0 - 2.0 * g_t))
                        down_ao = 0.90 + 0.10 * max(0.0, min(1.0, ln.z * 0.5 + 0.5))
                        cavity_ao = ground_ao * down_ao

                    # Keep COLOR_0 albedo vibrant & un-muddied; subtle grounding only, while `_AO`
                    # drives hue-shifted sky/cavity ambient occlusion in `quackShader.ts`!
                    if is_root_grounded and not is_ground_decal:
                        g_t = max(0.0, min(1.0, vco.z / 0.42))
                        soft_base = 0.92 + 0.08 * (g_t * g_t * (3.0 - 2.0 * g_t))
                        r *= soft_base
                        g *= soft_base
                        b *= soft_base

                color_attr.data[loop_idx].color = (
                    max(0.0, min(1.0, r)),
                    max(0.0, min(1.0, g)),
                    max(0.0, min(1.0, b)),
                    1.0,
                )
                ao_vals[loop_idx] = cavity_ao

        # v0.6.0 Smooth-Group 24-Ray BVH AO Welding:
        # Corners sharing the exact same vertex, material, 8-bit albedo, and smooth normal
        # average their 24-ray BVH cavity AO (quantized to 1/255) so glTF export doesn't
        # needlessly duplicate shared smooth vertices by 3.4x while keeping sharp creases crisp!
        if len(ao_vals) > 0:
            smooth_groups: dict[tuple[int, int, int, int, int, int, int, int], list[int]] = {}
            for poly in mesh.polygons:
                midx = poly.material_index
                for loop_idx in poly.loop_indices:
                    vi = mesh.loops[loop_idx].vertex_index
                    col_c = color_attr.data[loop_idx].color
                    ln = (
                        loop_normals[loop_idx]
                        if loop_normals is not None
                        else (custom_vert_normals[vi] if custom_vert_normals is not None else vert_normals[vi])
                    )
                    gkey = (
                        vi,
                        midx,
                        int(round(col_c[0] * 255.0)),
                        int(round(col_c[1] * 255.0)),
                        int(round(col_c[2] * 255.0)),
                        int(round(ln.x * 16.0)),
                        int(round(ln.y * 16.0)),
                        int(round(ln.z * 16.0)),
                    )
                    smooth_groups.setdefault(gkey, []).append(loop_idx)
            for l_indices in smooth_groups.values():
                avg_ao = sum(ao_vals[li] for li in l_indices) / len(l_indices)
                q_ao = round(max(0.0, min(1.0, avg_ao)) * 255.0) / 255.0
                for li in l_indices:
                    ao_vals[li] = q_ao

        mesh.color_attributes.active_color = color_attr
        mesh.update()

        if custom_vert_normals is not None:
            mesh.normals_split_custom_set_from_vertices(custom_vert_normals)
        elif loop_normals is not None:
            mesh.normals_split_custom_set(loop_normals)

        if len(ao_vals) > 0:
            ao_attr = mesh.attributes.new(name="_AO", type="FLOAT", domain="CORNER")
            ao_attr.data.foreach_set("value", ao_vals)

        obj = bpy.data.objects.new(name, mesh)
        obj.location = Vector(location)
        if parent is not None:
            obj.parent = parent
        target_col = collection or bpy.context.collection
        target_col.objects.link(obj)
        return obj


# ---------------------------------------------------------------------------
# 6. Socket Creation, Bounding-Box Audit & Deterministic GLB Exporter
# ---------------------------------------------------------------------------


def add_light_sockets(
    sockets: dict[str, tuple[float, float, float]],
    collection: bpy.types.Collection | None = None,
) -> list[bpy.types.Object]:
    target_col = collection or bpy.context.collection
    created: list[bpy.types.Object] = []
    for name in sorted(sockets.keys()):
        empty = bpy.data.objects.new(name, None)
        empty.empty_display_size = 0.15
        empty.location = Vector(sockets[name])
        target_col.objects.link(empty)
        created.append(empty)
    return created


def blender_to_three_yup(pt: Sequence[float]) -> list[float]:
    """Convert Blender Z-up `(x, y, z)` -> Three.js Y-up `(x, z, -y)` (`export_yup=True`)."""
    return [round(float(pt[0]), 4), round(float(pt[2]), 4), round(float(-pt[1]), 4)]


@dataclass
class AssetExportRecord:
    stem: str
    file: str
    category: str
    footprint: list[int] | None
    vertices: int
    triangles: int
    bbox_three_yup: dict[str, list[float]]
    materials: list[str]
    sockets_three_yup: dict[str, list[float]] = field(default_factory=dict)
    nodes: list[str] = field(default_factory=list)


_GLTF_COMP_FMT: dict[int, tuple[str, int]] = {
    5120: ("b", 1),
    5121: ("B", 1),
    5122: ("h", 2),
    5123: ("H", 2),
    5125: ("I", 4),
    5126: ("f", 4),
}

_GLTF_TYPE_COMPS: dict[str, int] = {
    "SCALAR": 1,
    "VEC2": 2,
    "VEC3": 3,
    "VEC4": 4,
    "MAT2": 4,
    "MAT3": 9,
    "MAT4": 16,
}


def _read_gltf_accessor(gltf: dict, bin_data: bytes, acc_idx: int) -> list[tuple[float, ...]]:
    acc = gltf["accessors"][acc_idx]
    bv = gltf["bufferViews"][acc["bufferView"]]
    fmt_char, comp_bytes = _GLTF_COMP_FMT[acc["componentType"]]
    n_comp = _GLTF_TYPE_COMPS[acc["type"]]
    count = acc["count"]
    base = bv.get("byteOffset", 0) + acc.get("byteOffset", 0)
    stride = bv.get("byteStride") or (comp_bytes * n_comp)
    s_obj = struct.Struct(f"<{n_comp}{fmt_char}")
    norm = bool(acc.get("normalized", False))
    norm_div = 1.0
    if norm:
        if acc["componentType"] == 5121:
            norm_div = 255.0
        elif acc["componentType"] == 5123:
            norm_div = 65535.0
        elif acc["componentType"] == 5120:
            norm_div = 127.0
        elif acc["componentType"] == 5122:
            norm_div = 32767.0
    out: list[tuple[float, ...]] = []
    for i in range(count):
        vals = s_obj.unpack_from(bin_data, base + i * stride)
        if norm_div != 1.0:
            out.append(tuple(v / norm_div for v in vals))
        else:
            out.append(vals)
    return out


def _optimize_glb_binary(filepath: str) -> tuple[int, int]:
    """
    Zero-loss v0.6.0 GLB binary optimizer:
    - Folds 24-ray BVH `_AO` into normalized `VEC4 UNSIGNED_BYTE` `COLOR_0.a`
      (slashing COLOR_0 + _AO from 16 bytes/vert -> 4 bytes/vert with exact 8-bit fidelity)
    - Deduplicates identical vertices per primitive across split Blender loops
    - Drops degenerate triangles & packs indices tightly as `UNSIGNED_SHORT` where <= 65535
    - Preserves 100% of nodes, hierarchy, materials, transforms, and FLOAT32 POSITION/NORMAL
    Returns `(exported_vertex_count, exported_triangle_count)`.
    """
    with open(filepath, "rb") as fh:
        raw = fh.read()
    magic, version, _total_len = struct.unpack_from("<4sII", raw, 0)
    if magic != b"glTF" or version != 2:
        raise RuntimeError(f"{filepath}: Invalid GLB header")
    j_len, j_type = struct.unpack_from("<I4s", raw, 12)
    if j_type != b"JSON":
        raise RuntimeError(f"{filepath}: Missing JSON chunk")
    gltf = json.loads(raw[20 : 20 + j_len].decode("utf-8"))
    bin_off = 20 + j_len
    if bin_off + 8 > len(raw):
        return (0, 0)
    b_len, b_type = struct.unpack_from("<I4s", raw, bin_off)
    if b_type != b"BIN\x00":
        raise RuntimeError(f"{filepath}: Missing BIN chunk")
    old_bin = raw[bin_off + 8 : bin_off + 8 + b_len]

    new_bin = bytearray()
    new_bvs: list[dict] = []
    new_accs: list[dict] = []

    def append_buffer(data: bytes, target: int | None = None) -> int:
        while len(new_bin) % 4 != 0:
            new_bin.append(0)
        offset = len(new_bin)
        new_bin.extend(data)
        bv_entry: dict = {
            "buffer": 0,
            "byteOffset": offset,
            "byteLength": len(data),
        }
        if target is not None:
            bv_entry["target"] = target
        idx = len(new_bvs)
        new_bvs.append(bv_entry)
        return idx

    def add_accessor(
        data: bytes,
        comp_type: int,
        acc_type: str,
        count: int,
        *,
        target: int | None = None,
        normalized: bool = False,
        min_vals: list[float] | None = None,
        max_vals: list[float] | None = None,
    ) -> int:
        bv_idx = append_buffer(data, target=target)
        acc: dict = {
            "bufferView": bv_idx,
            "componentType": comp_type,
            "count": count,
            "type": acc_type,
        }
        if normalized:
            acc["normalized"] = True
        if min_vals is not None:
            acc["min"] = min_vals
        if max_vals is not None:
            acc["max"] = max_vals
        idx = len(new_accs)
        new_accs.append(acc)
        return idx

    total_out_verts = 0
    total_out_tris = 0

    for mesh_def in gltf.get("meshes", []):
        for prim in mesh_def.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "POSITION" not in attrs:
                continue
            positions = _read_gltf_accessor(gltf, old_bin, attrs["POSITION"])
            v_count = len(positions)
            normals = _read_gltf_accessor(gltf, old_bin, attrs["NORMAL"]) if "NORMAL" in attrs else None
            colors = _read_gltf_accessor(gltf, old_bin, attrs["COLOR_0"]) if "COLOR_0" in attrs else None
            aos = _read_gltf_accessor(gltf, old_bin, attrs["_AO"]) if "_AO" in attrs else None
            uvs = _read_gltf_accessor(gltf, old_bin, attrs["TEXCOORD_0"]) if "TEXCOORD_0" in attrs else None

            if "indices" in prim:
                raw_indices = [int(t[0]) for t in _read_gltf_accessor(gltf, old_bin, prim["indices"])]
            else:
                raw_indices = list(range(v_count))

            # Build per-vertex compact RGBA8 (R, G, B, 24-ray BVH AO) if COLOR_0 exists
            rgba8_list: list[tuple[int, int, int, int]] | None = None
            if colors is not None:
                rgba8_list = []
                for i in range(v_count):
                    c = colors[i]
                    r8 = min(255, max(0, int(round(c[0] * 255.0))))
                    g8 = min(255, max(0, int(round(c[1] * 255.0))))
                    b8 = min(255, max(0, int(round(c[2] * 255.0))))
                    if aos is not None:
                        a_f = aos[i][0]
                    elif len(c) >= 4:
                        a_f = c[3]
                    else:
                        a_f = 1.0
                    a8 = min(255, max(0, int(round(a_f * 255.0))))
                    rgba8_list.append((r8, g8, b8, a8))

            # Deduplicate identical vertices within this primitive
            vert_map: dict[tuple, int] = {}
            out_pos: list[tuple[float, float, float]] = []
            out_norm: list[tuple[float, float, float]] = []
            out_rgba8: list[tuple[int, int, int, int]] = []
            out_uv: list[tuple[float, float]] = []
            out_ao_only: list[float] = []
            remap: list[int] = [0] * v_count

            for i in range(v_count):
                p = positions[i]
                n = normals[i] if normals is not None else None
                c4 = rgba8_list[i] if rgba8_list is not None else None
                uv = uvs[i] if uvs is not None else None
                ao_s = aos[i][0] if (aos is not None and colors is None) else None

                key = (
                    round(p[0], 5),
                    round(p[1], 5),
                    round(p[2], 5),
                    (round(n[0], 4), round(n[1], 4), round(n[2], 4)) if n is not None else None,
                    c4,
                    (round(uv[0], 5), round(uv[1], 5)) if uv is not None else None,
                    round(ao_s, 3) if ao_s is not None else None,
                )
                ni = vert_map.get(key)
                if ni is None:
                    ni = len(out_pos)
                    vert_map[key] = ni
                    out_pos.append((float(p[0]), float(p[1]), float(p[2])))
                    if n is not None:
                        out_norm.append((float(n[0]), float(n[1]), float(n[2])))
                    if c4 is not None:
                        out_rgba8.append(c4)
                    if uv is not None:
                        out_uv.append((float(uv[0]), float(uv[1])))
                    if ao_s is not None:
                        out_ao_only.append(float(ao_s))
                remap[i] = ni

            # Remap triangles and skip degenerates
            out_indices: list[int] = []
            n_tri_raw = len(raw_indices) // 3
            for ti in range(n_tri_raw):
                a = remap[raw_indices[ti * 3]]
                b = remap[raw_indices[ti * 3 + 1]]
                c = remap[raw_indices[ti * 3 + 2]]
                if a == b or b == c or c == a:
                    continue
                out_indices.extend((a, b, c))

            if not out_indices or not out_pos:
                continue

            nv = len(out_pos)
            total_out_verts += nv
            total_out_tris += len(out_indices) // 3

            # Compute exact POSITION min/max required by glTF 2.0
            min_p = [
                min(p[0] for p in out_pos),
                min(p[1] for p in out_pos),
                min(p[2] for p in out_pos),
            ]
            max_p = [
                max(p[0] for p in out_pos),
                max(p[1] for p in out_pos),
                max(p[2] for p in out_pos),
            ]
            pos_bytes = bytearray(nv * 12)
            pack_3f = struct.Struct("<3f").pack_into
            for i, p in enumerate(out_pos):
                pack_3f(pos_bytes, i * 12, p[0], p[1], p[2])

            new_attrs: dict[str, int] = {
                "POSITION": add_accessor(
                    bytes(pos_bytes),
                    5126,
                    "VEC3",
                    nv,
                    target=34962,
                    min_vals=min_p,
                    max_vals=max_p,
                )
            }

            if normals is not None:
                norm_bytes = bytearray(nv * 12)
                for i, n in enumerate(out_norm):
                    pack_3f(norm_bytes, i * 12, n[0], n[1], n[2])
                new_attrs["NORMAL"] = add_accessor(
                    bytes(norm_bytes), 5126, "VEC3", nv, target=34962
                )

            if colors is not None:
                col_bytes = bytearray(nv * 4)
                pack_4b = struct.Struct("<4B").pack_into
                for i, c4 in enumerate(out_rgba8):
                    pack_4b(col_bytes, i * 4, c4[0], c4[1], c4[2], c4[3])
                new_attrs["COLOR_0"] = add_accessor(
                    bytes(col_bytes),
                    5121,
                    "VEC4",
                    nv,
                    target=34962,
                    normalized=True,
                )
            elif aos is not None:
                ao_bytes = struct.pack(f"<{nv}f", *out_ao_only)
                new_attrs["_AO"] = add_accessor(
                    ao_bytes, 5126, "SCALAR", nv, target=34962
                )

            if uvs is not None:
                uv_bytes = bytearray(nv * 8)
                pack_2f = struct.Struct("<2f").pack_into
                for i, uv in enumerate(out_uv):
                    pack_2f(uv_bytes, i * 8, uv[0], uv[1])
                new_attrs["TEXCOORD_0"] = add_accessor(
                    bytes(uv_bytes), 5126, "VEC2", nv, target=34962
                )

            prim["attributes"] = new_attrs
            if nv <= 65535:
                idx_bytes = struct.pack(f"<{len(out_indices)}H", *out_indices)
                prim["indices"] = add_accessor(
                    idx_bytes, 5123, "SCALAR", len(out_indices), target=34963
                )
            else:
                idx_bytes = struct.pack(f"<{len(out_indices)}I", *out_indices)
                prim["indices"] = add_accessor(
                    idx_bytes, 5125, "SCALAR", len(out_indices), target=34963
                )

    while len(new_bin) % 4 != 0:
        new_bin.append(0)

    gltf["bufferViews"] = new_bvs
    gltf["accessors"] = new_accs
    gltf["buffers"] = [{"byteLength": len(new_bin)}]

    json_bytes = json.dumps(gltf, separators=(",", ":")).encode("utf-8")
    while len(json_bytes) % 4 != 0:
        json_bytes += b" "

    total_len = 12 + 8 + len(json_bytes) + 8 + len(new_bin)
    with open(filepath, "wb") as fh:
        fh.write(struct.pack("<4sII", b"glTF", 2, total_len))
        fh.write(struct.pack("<I4s", len(json_bytes), b"JSON"))
        fh.write(json_bytes)
        fh.write(struct.pack("<I4s", len(new_bin), b"BIN\x00"))
        fh.write(new_bin)

    return (total_out_verts, total_out_tris)


def export_glb_and_record(
    out_dir: str,
    stem: str,
    category: str,
    footprint: tuple[int, int] | None = None,
) -> AssetExportRecord:
    """
    Audit current Blender scene geometry, export `<stem>.glb` with `export_yup=True`,
    `export_normals=True`, `export_attributes=True`, run the zero-loss GLB binary
    optimizer (packing 24-ray BVH `_AO` into normalized RGBA8 `COLOR_0.a` & welding
    duplicate vertices), and return structured manifest metadata.
    """
    os.makedirs(out_dir, exist_ok=True)
    filepath = os.path.join(out_dir, f"{stem}.glb")

    min_x = min_y = min_z = float("inf")
    max_x = max_y = max_z = float("-inf")
    total_verts = 0
    total_tris = 0
    mat_set: set[str] = set()
    sockets_yup: dict[str, list[float]] = {}
    node_names: list[str] = []

    depsgraph = bpy.context.evaluated_depsgraph_get()
    for obj in bpy.context.scene.objects:
        node_names.append(obj.name)
        mw = obj.matrix_world
        if obj.type == "EMPTY" and obj.name.startswith("light_"):
            wp = mw.translation
            sockets_yup[obj.name] = blender_to_three_yup(wp)
        elif obj.type == "MESH" and obj.data is not None:
            mesh: bpy.types.Mesh = obj.data
            mesh.calc_loop_triangles()
            total_verts += len(mesh.vertices)
            total_tris += len(mesh.loop_triangles)
            for m in mesh.materials:
                if m is not None:
                    mat_set.add(m.name)
            for v in mesh.vertices:
                wv = mw @ v.co
                tx, ty, tz = wv.x, wv.z, -wv.y  # Three.js Y-up coordinates
                min_x = min(min_x, tx)
                max_x = max(max_x, tx)
                min_y = min(min_y, ty)
                max_y = max(max_y, ty)
                min_z = min(min_z, tz)
                max_z = max(max_z, tz)

    if total_verts == 0 or total_tris == 0:
        raise RuntimeError(f"Asset '{stem}' produced empty geometry!")

    bpy.ops.export_scene.gltf(
        filepath=filepath,
        export_format="GLB",
        export_yup=True,
        export_normals=True,
        export_attributes=True,
        export_vertex_color="MATERIAL",
        export_all_vertex_colors=True,
        export_apply=False,
    )

    opt_verts, opt_tris = _optimize_glb_binary(filepath)
    if opt_verts > 0 and opt_tris > 0:
        total_verts = opt_verts
        total_tris = opt_tris

    bbox_yup = {
        "min": [round(min_x, 4), round(min_y, 4), round(min_z, 4)],
        "max": [round(max_x, 4), round(max_y, 4), round(max_z, 4)],
        "size": [
            round(max_x - min_x, 4),
            round(max_y - min_y, 4),
            round(max_z - min_z, 4),
        ],
    }

    return AssetExportRecord(
        stem=stem,
        file=f"{stem}.glb",
        category=category,
        footprint=list(footprint) if footprint else None,
        vertices=total_verts,
        triangles=total_tris,
        bbox_three_yup=bbox_yup,
        materials=sorted(mat_set),
        sockets_three_yup=sockets_yup,
        nodes=sorted(node_names),
    )


def write_manifest(out_dir: str, records: Sequence[AssetExportRecord]) -> str:
    manifest_path = os.path.join(out_dir, "manifest.json")
    models_dict = {}
    file_list = []
    for rec in records:
        file_list.append(rec.file)
        models_dict[rec.stem] = {
            "file": rec.file,
            "path": f"/assets/models/{rec.file}",
            "category": rec.category,
            "footprint": rec.footprint,
            "vertices": rec.vertices,
            "triangles": rec.triangles,
            "bbox": rec.bbox_three_yup,
            "materials": rec.materials,
            "sockets": rec.sockets_three_yup,
            "nodes": rec.nodes,
        }

    payload = {
        "version": 1,
        "generator": "tools/blender/build_hero.py (Blender 4.3.2)",
        "count": len(records),
        "list": file_list,
        "models": models_dict,
    }
    with open(manifest_path, "w", encoding="utf-8") as fh:
        json.dump(payload, fh, indent=2)
        fh.write("\n")
    return manifest_path


def upsert_records_into_manifest(
    out_dir: str, records: Sequence[AssetExportRecord]
) -> tuple[str, int]:
    """Process-safe (`fcntl.flock`) atomic upsert of `records` into `manifest.json`."""
    import fcntl

    os.makedirs(out_dir, exist_ok=True)
    manifest_path = os.path.join(out_dir, "manifest.json")
    import tempfile
    lock_path = os.path.join(tempfile.gettempdir(), "trade_frontier_manifest.lock")

    with open(lock_path, "w", encoding="utf-8") as lock_fh:
        fcntl.flock(lock_fh.fileno(), fcntl.LOCK_EX)
        try:
            if os.path.isfile(manifest_path):
                with open(manifest_path, "r", encoding="utf-8") as fh:
                    manifest = json.load(fh)
            else:
                manifest = {
                    "version": 1,
                    "generator": "tools/blender/build_v01.py (Blender 4.3.2)",
                    "models": {},
                }

            models = manifest.setdefault("models", {})
            for rec in records:
                models[rec.stem] = {
                    "file": rec.file,
                    "path": f"/assets/models/{rec.file}",
                    "category": rec.category,
                    "footprint": list(rec.footprint) if rec.footprint is not None else None,
                    "vertices": rec.vertices,
                    "triangles": rec.triangles,
                    "bbox": rec.bbox_three_yup,
                    "materials": rec.materials,
                    "sockets": rec.sockets_three_yup,
                    "nodes": rec.nodes,
                }

            sorted_models = dict(sorted(models.items()))
            manifest["models"] = sorted_models
            manifest["list"] = [entry["file"] for entry in sorted_models.values()]
            manifest["count"] = len(manifest["list"])

            tmp_path = f"{manifest_path}.tmp.{os.getpid()}"
            with open(tmp_path, "w", encoding="utf-8") as fh:
                json.dump(manifest, fh, indent=2)
                fh.write("\n")
            os.replace(tmp_path, manifest_path)
            return manifest_path, manifest["count"]
        finally:
            fcntl.flock(lock_fh.fileno(), fcntl.LOCK_UN)
