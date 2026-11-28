"""
Clothe AI — Smart Anatomical UV Rectifier & Seamless Cloth Texture-Prep (Pillow + NumPy only).

Solves the classic flatlay-to-3D artifacts:
  1. NO barcode margin streaks: extracts a seamless mirror-tiled real interior fabric swatch
     from the garment's pure cloth area instead of nearest-neighbor edge smearing.
  2. NO ghost collar hole on chest: detects the flatlay front neckline rib and starts the
     torso UV cleanly in solid cloth.
  3. Row-wise anatomical cloth rectification: maps only solid interior torso cloth (or
     A-line skirt cloth / separated left+right trouser legs) edge-to-edge into each 512x512
     Front/Back UV panel so shoulders, ribcages, and seams wrap with 100% real fabric.
  4. Soft tactile Sobel + luminance micro-relief bump map for realistic studio IBL response.
"""

from __future__ import annotations

from typing import Any

import numpy as np
from PIL import Image, ImageFilter

from .segmentation import decode_data_url, encode_webp_or_png_data_url


def _tight_crop_rgba(img: Image.Image, alpha_threshold: int = 24) -> Image.Image:
    rgba = img.convert("RGBA")
    arr = np.array(rgba)
    mask = arr[:, :, 3] > alpha_threshold
    if not np.any(mask):
        return rgba
    ys, xs = np.where(mask)
    y0, y1 = int(ys.min()), int(ys.max())
    x0, x1 = int(xs.min()), int(xs.max())
    if (x1 - x0) < 8 or (y1 - y0) < 8:
        return rgba
    return rgba.crop((x0, y0, x1 + 1, y1 + 1))


def _row_runs(row_mask: np.ndarray, min_len: int) -> list[tuple[int, int]]:
    runs: list[tuple[int, int]] = []
    in_run = False
    start = 0
    w = len(row_mask)
    for x in range(w):
        if row_mask[x]:
            if not in_run:
                in_run = True
                start = x
        elif in_run:
            if x - start >= min_len:
                runs.append((start, x - 1))
            in_run = False
    if in_run and w - start >= min_len:
        runs.append((start, w - 1))
    return runs


