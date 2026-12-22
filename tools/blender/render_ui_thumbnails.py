"""
Trade Frontier — Phase 3 Transparent Cycles 3D UI Thumbnail & Studio Review Renderer
(`tools/blender/render_ui_thumbnails.py`)

Renders transparent 256x256 -> Lanczos 128x128 `.webp` isometric UI thumbnails
into `public/assets/thumbs/<stem>.webp` for all 60 building tiers (`<type>_t1..t5`),
10 path/border/prop items, 4 clearable obstacles, 3 wild tree representatives, and
2 nature icons (`rock_slab_a`, `lily_pad`), plus `.tmp/review_p3_samples.png`.

Usage:
    blender --background --python tools/blender/render_ui_thumbnails.py
"""

from __future__ import annotations

import math
import os
import sys

sys.dont_write_bytecode = True

import bpy
from mathutils import Matrix, Vector
from PIL import Image, ImageDraw, ImageFont

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)
PROJECT_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
MODELS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "models")
THUMBS_DIR = os.path.join(PROJECT_ROOT, "public", "assets", "thumbs")
SAMPLE_SHEET_PATH = os.path.join(PROJECT_ROOT, ".tmp", "review_p3_samples.png")

BUILDING_TYPES = (
    "town_hall",
    "cottage",
    "wheat_farm",
    "farm_plot",
    "logging_camp",
    "stone_quarry",
    "wood_storage",
    "stone_storage",
    "wheat_storage",
    "granary_barn",
    "bakery",
    "sheep_pasture",
    "chicken_coop",
    "cow_pasture",
    "pig_pen",
    "sawmill",
    "stonemason",
    "windmill",
    "smokehouse",
    "dairy",
    "loom",
)

PER_LEVEL_BUILDING_FAMILIES = (
    "town_hall",
    "cottage",
    "bakery",
    "windmill",
    "sawmill",
    "farm_plot",
    "logging_camp",
    "stone_quarry",
    "stonemason",
)

PER_LEVEL_BUILDING_STEMS = tuple(
    f"{bt}_lv{lv}" for bt in PER_LEVEL_BUILDING_FAMILIES for lv in range(1, 11)
)

FARM_LEVEL_STEMS = tuple(f"farm_plot_lv{lv}" for lv in range(1, 11))

CROP_THUMB_STEMS = (
    "crop_wheat_s3",
    "crop_carrot_s3",
    "crop_corn_s3",
    "crop_potato_s3",
    "crop_cabbage_s3",
    "crop_pumpkin_s3",
)

LIVESTOCK_STEMS = (
    "wildlife_sheep",
    "livestock_chicken",
    "livestock_chick",
    "livestock_lamb",
    "livestock_cow",
    "livestock_calf",
    "livestock_pig",
    "livestock_piglet",
)

TRADE_PROP_STEMS = (
    "frontier_market_stall",
    "coastal_trade_pier",
    "trade_boat",
    "prop_fishing_bobber",
    "merchant_wagon",
)

PATH_AND_DECOR_STEMS = (
    "path_dirt",
    "path_stone",
    "wood_fence",
    "stone_wall",
    "wood_gate",
    "stone_gate",
    "stone_arch_gate",
    "trimmed_hedge",
    "wood_bench",
    "wood_torch",
    "street_lamp",
)

OBSTACLE_STEMS = (
    "obstacle_brambles",
    "obstacle_field_stone",
    "obstacle_dense_shrub",
    "obstacle_mossy_boulder",
)

NATURE_STEMS = (
    "tree_oak_mature",
    "tree_pine_mature",
    "tree_birch_mature",
    "rock_slab_a",
    "lily_pad",
)

UI_THUMB_STEMS = (
    [f"{bt}_t{t}" for bt in BUILDING_TYPES for t in range(1, 6)]
    + list(PER_LEVEL_BUILDING_STEMS)
    + list(CROP_THUMB_STEMS)
    + list(LIVESTOCK_STEMS)
    + list(TRADE_PROP_STEMS)
    + list(PATH_AND_DECOR_STEMS)
    + list(OBSTACLE_STEMS)
    + list(NATURE_STEMS)
)

