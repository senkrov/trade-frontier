#!/usr/bin/env python3
"""
Trade Frontier — Deterministic Promotion of Locked Architect Picks
(`tools/blender/promote_architect_picks.py`)

Reads `tools/blender/architect_picks.json` (`90/90` building levels across 9 families +
`4/4` border/path assemblies) and promotes every winning GLB into `public/assets/models/`:
  1. Exact per-level GLBs: `<family>_lv1.glb` .. `<family>_lv10.glb` (`90` files) so
     `buildingModelIdFor(type, level)` renders every individual level `1..10` 1:1.
  2. Representative 5-tier aliases: `<family>_t1..t5.glb` (`45` files: `lv1, lv3, lv5, lv7, lv10`,
     or `lv1, lv2, lv5, lv7, lv10` for `farm_plot`) so 3D WebP UI thumbnails and any `_t*`
     references reflect the exact locked designs.
  3. Border & path assemblies:
     - `wood_fence` (`before_v112`) -> `wood_fence.glb`, `wood_fence_arm.glb` (+ `wood_gate.glb` if present)
     - `stone_wall` (`a`) -> `stone_wall.glb`, `stone_wall_arm.glb`, `stone_gate.glb`
     - `trimmed_hedge` (`before_v112`) -> `trimmed_hedge.glb`, `trimmed_hedge_arm.glb`
     - `path_tiles` (`before_v112`) -> `path_dirt.glb`, `path_stone.glb`
  4. Rebuilds ground-truth glTF binary metadata (`vertices`, `triangles`, `bbox`, `materials`,
     `sockets`, `nodes`) for every promoted model and atomically updates
     `public/assets/models/manifest.json`.
"""

from __future__ import annotations

import json
import math
import os
import shutil
import struct
from typing import Any

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
PICKS_PATH = os.path.join(SCRIPT_DIR, "architect_picks.json")
MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")
MANIFEST_PATH = os.path.join(MODELS_DIR, "manifest.json")

FOOTPRINT_BY_FAMILY_LEVEL = {
    "cottage": lambda lv: [3, 3],
    "town_hall": lambda lv: [5, 5],
    "bakery": lambda lv: [3, 3],
    "windmill": lambda lv: [4, 4],
    "sawmill": lambda lv: [4, 4],
    "farm_plot": lambda lv: [4, 4] if lv <= 2 else ([5, 5] if lv <= 5 else [6, 6]),
    "logging_camp": lambda lv: [5, 5],
    "stone_quarry": lambda lv: [5, 5],
    "stonemason": lambda lv: [4, 4],
}


def _quat_rotate(q: list[float], v: list[float]) -> list[float]:
    qx, qy, qz, qw = q
    vx, vy, vz = v
    tx = 2.0 * (qy * vz - qz * vy)
    ty = 2.0 * (qz * vx - qx * vz)
    tz = 2.0 * (qx * vy - qy * vx)
    return [
        vx + qw * tx + (qy * tz - qz * ty),
        vy + qw * ty + (qz * tx - qx * tz),
        vz + qw * tz + (qx * ty - qy * tx),
    ]


def _mat4_from_trs(t: list[float], r: list[float], s: list[float]) -> list[list[float]]:
    qx, qy, qz, qw = r
    sx, sy, sz = s
    xx, yy, zz = qx * qx, qy * qy, qz * qz
    xy, xz, yz = qx * qy, qx * qz, qy * qz
    wx, wy, wz = qw * qx, qw * qy, qw * qz
    return [
        [(1.0 - 2.0 * (yy + zz)) * sx, (2.0 * (xy - wz)) * sy, (2.0 * (xz + wy)) * sz, t[0]],
        [(2.0 * (xy + wz)) * sx, (1.0 - 2.0 * (xx + zz)) * sy, (2.0 * (yz - wx)) * sz, t[1]],
        [(2.0 * (xz - wy)) * sx, (2.0 * (yz + wx)) * sy, (1.0 - 2.0 * (xx + yy)) * sz, t[2]],
        [0.0, 0.0, 0.0, 1.0],
    ]


def _mat4_mul(a: list[list[float]], b: list[list[float]]) -> list[list[float]]:
    out = [[0.0] * 4 for _ in range(4)]
    for i in range(4):
        for j in range(4):
            out[i][j] = sum(a[i][k] * b[k][j] for k in range(4))
    return out


def _mat4_apply(m: list[list[float]], p: tuple[float, float, float]) -> tuple[float, float, float]:
    x, y, z = p
    return (
        m[0][0] * x + m[0][1] * y + m[0][2] * z + m[0][3],
        m[1][0] * x + m[1][1] * y + m[1][2] * z + m[1][3],
        m[2][0] * x + m[2][1] * y + m[2][2] * z + m[2][3],
    )