def _extract_seamless_fabric_swatch(
    rgb: np.ndarray,
    alpha: np.ndarray,
    tx0: int,
    tx1: int,
    y0: int,
    y1: int,
    out_size: int = 256,
    back_rgb: np.ndarray | None = None,
    back_alpha: np.ndarray | None = None,
) -> tuple[np.ndarray, tuple[int, int, int]]:
    """
    Extracts a 100% seamless, PRINT-FREE base-cloth swatch for sleeves, shoulders, and collar rib.
    Prioritizes:
      1. Actual sleeve regions (outside torso [tx0, tx1]) & uploaded Back photo (if unprinted)
      2. Clean low-variance unprinted cloth patches (strictly rejecting high-contrast graphic prints)
      3. Real-grain base-cloth synthesis strictly from verified inlier cloth pixels (never leaking white prints!)
    """
    h, w, _ = rgb.shape
    solid = alpha >= 235
    fg_pixels = rgb[solid]
    if len(fg_pixels) == 0:
        med = np.array([42, 42, 46], dtype=np.uint8)
        return np.tile(med[None, None, :], (out_size, out_size, 1)), (42, 42, 46)

    # Prefer sleeve pixels to anchor true unprinted base-cloth tone when sleeves exist
    sleeve_left = solid[: int(h * 0.72), : max(1, tx0 - 4)]
    sleeve_right = solid[: int(h * 0.72), min(w - 1, tx1 + 4) :]
    sleeve_samples: list[np.ndarray] = []
    if np.any(sleeve_left):
        sleeve_samples.append(rgb[: int(h * 0.72), : max(1, tx0 - 4)][sleeve_left])
    if np.any(sleeve_right):
        sleeve_samples.append(rgb[: int(h * 0.72), min(w - 1, tx1 + 4) :][sleeve_right])
    sleeve_pix = np.concatenate(sleeve_samples, axis=0) if sleeve_samples else np.empty((0, 3), dtype=np.float32)

    med_f = np.median(sleeve_pix, axis=0) if len(sleeve_pix) >= 80 else np.median(fg_pixels, axis=0)
    dom_rgb = (int(med_f[0]), int(med_f[1]), int(med_f[2]))

    def find_clean_patch(src_rgb: np.ndarray, src_solid: np.ndarray, rx0: int, rx1: int, ry0: int, ry1: int, min_p: int = 20) -> tuple[np.ndarray | None, float]:
        rw = max(1, rx1 - rx0)
        rh = max(1, ry1 - ry0)
        primary_sz = max(min_p, min(72, int(min(rw, rh) * 0.35)))
        sizes = [primary_sz] if primary_sz <= min_p + 2 else [primary_sz, min_p]
        for p_sz in sizes:
            if rw < p_sz or rh < p_sz:
                continue
            best_p: np.ndarray | None = None
            best_sc = float("inf")
            grid_n = 6 if p_sz == primary_sz else 8
            for cy in np.linspace(ry0, max(ry0, ry1 - p_sz), grid_n).astype(int):
                for cx in np.linspace(rx0, max(rx0, rx1 - p_sz), grid_n).astype(int):
                    sub_a = src_solid[cy : cy + p_sz, cx : cx + p_sz]
                    if sub_a.shape != (p_sz, p_sz) or float(np.mean(sub_a)) < 0.99:
                        continue
                    sub_rgb = src_rgb[cy : cy + p_sz, cx : cx + p_sz].astype(np.float32)
                    diffs = np.linalg.norm(sub_rgb - med_f[None, None, :], axis=2)
                    p95_dev = float(np.percentile(diffs, 95))
                    macro_std = float(np.std(sub_rgb))
                    # Strictly reject any patch containing graphic/print/logo pixels!
                    if macro_std > 14.0 or p95_dev > 34.0:
                        continue
                    mean_dev = float(np.linalg.norm(np.mean(sub_rgb, axis=(0, 1)) - med_f))
                    sc = macro_std + p95_dev * 0.6 + mean_dev * 0.8
                    if sc < best_sc:
                        best_sc = sc
                        best_p = sub_rgb
            if best_p is not None:
                return best_p, best_sc
        return None, float("inf")

    candidates: list[tuple[np.ndarray, float]] = []

    # Priority 1: Uploaded Back cutout (almost always clean solid cloth on graphic tees!)
    if back_rgb is not None and back_alpha is not None:
        bh, bw, _ = back_rgb.shape
        b_solid = back_alpha >= 235
        bp, bsc = find_clean_patch(back_rgb, b_solid, int(bw * 0.18), int(bw * 0.82), int(bh * 0.18), int(bh * 0.84))
        if bp is not None:
            candidates.append((bp, bsc * 0.75))

    # Priority 2: Left & Right real sleeve regions on the front cutout
    lp, lsc = find_clean_patch(rgb, solid, 0, max(1, tx0 - 2), 0, int(h * 0.72), min_p=18)
    if lp is not None:
        candidates.append((lp, lsc * 0.80))
    rp, rsc = find_clean_patch(rgb, solid, min(w - 1, tx1 + 2), w, 0, int(h * 0.72), min_p=18)
    if rp is not None:
        candidates.append((rp, rsc * 0.80))

    # Priority 3: Unprinted margins & interior of front torso (strictly rejecting graphic ink)
    fp, fsc = find_clean_patch(rgb, solid, tx0, tx1, y0, y1, min_p=24)
    if fp is not None:
        candidates.append((fp, fsc))

    best_patch: np.ndarray | None = None
    if candidates:
        candidates.sort(key=lambda kv: kv[1])
        best_patch = candidates[0][0]

    if best_patch is None:
        # Synthesize realistic micro-grain woven cloth strictly from verified unprinted inlier pixels
        pool = sleeve_pix if len(sleeve_pix) >= 80 else fg_pixels
        inlier_mask = np.linalg.norm(pool - med_f[None, :], axis=1) <= 28.0
        clean_pix = pool[inlier_mask] if np.any(inlier_mask) else pool
        cloth_mean = np.median(clean_pix, axis=0)
        cloth_std = float(np.clip(np.std(clean_pix), 1.8, 6.5))
        rng = np.random.default_rng(17)
        grain = rng.normal(0.0, cloth_std * 0.55, (64, 64, 1))
        # Subtle fine jersey weave micro-striation
        weave_y = (np.sin(np.arange(64)[:, None] * 1.4) * 1.2)[:, :, None]
        weave_x = (np.sin(np.arange(64)[None, :] * 1.4) * 0.8)[:, :, None]
        best_patch = np.clip(cloth_mean[None, None, :] + grain + weave_y + weave_x, 0, 255).astype(np.float32)

    # 2x2 mirror tile guarantees zero visible tile boundaries on sleeves, shoulders, and collar
    half = out_size // 2
    p_img = Image.fromarray(np.clip(best_patch, 0, 255).astype(np.uint8), mode="RGB").resize(
        (half, half), Image.Resampling.BICUBIC
    )
    p = np.array(p_img, dtype=np.uint8)
    top = np.concatenate([p, p[:, ::-1, :]], axis=1)
    bot = top[::-1, :, :]
    swatch = np.concatenate([top, bot], axis=0)
    return swatch, dom_rgb