V1_NEW_AND_REMADE_BUILDING_TYPES = (
    "farm_plot",
    "wood_storage",
    "stone_storage",
    "granary_barn",
    "sheep_pasture",
    "chicken_coop",
    "cow_pasture",
    "pig_pen",
    "windmill",
    "smokehouse",
    "dairy",
    "loom",
)

V1_NEW_AND_REMADE_THUMB_STEMS = (
    [f"{bt}_t{t}" for bt in V1_NEW_AND_REMADE_BUILDING_TYPES for t in range(1, 6)]
    + list(FARM_LEVEL_STEMS)
    + list(CROP_THUMB_STEMS)
    + list(LIVESTOCK_STEMS)
    + list(TRADE_PROP_STEMS)
)

BORDER_WITH_ARMS = {
    "wood_fence": "wood_fence_arm",
    "stone_wall": "stone_wall_arm",
    "trimmed_hedge": "trimmed_hedge_arm",
}

SAMPLE_ITEMS: list[tuple[str, str, float]] = [
    ("town_hall_t1", "Town Hall T1", 5.0),
    ("town_hall_t5", "Town Hall T5", 5.0),
    ("wheat_farm_t1", "Wheat Farm T1", 4.0),
    ("wheat_farm_t5", "Wheat Farm T5", 4.0),
    ("wood_storage_t3", "Wood Storage T3", 3.0),
    ("bakery_t4", "Bakery T4", 3.0),
    ("sawmill_t3", "Sawmill T3", 4.0),
    ("stonemason_t3", "Stonemason T3", 4.0),
    ("wildlife_sheep", "Articulated Sheep", 1.5),
]


def _configure_emissives() -> None:
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        bsdf = nt.nodes.get("Principled BSDF")
        if not bsdf:
            continue
        # COLOR_0.a stores packed 24-ray BVH AO, not opacity — force opaque alpha for Cycles renders
        alpha_inp = bsdf.inputs.get("Alpha")
        if alpha_inp is not None:
            for link in list(alpha_inp.links):
                nt.links.remove(link)
            alpha_inp.default_value = 1.0
        name = mat.name
        if name.startswith("Emissive_Window"):
            bsdf.inputs["Base Color"].default_value = (0.14, 0.26, 0.36, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 0.0
        elif name.startswith("Emissive_Lantern") or name.startswith("Emissive_Hearth"):
            bsdf.inputs["Base Color"].default_value = (0.95, 0.83, 0.50, 1.0)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.84, 0.46, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 0.7
        elif name.startswith("Mat_Prop_Flame"):
            bsdf.inputs["Base Color"].default_value = (1.0, 0.64, 0.18, 1.0)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.58, 0.14, 1.0)
                bsdf.inputs["Emission Strength"].default_value = 2.2


def _setup_lighting(scene: bpy.types.Scene) -> None:
    world = bpy.data.worlds.new("ThumbWorld")
    scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.16, 0.24, 0.21, 1.0)
        bg.inputs["Strength"].default_value = 0.92

    sun_data = bpy.data.lights.new("SunKey", type="SUN")
    sun_data.energy = 3.25
    sun_data.color = (1.0, 0.95, 0.85)
    sun_data.angle = math.radians(2.8)
    sun_obj = bpy.data.objects.new("SunKey", sun_data)
    sun_obj.rotation_euler = (math.radians(46.0), math.radians(12.0), math.radians(-38.0))
    scene.collection.objects.link(sun_obj)

    fill_data = bpy.data.lights.new("SkyFill", type="SUN")
    fill_data.energy = 0.52
    fill_data.color = (0.72, 0.87, 1.0)
    fill_obj = bpy.data.objects.new("SkyFill", fill_data)
    fill_obj.rotation_euler = (math.radians(60.0), 0.0, math.radians(142.0))
    scene.collection.objects.link(fill_obj)


