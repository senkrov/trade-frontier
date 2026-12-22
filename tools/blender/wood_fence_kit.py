"""Canonical twin-rail frontier wooden fence geometry shared across:
- player-placeable `wood_fence.glb` + `wood_fence_arm.glb` (`subunit_props_obstacles.py`)
- solid outer south border fence (instanced from `wood_fence` + `wood_fence_arm`)
- wooden-fenced buildings (`wheat_farm_t2..t5`, `sheep_pasture_t1..t5`,
  `wood_storage_t2..t3`, `stone_storage_t2`)

Every wooden fence in Trade Frontier shares identical post dimensions, honey-cedar
palette, and twin horizontal split-rail heights (`0.25u` & `0.52u`) so buildings,
player fences, and the south border join seamlessly with zero height or style mismatch.
"""

from __future__ import annotations

import math

from kit import PartBuilder

# Canonical Hewn Bark-Post & Peeled Cedar Rail Frontier Fence Palette (Locked Asset #14 — Option 2A)
FENCE_POST_HEX = "#523523"       # Deep frontier bark post body (matches Cottage / Wood Storage timber)
FENCE_CAP_HEX = "#523523"        # Bark post shoulder
FENCE_CUT_HEX = "#DFBE8A"        # Sunlit pale cut end grain
FENCE_RAIL_LOW_HEX = "#AE7C47"   # Lower peeled honey-cedar pole rail
FENCE_RAIL_HIGH_HEX = "#C49257"  # Upper sunlit peeled honey-cedar pole rail
FENCE_ROPE_HEX = "#CCB588"       # Warm hemp X-lashing band A
FENCE_ROPE_ALT_HEX = "#BEA678"   # Warm hemp X-lashing band B
FENCE_STONE_PALETTE = ("#8E8D88", "#9D9A91", "#7D7F7D", "#A8A397")

# Canonical Dimensions (world units, Blender Z-up)
FENCE_POST_HEIGHT = 0.72
FENCE_POST_RADIUS_BOT = 0.068
FENCE_POST_RADIUS_TOP = 0.0585
FENCE_RAIL_LOW_Z = 0.25
FENCE_RAIL_HIGH_Z = 0.52
FENCE_RAIL_LOW_R = 0.043
FENCE_RAIL_HIGH_R = 0.046
FENCE_RAIL_LOW_H = 0.086
FENCE_RAIL_HIGH_H = 0.092
FENCE_RAIL_THICK_LOW = 0.086
FENCE_RAIL_THICK_HIGH = 0.092


def add_canonical_wood_fence_post(
    pb: PartBuilder,
    px: float,
    py: float,
    *,
    z0: float = 0.0,
    with_stones: bool = False,
    post_hex: str | None = None,
) -> None:
    """Locked Option 2A: Single-piece tapered dark-bark cedar post (`h = 0.72u`, pale cut top & X-lashed hemp ties)."""
    body_col = post_hex or FENCE_POST_HEX
    pb.add_round_log(
        (px, py, z0),
        (px, py, z0 + FENCE_POST_HEIGHT),
        FENCE_POST_RADIUS_BOT,
        "Mat_Prop_Log",
        body_col,
        FENCE_CUT_HEX,
        sides=8,
        taper=FENCE_POST_RADIUS_TOP / FENCE_POST_RADIUS_BOT,
    )
    # Crossed artisan hemp-rope lashings gripping both peeled-cedar rail joints (`0.25u` & `0.52u`)
    for rz in (FENCE_RAIL_LOW_Z, FENCE_RAIL_HIGH_Z):
        pb.add_frustum(
            (px, py, z0 + rz),
            FENCE_POST_RADIUS_BOT + 0.006,
            FENCE_POST_RADIUS_BOT + 0.006,
            0.030,
            8,
            "Mat_Prop_Rope",
            FENCE_ROPE_HEX,
            rot_deg=(11.0, 0.0, 15.0),
        )
        pb.add_frustum(
            (px, py, z0 + rz),
            FENCE_POST_RADIUS_BOT + 0.006,
            FENCE_POST_RADIUS_BOT + 0.006,
            0.030,
            8,
            "Mat_Prop_Rope",
            FENCE_ROPE_ALT_HEX,
            rot_deg=(-11.0, 0.0, -15.0),
        )


def add_canonical_wood_fence_arm(
    pb: PartBuilder,
    *,
    length: float = 0.258,
) -> None:
    """Locked Option 2A: Directional `+X` twin peeled honey-cedar round poles (`taper=1.0`, flush `y=0.0`)."""
    pb.add_round_log(
        (0.0, 0.0, FENCE_RAIL_LOW_Z),
        (length, 0.0, FENCE_RAIL_LOW_Z),
        FENCE_RAIL_LOW_R,
        "Mat_Arch_Timber",
        FENCE_RAIL_LOW_HEX,
        FENCE_CUT_HEX,
        sides=8,
        taper=1.0,
    )
    pb.add_round_log(
        (0.0, 0.0, FENCE_RAIL_HIGH_Z),
        (length, 0.0, FENCE_RAIL_HIGH_Z),
        FENCE_RAIL_HIGH_R,
        "Mat_Arch_Timber",
        FENCE_RAIL_HIGH_HEX,
        FENCE_CUT_HEX,
        sides=8,
        taper=1.0,
    )


def add_canonical_wood_fence_run(
    pb: PartBuilder,
    p0: tuple[float, float],
    p1: tuple[float, float],
    *,
    n_spans: int = 4,
    z0: float = 0.0,
    include_start: bool = True,
    include_end: bool = True,
    with_stones: bool = False,
    post_hex: str | None = None,
    rail_low_hex: str | None = None,
    rail_high_hex: str | None = None,
) -> None:
    """Continuous canonical Option 2A frontier round-log fence run matching `wood_fence` + `wood_fence_arm` 1:1."""
    x0, y0 = p0
    x1, y1 = p1
    dx, dy = x1 - x0, y1 - y0
    span_len = math.hypot(dx, dy)
    if span_len < 0.08:
        return

    for i in range(n_spans + 1):
        if i == 0 and not include_start:
            continue
        if i == n_spans and not include_end:
            continue
        t = i / n_spans
        add_canonical_wood_fence_post(
            pb,
            x0 + dx * t,
            y0 + dy * t,
            z0=z0,
            with_stones=with_stones,
            post_hex=post_hex,
        )

    # Continuous twin peeled honey-cedar round poles at exact canonical heights (`0.25u` & `0.52u`)
    pb.add_round_log(
        (x0, y0, z0 + FENCE_RAIL_LOW_Z),
        (x1, y1, z0 + FENCE_RAIL_LOW_Z),
        FENCE_RAIL_LOW_R,
        "Mat_Arch_Timber",
        rail_low_hex or FENCE_RAIL_LOW_HEX,
        FENCE_CUT_HEX,
        sides=8,
        taper=1.0,
    )
    pb.add_round_log(
        (x0, y0, z0 + FENCE_RAIL_HIGH_Z),
        (x1, y1, z0 + FENCE_RAIL_HIGH_Z),
        FENCE_RAIL_HIGH_R,
        "Mat_Arch_Timber",
        rail_high_hex or FENCE_RAIL_HIGH_HEX,
        FENCE_CUT_HEX,
        sides=8,
        taper=1.0,
    )