def _sample_sleeve_hex(rgb: np.ndarray, alpha: np.ndarray, tx0: int, tx1: int, dom_rgb: tuple[int, int, int]) -> tuple[int, int, int]:
    h, w, _ = rgb.shape
    solid = alpha >= 230
    left_mask = solid[: int(h * 0.72), : max(1, tx0 - 4)]
    right_mask = solid[: int(h * 0.72), min(w - 1, tx1 + 4) :]
    samples = []
    if np.any(left_mask):
        samples.append(rgb[: int(h * 0.72), : max(1, tx0 - 4)][left_mask])
    if np.any(right_mask):
        samples.append(rgb[: int(h * 0.72), min(w - 1, tx1 + 4) :][right_mask])
    if not samples:
        return dom_rgb
    all_s = np.concatenate(samples, axis=0)
    if len(all_s) < 40:
        return dom_rgb
    med = np.median(all_s, axis=0)
    return (int(med[0]), int(med[1]), int(med[2]))


def _resample_row_segment(row_rgb: np.ndarray, x0: int, x1: int, out_w: int) -> np.ndarray:
    xs = np.linspace(float(x0), float(max(x0, x1)), out_w)
    xi0 = np.floor(xs).astype(np.int32)
    xi1 = np.minimum(row_rgb.shape[0] - 1, xi0 + 1)
    frac = (xs - xi0)[:, None]
    return row_rgb[xi0] * (1.0 - frac) + row_rgb[xi1] * frac