def _apply_thumb_stock_visibility(stem: str = "") -> None:
    """Show generous resource piles (full on open-sky Stockpiles, 75% on producers) & pose Quarry hoist mid-lift."""
    is_storage = stem.endswith(("_t1", "_t2", "_t3", "_t4", "_t5")) and (
        stem.startswith(("wood_storage_", "stone_storage_", "wheat_storage_", "granary_barn_"))
    )
    primary_show = (
        ("Stock_Primary_1", "Stock_Primary_2", "Stock_Primary_3", "Stock_Primary_4")
        if is_storage
        else ("Stock_Primary_1", "Stock_Primary_2", "Stock_Primary_3")
    )
    secondary_show = (
        ("Stock_Secondary_1", "Stock_Secondary_2", "Stock_Secondary_3", "Stock_Secondary_4")
        if is_storage
        else ("Stock_Secondary_1", "Stock_Secondary_2")
    )
    for obj in list(bpy.data.objects):
        if obj.name.startswith("Stock_Primary_"):
            show = obj.name in primary_show
            obj.hide_render = not show
            obj.hide_viewport = not show
        elif obj.name.startswith("Stock_Secondary_"):
            show = obj.name in secondary_show
            obj.hide_render = not show
            obj.hide_viewport = not show
        elif obj.name.startswith(("Trough_Feed_", "Cargo_")):
            obj.hide_render = False
            obj.hide_viewport = False
        elif obj.name == "Quarry_HoistCable":
            obj.scale.z = 0.56
        elif obj.name == "Quarry_HoistRock":
            obj.location.z -= 0.56
        elif obj.name == "Quarry_WorkStone" and stem.startswith("stone_quarry_"):
            obj.hide_render = True
            obj.hide_viewport = True


def _import_stem(stem: str) -> None:
    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{stem}.glb"))
    if stem.startswith(("logging_camp_", "stone_quarry_")):
        from rim_base_plots import DF1B_LOGGING_STANDING_TREES, RM1_QUARRY_STANDING_TREES

        standing_trees = (
            DF1B_LOGGING_STANDING_TREES
            if stem.startswith("logging_camp_")
            else RM1_QUARRY_STANDING_TREES
        )
        for tid, bx, by, sc, yaw in standing_trees:
            before = set(bpy.data.objects.keys())
            bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{tid}.glb"))
            added = [bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before]
            for o in (a for a in added if a.parent is None):
                o.location = (o.location.x + bx, o.location.y + by, o.location.z - 0.05)
                o.rotation_mode = "XYZ"
                o.rotation_euler.z += yaw
                o.scale = (o.scale.x * sc, o.scale.y * sc, o.scale.z * sc)
    if stem == "stone_wall":
        # Complete sealed Pier–Bay–Pier vignette (`x = -0.50` & `x = +0.50` piers connected by 1.0u bay)
        # so the Build Drawer thumbnail shows the true Pier-Bay-Pier silhouette with ZERO open arm cut-offs!
        for o in list(bpy.data.objects):
            if o.parent is None:
                o.location.x -= 0.50
        post_path = os.path.join(MODELS_DIR, "stone_wall.glb")
        arm_path = os.path.join(MODELS_DIR, "stone_wall_arm.glb")
        before = set(bpy.data.objects.keys())
        bpy.ops.import_scene.gltf(filepath=post_path)
        for o in (bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before):
            if o.parent is None:
                o.location.x += 0.50
        for ax, rot_z, az in ((-0.50, 0.0, 0.0), (0.0, math.pi, 0.002), (0.0, 0.0, 0.002), (0.50, math.pi, 0.0)):
            before = set(bpy.data.objects.keys())
            bpy.ops.import_scene.gltf(filepath=arm_path)
            for o in (bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before):
                if o.parent is None:
                    o.location = (o.location.x + ax, o.location.y, o.location.z + az)
                    o.rotation_mode = "XYZ"
                    o.rotation_euler.z += rot_z
    elif stem == "trimmed_hedge":
        # Complete sealed 2-tile full-bounds smooth boxwood hedge vignette (`x = -0.25` & `+0.25` posts + inward arms)
        # so the Build Drawer icon shows the crisp seamless meshed hedge look with ZERO open arm end cuts!
        for o in list(bpy.data.objects):
            if o.parent is None:
                o.location.x -= 0.25
        post_path = os.path.join(MODELS_DIR, "trimmed_hedge.glb")
        arm_path = os.path.join(MODELS_DIR, "trimmed_hedge_arm.glb")
        before = set(bpy.data.objects.keys())
        bpy.ops.import_scene.gltf(filepath=post_path)
        for o in (bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before):
            if o.parent is None:
                o.location.x += 0.25
        for ax, rot_z, az in ((-0.25, 0.0, 0.0005), (0.25, math.pi, 0.0010)):
            before = set(bpy.data.objects.keys())
            bpy.ops.import_scene.gltf(filepath=arm_path)
            for o in (bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before):
                if o.parent is None:
                    o.location = (o.location.x + ax, o.location.y, o.location.z + az)
                    o.rotation_mode = "XYZ"
                    o.rotation_euler.z += rot_z
    elif stem in BORDER_WITH_ARMS:
        arm_path = os.path.join(MODELS_DIR, f"{BORDER_WITH_ARMS[stem]}.glb")
        for rot_z in (0.0, math.pi):
            before = set(bpy.data.objects.keys())
            bpy.ops.import_scene.gltf(filepath=arm_path)
            added = [bpy.data.objects[k] for k in bpy.data.objects.keys() if k not in before]
            top_added = [o for o in added if o.parent is None]
            for o in top_added:
                o.rotation_mode = "XYZ"
                o.rotation_euler.z += rot_z