def inspect_glb_metadata(
    glb_path: str,
    stem: str,
    category: str,
    footprint: list[int],
) -> dict[str, Any]:
    with open(glb_path, "rb") as f:
        data = f.read()
    magic, _ver, _length = struct.unpack_from("<III", data, 0)
    if magic != 0x46546C67:
        raise RuntimeError(f"Invalid GLB header in {glb_path}")
    json_len, _json_type = struct.unpack_from("<II", data, 12)
    gltf = json.loads(data[20 : 20 + json_len])
    bin_off = 20 + json_len + 8
    bin_data = data[bin_off:]

    nodes = gltf.get("nodes", [])
    meshes = gltf.get("meshes", [])
    materials = sorted(m.get("name", "") for m in gltf.get("materials", []) if m.get("name"))
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])

    parent_of: dict[int, int] = {}
    for idx, n in enumerate(nodes):
        for ch in n.get("children", []):
            parent_of[ch] = idx

    world_mats: dict[int, list[list[float]]] = {}

    def get_world_mat(n_idx: int) -> list[list[float]]:
        if n_idx in world_mats:
            return world_mats[n_idx]
        nd = nodes[n_idx]
        if "matrix" in nd:
            cm = nd["matrix"]
            local = [
                [cm[0], cm[4], cm[8], cm[12]],
                [cm[1], cm[5], cm[9], cm[13]],
                [cm[2], cm[6], cm[10], cm[14]],
                [cm[3], cm[7], cm[11], cm[15]],
            ]
        else:
            t = nd.get("translation", [0.0, 0.0, 0.0])
            r = nd.get("rotation", [0.0, 0.0, 0.0, 1.0])
            s = nd.get("scale", [1.0, 1.0, 1.0])
            local = _mat4_from_trs(t, r, s)
        if n_idx in parent_of:
            wm = _mat4_mul(get_world_mat(parent_of[n_idx]), local)
        else:
            wm = local
        world_mats[n_idx] = wm
        return wm

    total_verts = 0
    total_tris = 0
    bmin = [math.inf, math.inf, math.inf]
    bmax = [-math.inf, -math.inf, -math.inf]
    sockets: dict[str, list[float]] = {}
    node_names: list[str] = []

    for n_idx, nd in enumerate(nodes):
        nm = nd.get("name", "")
        if nm:
            node_names.append(nm)
        wm = get_world_mat(n_idx)
        if nm.startswith("light_"):
            wp = _mat4_apply(wm, (0.0, 0.0, 0.0))
            sockets[nm] = [round(wp[0], 4), round(wp[1], 4), round(wp[2], 4)]
        if "mesh" in nd:
            mesh = meshes[nd["mesh"]]
            for prim in mesh.get("primitives", []):
                pos_acc_idx = prim.get("attributes", {}).get("POSITION")
                if pos_acc_idx is None:
                    continue
                pos_acc = accessors[pos_acc_idx]
                count = pos_acc["count"]
                total_verts += count
                if "indices" in prim:
                    idx_acc = accessors[prim["indices"]]
                    total_tris += idx_acc["count"] // 3
                else:
                    total_tris += count // 3

                bv = buffer_views[pos_acc["bufferView"]]
                off = bv.get("byteOffset", 0) + pos_acc.get("byteOffset", 0)
                stride = bv.get("byteStride", 12)
                for k in range(count):
                    px, py, pz = struct.unpack_from("<fff", bin_data, off + k * stride)
                    wx, wy, wz = _mat4_apply(wm, (px, py, pz))
                    if wx < bmin[0]:
                        bmin[0] = wx
                    if wy < bmin[1]:
                        bmin[1] = wy
                    if wz < bmin[2]:
                        bmin[2] = wz
                    if wx > bmax[0]:
                        bmax[0] = wx
                    if wy > bmax[1]:
                        bmax[1] = wy
                    if wz > bmax[2]:
                        bmax[2] = wz

    if bmin[0] == math.inf:
        bmin = [0.0, 0.0, 0.0]
        bmax = [0.0, 0.0, 0.0]

    return {
        "file": f"{stem}.glb",
        "path": f"/assets/models/{stem}.glb",
        "category": category,
        "footprint": footprint,
        "vertices": total_verts,
        "triangles": total_tris,
        "bbox": {
            "min": [round(bmin[0], 4), round(bmin[1], 4), round(bmin[2], 4)],
            "max": [round(bmax[0], 4), round(bmax[1], 4), round(bmax[2], 4)],
            "size": [
                round(bmax[0] - bmin[0], 4),
                round(bmax[1] - bmin[1], 4),
                round(bmax[2] - bmin[2], 4),
            ],
        },
        "materials": materials,
        "sockets": dict(sorted(sockets.items())),
        "nodes": sorted(set(node_names)),
    }


def resolve_local_candidate_path(rel_url: str) -> str:
    clean = rel_url.lstrip("/")
    p = os.path.join(PROJECT_ROOT, "public", clean)
    if os.path.exists(p):
        return p
    alt = os.path.join(PROJECT_ROOT, ".tmp", clean.replace("assets/", "", 1))
    if os.path.exists(alt):
        return alt
    raise FileNotFoundError(f"Missing candidate asset: {rel_url} (checked {p})")