def _rectify_garment_panel(
    img: Image.Image,
    panel_size: int,
    is_back_view: bool = False,
    aux_back_img: Image.Image | None = None,
) -> tuple[np.ndarray, np.ndarray, tuple[int, int, int], tuple[int, int, int]]:
    """
    Rectifies a flatlay cutout into a clean, edge-to-edge solid cloth UV panel (panel_size x panel_size):
      - Tops/Outerwear: isolates pure central torso [tx0, tx1], clears the flatlay hollow collar dip,
        and resamples solid interior cloth edge-to-edge (zero armpit holes, zero barcode streaks).
      - Trousers/Jeans: rectifies pelvis at top and each leg cleanly into left/right halves (zero leg-gap streaks).
      - Skirts: rectifies each horizontal A-line row edge-to-edge.
    """
    cropped = _tight_crop_rgba(img)
    arr = np.array(cropped.convert("RGBA"))
    h, w, _ = arr.shape
    rgb = arr[:, :, :3].astype(np.float32)
    alpha = arr[:, :, 3]
    solid = alpha >= 190
    min_run = max(3, int(w * 0.04))

    # Inspect anatomy: leg gap (trousers) vs central torso width (tops/outerwear)
    mid_runs_left: list[int] = []
    mid_runs_right: list[int] = []
    leg_gap_hits = 0
    leg_gap_total = 0
    crotch_y = int(h * 0.36)

    for y in range(int(h * 0.45), int(h * 0.88)):
        runs = _row_runs(solid[y], min_run)
        if not runs:
            continue
        leg_gap_total += 1
        if len(runs) >= 2 and (runs[-1][0] - runs[0][1]) >= max(4, int(w * 0.04)):
            leg_gap_hits += 1
        central = min(runs, key=lambda ab: abs((ab[0] + ab[1]) * 0.5 - w * 0.5))
        mid_runs_left.append(central[0])
        mid_runs_right.append(central[1])

    is_trousers = (leg_gap_hits / max(1, leg_gap_total)) >= 0.35 and (h / max(1, w)) >= 1.0

    if is_trousers:
        tx0, tx1 = 0, w - 1
        # Find exact crotch row where single pelvis splits into two legs
        for y in range(int(h * 0.22), int(h * 0.60)):
            runs = _row_runs(solid[y], min_run)
            if len(runs) >= 2 and (runs[-1][0] - runs[0][1]) >= max(3, int(w * 0.03)):
                crotch_y = y
                break
        y_start = max(0, int(h * 0.02))
        y_end = max(y_start + 8, h - max(2, int(h * 0.02)))
    else:
        if mid_runs_left:
            raw_tx0 = int(np.median(mid_runs_left))
            raw_tx1 = int(np.median(mid_runs_right))
        else:
            raw_tx0, raw_tx1 = int(w * 0.15), int(w * 0.85)
        tw = max(16, raw_tx1 - raw_tx0)
        # Inset ~3% inside torso border to guarantee zero cutout halo on side seams
        inset_x = max(2, int(round(tw * 0.035)))
        tx0 = max(0, min(w - 8, raw_tx0 + inset_x))
        tx1 = max(tx0 + 8, min(w - 1, raw_tx1 - inset_x))

        # Detect bottom of the front collar opening / inside-back-neck / neck-tag zone
        # so hollow neck cutouts never print onto the 3D mannequin's upper chest.
        cx = (tx0 + tx1) // 2
        center_half = max(3, int((tx1 - tx0) * 0.14))
        sl = slice(max(0, cx - center_half), min(w, cx + center_half))

        # Reference true chest/torso cloth median color from lower-mid torso
        ref_region = rgb[int(h * 0.36) : int(h * 0.80), tx0 : tx1 + 1]
        ref_mask = solid[int(h * 0.36) : int(h * 0.80), tx0 : tx1 + 1]
        torso_med = np.median(ref_region[ref_mask], axis=0) if np.any(ref_mask) else np.array([64.0, 64.0, 64.0])

        first_center_y = 0
        for y in range(0, int(h * 0.35)):
            if float(np.mean(solid[y, sl])) > 0.85:
                first_center_y = y
                break

        if not is_back_view:
            lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]
            search_end = min(h - 3, max(first_center_y + 8, int(h * 0.19)))
            grads: list[tuple[int, float]] = []
            last_collar_anomaly = first_center_y

            for y in range(first_center_y, search_end):
                row_a = float(np.mean(solid[y, sl]))
                row_col_diff = float(np.linalg.norm(np.mean(rgb[y, sl], axis=0) - torso_med))
                if row_a < 0.90 or row_col_diff > 28.0:
                    last_collar_anomaly = y
                if y >= first_center_y + 1:
                    g = float(np.mean(np.abs(lum[y + 1, sl] - lum[y - 1, sl])))
                    grads.append((y, g))

            # Also clear past the DEEPEST strong horizontal collar-rib edge inside the top neck zone
            max_g = max((g for _, g in grads), default=0.0)
            last_strong_edge = first_center_y
            if max_g >= 10.0:
                edge_thresh = max(10.0, max_g * 0.55)
                for y, g in grads:
                    if g >= edge_thresh:
                        last_strong_edge = y

            collar_bottom = max(last_collar_anomaly, last_strong_edge)
            y_start = min(int(h * 0.22), max(first_center_y + int(h * 0.03), collar_bottom + max(4, int(h * 0.025))))
        else:
            y_start = min(int(h * 0.10), first_center_y + max(2, int(h * 0.03)))

        y_end = max(y_start + 16, h - max(2, int(h * 0.025)))

    b_rgb_arr: np.ndarray | None = None
    b_alpha_arr: np.ndarray | None = None
    if aux_back_img is not None:
        try:
            b_arr = np.array(_tight_crop_rgba(aux_back_img).convert("RGBA"))
            b_rgb_arr = b_arr[:, :, :3].astype(np.float32)
            b_alpha_arr = b_arr[:, :, 3]
        except Exception:
            b_rgb_arr = None
            b_alpha_arr = None

    swatch_rgb, dom_rgb = _extract_seamless_fabric_swatch(
        rgb, alpha, tx0, tx1, y_start, y_end, out_size=256, back_rgb=b_rgb_arr, back_alpha=b_alpha_arr
    )
    sleeve_rgb = _sample_sleeve_hex(rgb, alpha, tx0, tx1, dom_rgb)

    # Tile seamless fabric swatch across panel_size x panel_size as clean fallback canvas (zero streaks!)
    reps = (panel_size + swatch_rgb.shape[0] - 1) // swatch_rgb.shape[0]
    fallback_canvas = np.tile(swatch_rgb, (reps, reps, 1))[:panel_size, :panel_size, :].astype(np.float32)

    out_panel = fallback_canvas.copy()
    span_y = max(1, y_end - y_start)
    half_w = panel_size // 2

    for oy in range(panel_size):
        sy = min(h - 1, max(0, int(round(y_start + (oy / max(1, panel_size - 1)) * span_y))))
        row_rgb = rgb[sy]
        row_solid = solid[sy]

        if is_trousers:
            runs = _row_runs(row_solid, min_run)
            if sy >= crotch_y and len(runs) >= 2:
                lx0, lx1 = runs[0]
                rx0, rx1 = runs[-1]
                li = max(1, int((lx1 - lx0) * 0.04))
                ri = max(1, int((rx1 - rx0) * 0.04))
                if lx1 - lx0 > li * 2 + 2:
                    out_panel[oy, :half_w] = _resample_row_segment(row_rgb, lx0 + li, lx1 - li, half_w)
                if rx1 - rx0 > ri * 2 + 2:
                    out_panel[oy, half_w:] = _resample_row_segment(row_rgb, rx0 + ri, rx1 - ri, panel_size - half_w)
            elif runs:
                x0, x1 = runs[0][0], runs[-1][1]
                ins = max(2, int((x1 - x0) * 0.03))
                if x1 - x0 > ins * 2 + 4:
                    out_panel[oy] = _resample_row_segment(row_rgb, x0 + ins, x1 - ins, panel_size)
        else:
            # Restrict strictly to central torso band [tx0, tx1]
            sub_solid = row_solid[tx0 : tx1 + 1]
            xs_valid = np.where(sub_solid)[0]
            if len(xs_valid) >= max(8, int((tx1 - tx0) * 0.45)):
                lx = tx0 + int(xs_valid[0])
                rx = tx0 + int(xs_valid[-1])
                # Blend any small internal holes inside [lx, rx] cleanly with fallback fabric
                resampled = _resample_row_segment(row_rgb, lx, rx, panel_size)
                row_a = _resample_row_segment(alpha[sy, :, None].astype(np.float32) / 255.0, lx, rx, panel_size)
                # Keep sharp cloth where opaque, smooth fabric swatch where transparent
                w_fg = np.clip((row_a - 0.55) / 0.40, 0.0, 1.0)
                out_panel[oy] = resampled * w_fg + fallback_canvas[oy] * (1.0 - w_fg)

    return np.clip(out_panel, 0, 255).astype(np.uint8), swatch_rgb, dom_rgb, sleeve_rgb