def _fit_iso_camera(scene: bpy.types.Scene, azimuth_deg: float = 45.0, pad: float = 1.15) -> None:
    pitch = math.radians(35.2643897)
    az = math.radians(azimuth_deg)
    dist = 24.0
    horiz = dist * math.cos(pitch)
    cam_pos_dir = Vector((
        math.sin(az) * horiz,
        -math.cos(az) * horiz,
        dist * math.sin(pitch),
    ))

    # Build camera basis vectors from temporary origin target
    view_dir = (-cam_pos_dir).normalized()
    world_up = Vector((0.0, 0.0, 1.0))
    right = view_dir.cross(world_up).normalized()
    cam_up = right.cross(view_dir).normalized()

    pts: list[Vector] = []
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        mw = obj.matrix_world
        for corner in obj.bound_box:
            pts.append(mw @ Vector(corner))

    if not pts:
        pts = [Vector((-0.5, -0.5, 0.0)), Vector((0.5, 0.5, 1.0))]

    min_r = min(p.dot(right) for p in pts)
    max_r = max(p.dot(right) for p in pts)
    min_u = min(p.dot(cam_up) for p in pts)
    max_u = max(p.dot(cam_up) for p in pts)

    span_r = max(0.35, max_r - min_r)
    span_u = max(0.35, max_u - min_u)
    ortho_scale = max(span_r, span_u) * pad

    center_r = 0.5 * (min_r + max_r)
    center_u = 0.5 * (min_u + max_u)
    center_d = sum(p.dot(view_dir) for p in pts) / len(pts)
    target = right * center_r + cam_up * center_u + view_dir * center_d

    cam_data = bpy.data.cameras.new("IsoThumbCam")
    cam_data.type = "ORTHO"
    cam_data.ortho_scale = ortho_scale
    cam_obj = bpy.data.objects.new("IsoThumbCam", cam_data)
    cam_obj.location = target - view_dir * dist
    cam_obj.rotation_euler = view_dir.to_track_quat("-Z", "Y").to_euler()
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj


def _render_transparent_thumb(stem: str, tmp_png: str, out_webp: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 16
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 2
    scene.cycles.diffuse_bounces = 1
    scene.cycles.glossy_bounces = 0
    scene.render.resolution_x = 256
    scene.render.resolution_y = 256
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "Standard"

    _import_stem(stem)
    _apply_thumb_stock_visibility(stem)
    _configure_emissives()
    bpy.context.view_layer.update()
    _setup_lighting(scene)
    _fit_iso_camera(scene, azimuth_deg=45.0, pad=1.14)

    scene.render.filepath = tmp_png
    bpy.ops.render.render(write_still=True)

    with Image.open(tmp_png) as im:
        rgba = im.convert("RGBA").resize((128, 128), Image.Resampling.LANCZOS)
        rgba.save(out_webp, "WEBP", quality=90, method=4)


def _render_studio_sample(stem: str, footprint: float, out_png: str) -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.cycles.max_bounces = 3
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 0
    scene.render.resolution_x = 384
    scene.render.resolution_y = 384
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = False
    scene.render.image_settings.file_format = "PNG"
    scene.view_settings.view_transform = "Standard"

    bpy.ops.import_scene.gltf(filepath=os.path.join(MODELS_DIR, f"{stem}.glb"))
    _apply_thumb_stock_visibility(stem)
    _configure_emissives()
    bpy.context.view_layer.update()

    # Meadow plinth + subtle plot rim
    bpy.ops.mesh.primitive_cylinder_add(
        vertices=40, radius=footprint * 0.88, depth=0.14, location=(0.0, 0.0, -0.072)
    )
    disc = bpy.context.active_object
    gmat = bpy.data.materials.new("MeadowStudio")
    gmat.use_nodes = True
    bsdf = gmat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.11, 0.37, 0.09, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.96
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.0
    disc.data.materials.append(gmat)

    _setup_lighting(scene)
    bpy.context.view_layer.update()
    _fit_iso_camera(scene, azimuth_deg=45.0, pad=1.08)

    scene.render.filepath = out_png
    bpy.ops.render.render(write_still=True)


def _write_webp_proof_sheet(stems: list[str], out_png: str) -> None:
    """Composites rendered transparent 128x128 `.webp` thumbnails onto a storybook UI card proof grid."""
    os.makedirs(os.path.dirname(out_png), exist_ok=True)
    cols = 10
    rows = max(1, math.ceil(len(stems) / cols))
    cell_w, cell_h = 148, 154
    header_h = 44
    sheet = Image.new("RGB", (cols * cell_w, header_h + rows * cell_h), (24, 29, 27))
    draw = ImageDraw.Draw(sheet)
    title_font = None
    label_font = None
    for fpath in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if os.path.exists(fpath):
            try:
                title_font = ImageFont.truetype(fpath, 15)
                label_font = ImageFont.truetype(fpath, 10)
                break
            except Exception:
                pass
    draw.rectangle([0, 0, sheet.size[0], header_h], fill=(32, 39, 36))
    draw.text(
        (14, 13),
        f"Trade Frontier v1.0 - Transparent 128x128 WebP UI Thumbnails ({len(stems)} New & Remade Icons)",
        fill=(242, 224, 174),
        font=title_font,
    )
    for idx, stem in enumerate(stems):
        c, r = idx % cols, idx // cols
        ox, oy = c * cell_w, header_h + r * cell_h
        draw.rounded_rectangle([ox + 6, oy + 4, ox + cell_w - 6, oy + 132], radius=10, fill=(38, 46, 42), outline=(62, 74, 67))
        webp_path = os.path.join(THUMBS_DIR, f"{stem}.webp")
        if os.path.isfile(webp_path):
            with Image.open(webp_path) as im:
                rgba = im.convert("RGBA")
                sheet.paste(rgba, (ox + 10, oy + 4), rgba)
        short = stem.replace("livestock_", "ls_").replace("frontier_", "").replace("coastal_", "").replace("prop_", "")
        draw.text((ox + 8, oy + 136), short[:21], fill=(216, 210, 194), font=label_font)
    sheet.save(out_png)
    print(f"[Thumbnails] Saved WebP proof sheet: {out_png} ({sheet.size[0]}x{sheet.size[1]})")


def main() -> None:
    only_stems: list[str] = []
    v1_mode = "--v1-new-and-remade" in sys.argv
    if "--only" in sys.argv:
        i = sys.argv.index("--only")
        only_stems = [a for a in sys.argv[i + 1 :] if not a.startswith("-")]
    elif v1_mode:
        only_stems = list(V1_NEW_AND_REMADE_THUMB_STEMS)

    os.makedirs(THUMBS_DIR, exist_ok=True)
    os.makedirs(os.path.dirname(SAMPLE_SHEET_PATH), exist_ok=True)
    tmp_png = os.path.join(os.path.dirname(SAMPLE_SHEET_PATH), f"_thumb_tmp_{os.getpid()}.png")

    if not only_stems:
        expected = {f"{s}.webp" for s in UI_THUMB_STEMS}
        for fname in os.listdir(THUMBS_DIR):
            if fname.endswith(".webp") and fname not in expected:
                os.remove(os.path.join(THUMBS_DIR, fname))

    target_stems = only_stems if only_stems else UI_THUMB_STEMS
    total = len(target_stems)
    print(f"[Thumbnails] Rendering {total} transparent 128x128 WebP icons into {THUMBS_DIR} ...")
    for idx, stem in enumerate(target_stems, start=1):
        out_webp = os.path.join(THUMBS_DIR, f"{stem}.webp")
        _render_transparent_thumb(stem, tmp_png, out_webp)
        if idx % 15 == 0 or idx == total:
            print(f"[Thumbnails] {idx}/{total}: {stem}.webp")

    if os.path.exists(tmp_png):
        os.remove(tmp_png)

    if v1_mode:
        proof_path = os.path.join(PROJECT_ROOT, ".tmp", "review_batch5", "batch5_ui_thumbs_proof.png")
        _write_webp_proof_sheet(target_stems, proof_path)

    if only_stems:
        return

    # Render 3x3 visual sample contact sheet
    tile_w = 384
    label_h = 30
    header_h = 44
    sheet = Image.new("RGB", (tile_w * 3, header_h + (tile_w + label_h) * 3), (20, 26, 24))
    draw = ImageDraw.Draw(sheet)
    font = None
    for fpath in (
        "/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf",
        "/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf",
    ):
        if os.path.exists(fpath):
            try:
                font = ImageFont.truetype(fpath, 14)
                break
            except Exception:
                pass
    draw.rectangle([0, 0, sheet.size[0], header_h], fill=(28, 36, 33))
    draw.text((14, 13), "Trade Frontier v0.4.0 Phase 3 - 5-Tier & Wildlife Samples", fill=(242, 224, 174), font=font)

    sample_tmp = os.path.join(os.path.dirname(SAMPLE_SHEET_PATH), "_sample_tmp.png")
    for idx, (stem, label, fp) in enumerate(SAMPLE_ITEMS):
        _render_studio_sample(stem, fp, sample_tmp)
        with Image.open(sample_tmp) as im:
            tile = im.convert("RGB")
        col = idx % 3
        row = idx // 3
        ox = col * tile_w
        oy = header_h + row * (tile_w + label_h)
        sheet.paste(tile, (ox, oy))
        draw.rectangle([ox, oy + tile_w, ox + tile_w, oy + tile_w + label_h], fill=(24, 30, 28))
        draw.text((ox + 12, oy + tile_w + 7), label, fill=(224, 218, 200), font=font)
    if os.path.exists(sample_tmp):
        os.remove(sample_tmp)
    sheet.save(SAMPLE_SHEET_PATH)
    print(f"[Thumbnails] Saved sample sheet: {SAMPLE_SHEET_PATH} ({sheet.size[0]}x{sheet.size[1]})")


if __name__ == "__main__":
    main()