def main() -> None:
    with open(PICKS_PATH, "r", encoding="utf-8") as f:
        picks = json.load(f)
    with open(MANIFEST_PATH, "r", encoding="utf-8") as f:
        manifest = json.load(f)

    models_map: dict[str, Any] = dict(manifest.get("models", {}))
    promoted_buildings = 0
    promoted_tier_aliases = 0
    promoted_assemblies = 0

    # 1. Promote all 90 building levels (`<family>_lv1..lv10`) + representative `_t1..t5` aliases
    resolved_paths: dict[str, dict[str, str]] = picks["resolvedAssetPaths"]
    for family, lv_map in sorted(resolved_paths.items()):
        fp_fn = FOOTPRINT_BY_FAMILY_LEVEL[family]
        for lv in range(1, 11):
            rel_url = lv_map[f"lv{lv}"]
            src_glb = resolve_local_candidate_path(rel_url)
            dst_stem = f"{family}_lv{lv}"
            dst_glb = os.path.join(MODELS_DIR, f"{dst_stem}.glb")
            shutil.copy2(src_glb, dst_glb)
            models_map[dst_stem] = inspect_glb_metadata(
                dst_glb, dst_stem, "building", fp_fn(lv)
            )
            promoted_buildings += 1

        # Sync `<family>_t1..t5.glb` representative tiers for 3D UI thumbnails & legacy tier refs
        tier_to_lv = (
            {1: 1, 2: 2, 3: 5, 4: 7, 5: 10}
            if family == "farm_plot"
            else {1: 1, 2: 3, 3: 5, 4: 7, 5: 10}
        )
        for tier, lv in tier_to_lv.items():
            src_glb = os.path.join(MODELS_DIR, f"{family}_lv{lv}.glb")
            t_stem = f"{family}_t{tier}"
            t_glb = os.path.join(MODELS_DIR, f"{t_stem}.glb")
            shutil.copy2(src_glb, t_glb)
            models_map[t_stem] = inspect_glb_metadata(
                t_glb, t_stem, "building", fp_fn(lv)
            )
            promoted_tier_aliases += 1

    # 2. Promote 4/4 locked assemblies
    assemblies: dict[str, str] = picks.get("assemblies", {})
    assembly_copy_plan: list[tuple[str, str, str, list[int]]] = []

    def add_assembly_item(choice: str, stem: str, category: str, fp: list[int]) -> None:
        if choice == "before_v112":
            rel = f"/assets/candidates/before_v112/{stem}.glb"
        else:
            rel = f"/assets/candidates/wave1/{stem}_{choice}.glb"
        src = resolve_local_candidate_path(rel)
        assembly_copy_plan.append((src, stem, category, fp))

    wf_choice = assemblies.get("wood_fence", "before_v112")
    add_assembly_item(wf_choice, "wood_fence", "prop", [1, 1])
    add_assembly_item(wf_choice, "wood_fence_arm", "prop", [1, 1])
    if wf_choice != "before_v112" or os.path.exists(
        os.path.join(PROJECT_ROOT, "public/assets/candidates/before_v112/wood_gate.glb")
    ):
        add_assembly_item(wf_choice, "wood_gate", "prop", [2, 1])

    sw_choice = assemblies.get("stone_wall", "a")
    add_assembly_item(sw_choice, "stone_wall", "prop", [1, 1])
    add_assembly_item(sw_choice, "stone_wall_arm", "prop", [1, 1])
    add_assembly_item(sw_choice, "stone_gate", "prop", [2, 1])

    th_choice = assemblies.get("trimmed_hedge", "before_v112")
    add_assembly_item(th_choice, "trimmed_hedge", "prop", [1, 1])
    add_assembly_item(th_choice, "trimmed_hedge_arm", "prop", [1, 1])

    pt_choice = assemblies.get("path_tiles", "before_v112")
    add_assembly_item(pt_choice, "path_dirt", "path", [2, 2])
    add_assembly_item(pt_choice, "path_stone", "path", [2, 2])

    for src_glb, dst_stem, cat, fp in assembly_copy_plan:
        dst_glb = os.path.join(MODELS_DIR, f"{dst_stem}.glb")
        prev_cat = models_map.get(dst_stem, {}).get("category", cat)
        prev_fp = models_map.get(dst_stem, {}).get("footprint", fp)
        shutil.copy2(src_glb, dst_glb)
        models_map[dst_stem] = inspect_glb_metadata(dst_glb, dst_stem, prev_cat, prev_fp)
        promoted_assemblies += 1

    sorted_keys = sorted(models_map.keys())
    manifest["count"] = len(sorted_keys)
    manifest["list"] = [f"{k}.glb" for k in sorted_keys]
    manifest["models"] = {k: models_map[k] for k in sorted_keys}

    tmp_manifest = f"{MANIFEST_PATH}.tmp"
    with open(tmp_manifest, "w", encoding="utf-8") as f:
        json.dump(manifest, f, indent=2)
        f.write("\n")
    os.replace(tmp_manifest, MANIFEST_PATH)

    print(
        f"[Promote] Promoted {promoted_buildings} Lv.1..10 building GLBs, "
        f"{promoted_tier_aliases} _t1..t5 aliases, and {promoted_assemblies} assembly GLBs. "
        f"Manifest total = {manifest['count']} models."
    )


if __name__ == "__main__":
    main()