def _synthesize_back_from_front(front_rgb: np.ndarray, swatch_rgb: np.ndarray) -> np.ndarray:
    """
    When only a Front photo was uploaded, synthesize a clean matching Back UV panel
    that preserves the garment's real drape shading and fabric weave while softening
    front-only prints/buttons gently.
    """
    mirrored = np.ascontiguousarray(front_rgb[:, ::-1, :]).astype(np.float32)
    h, w, _ = mirrored.shape
    reps_y = (h + swatch_rgb.shape[0] - 1) // swatch_rgb.shape[0]
    reps_x = (w + swatch_rgb.shape[1] - 1) // swatch_rgb.shape[1]
    tiled = np.tile(swatch_rgb, (reps_y, reps_x, 1))[:h, :w, :].astype(np.float32)

    # Preserve soft macro drape shading from mirrored front + crisp real fabric grain from swatch
    soft_front = np.array(
        Image.fromarray(mirrored.astype(np.uint8), mode="RGB").filter(ImageFilter.BoxBlur(6)),
        dtype=np.float32,
    )
    blended = mirrored * 0.52 + soft_front * 0.22 + tiled * 0.26
    return np.clip(blended, 0, 255).astype(np.uint8)


def generate_sobel_bump_map(atlas_rgb: np.ndarray, strength: float = 0.72) -> Image.Image:
    """
    Derives a gentle tactile cloth height/bump map (L mode) from the real garment texture
    via local luminance micro-relief + Sobel gradient (pure NumPy + Pillow).
    """
    rgb = atlas_rgb.astype(np.float32)
    lum = 0.299 * rgb[:, :, 0] + 0.587 * rgb[:, :, 1] + 0.114 * rgb[:, :, 2]

    lum_img = Image.fromarray(np.clip(lum, 0, 255).astype(np.uint8), mode="L")
    smooth = np.array(lum_img.filter(ImageFilter.BoxBlur(5)), dtype=np.float32)
    highpass = lum - smooth

    p = np.pad(lum, ((1, 1), (1, 1)), mode="edge")
    gx = (
        -1.0 * p[:-2, :-2] + 1.0 * p[:-2, 2:]
        - 2.0 * p[1:-1, :-2] + 2.0 * p[1:-1, 2:]
        - 1.0 * p[2:, :-2] + 1.0 * p[2:, 2:]
    )
    gy = (
        -1.0 * p[:-2, :-2] - 2.0 * p[:-2, 1:-1] - 1.0 * p[:-2, 2:]
        + 1.0 * p[2:, :-2] + 2.0 * p[2:, 1:-1] + 1.0 * p[2:, 2:]
    )
    sobel_mag = np.sqrt(gx * gx + gy * gy) * 0.25

    hp_std = float(np.std(highpass)) + 1e-4
    hp_norm = np.clip(highpass / max(14.0, hp_std * 2.5), -1.0, 1.0)
    sb_norm = np.clip(
        (sobel_mag - float(np.mean(sobel_mag))) / max(22.0, float(np.std(sobel_mag)) * 2.8 + 1e-4),
        -1.0,
        1.0,
    )

    bump = 128.0 + (hp_norm * 58.0 + sb_norm * 20.0) * strength
    return Image.fromarray(np.clip(bump, 24, 232).astype(np.uint8), mode="L")


def _tint_swatch(swatch_rgb: np.ndarray, src_dom: tuple[int, int, int], dst_dom: tuple[int, int, int]) -> np.ndarray:
    arr = swatch_rgb.astype(np.float32)
    cur_mean = np.mean(arr, axis=(0, 1))
    target = np.array(dst_dom, dtype=np.float32)
    delta = target - cur_mean
    if float(np.sum(np.abs(delta))) < 4.0:
        return swatch_rgb
    # Gently match swatch mean tone to the real sleeve cloth so shoulder/sleeve seams blend seamlessly
    return np.clip(arr + delta[None, None, :] * 0.92, 0, 255).astype(np.uint8)


def prepare_garment_textures(
    front_data_url: str,
    back_data_url: str | None = None,
    max_size: int = 1024,
    prefer_webp: bool = True,
) -> dict[str, Any]:
    """
    Bakes a v2 streak-free rectified Front + Back UV texture atlas (1024x512),
    a seamless interior fabric swatch (for sleeves, collars, cuffs & trims),
    and corresponding tactile Sobel/luminance bump maps.
    """
    panel_size = max(256, min(512, int(max_size) // 2))
    front_img = decode_data_url(front_data_url)

    back_img: Image.Image | None = None
    has_back = bool(back_data_url and back_data_url.strip())
    if has_back and back_data_url:
        try:
            back_img = decode_data_url(back_data_url)
        except Exception:
            back_img = None
            has_back = False

    front_panel, swatch_rgb, dom_rgb, sleeve_rgb = _rectify_garment_panel(
        front_img, panel_size, is_back_view=False, aux_back_img=back_img
    )

    if has_back and back_img is not None:
        try:
            back_panel, _, _, _ = _rectify_garment_panel(back_img, panel_size, is_back_view=True)
        except Exception:
            back_panel = _synthesize_back_from_front(front_panel, swatch_rgb)
            has_back = False
    else:
        back_panel = _synthesize_back_from_front(front_panel, swatch_rgb)

    atlas_rgb = np.concatenate([front_panel, back_panel], axis=1)
    atlas_img = Image.fromarray(atlas_rgb, mode="RGB")
    bump_img = generate_sobel_bump_map(atlas_rgb, strength=0.72)

    sleeve_swatch_rgb = _tint_swatch(swatch_rgb, dom_rgb, sleeve_rgb)
    swatch_img = Image.fromarray(sleeve_swatch_rgb, mode="RGB")
    swatch_bump_img = generate_sobel_bump_map(sleeve_swatch_rgb, strength=0.62)

    r, g, b = dom_rgb
    sr, sg, sb = sleeve_rgb

    return {
        "engine": "FastAPI Clothe AI v3 (Anatomical UV Rectifier + Print-Free Cloth Swatch + Sobel Bump)",
        "textureAtlasUrl": encode_webp_or_png_data_url(atlas_img, prefer_webp=prefer_webp, quality=86),
        "bumpMapUrl": encode_webp_or_png_data_url(bump_img, prefer_webp=prefer_webp, quality=82),
        "fabricSwatchUrl": encode_webp_or_png_data_url(swatch_img, prefer_webp=prefer_webp, quality=86),
        "fabricBumpUrl": encode_webp_or_png_data_url(swatch_bump_img, prefer_webp=prefer_webp, quality=82),
        "dominantHex": f"#{r:02x}{g:02x}{b:02x}",
        "sleeveHex": f"#{sr:02x}{sg:02x}{sb:02x}",
        "atlasWidth": atlas_img.width,
        "atlasHeight": atlas_img.height,
        "hasBackView": has_back,
        "atlasVersion": 3,
    }
