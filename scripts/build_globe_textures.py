#!/usr/bin/env python3
"""生成并离线校验 3D 历史地球所需的纯公有领域 WebP 纹理（issue 1647 / 1692）。

用法：
  python3 scripts/build_globe_textures.py --build        # 下载至 gitignored 缓存并生成 4 张 2K WebP 与独立 4K 色图
  python3 scripts/build_globe_textures.py --build-hires  # 仅生成独立 4K 色图
  python3 scripts/build_globe_textures.py --check        # 100% 离线核验全部 5 张 WebP 与各自预算
"""

from __future__ import annotations

import argparse
import hashlib
import os
import ssl
import struct
import sys
import urllib.request
import zipfile
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

# SRTM 21600x10800 像素总量为 233,280,000 px，超过 Pillow 默认解压炸弹阈值（~178.9M px）。
Image.MAX_IMAGE_PIXELS = 300_000_000

ROOT = Path(__file__).resolve().parent.parent
CACHE_DIR = ROOT / 'scripts' / '.cache' / 'globe-textures'
OUT_DIR = ROOT / 'public' / 'img' / 'globe'

TARGET_W = 2048
TARGET_H = 1024
MAX_TOTAL_BYTES = 819_200  # 800 KiB 硬上限
HIGH_RES_TARGET_W = 4096
HIGH_RES_TARGET_H = 2048
HIGH_RES_MAX_BYTES = 786_432  # 768 KiB 独立硬上限
HIGH_RES_SOURCE_SHA256 = 'f76d7b94445e8975a755c849ddaa93ed07b7e01118fb0b7e6bc5546a68c18d5c'
HIGH_RES_REFERENCE_SHA256 = '527f4f8e95329c71608f0b69ad2bf0b562e7924ee6269b31ae89bfaa0aec51dc'
HIGH_RES_OUTPUT_FILE = 'earth-day-4k.webp'
HIGH_RES_COLOR_MATCH_SIGMA = 1.0
HIGH_RES_COLOR_MATCH_RADIUS = 3
USER_AGENT = 'aoe2-analyzer/globe-textures (https://github.com/linhongcun/aoe2-analyzer)'

SOURCES: dict[str, tuple[str, str]] = {
    'day': (
        'bmng_2004_08_topo_bathy.jpg',
        'https://upload.wikimedia.org/wikipedia/commons/5/56/Blue_Marble_Next_Generation_%2B_topography_%2B_bathymetry.jpg',
    ),
    'bump': (
        'srtm_ramp2_world_21600x10800.jpg',
        'https://upload.wikimedia.org/wikipedia/commons/1/15/Srtm_ramp2.world.21600x10800.jpg',
    ),
    'ocean': (
        'ne_50m_ocean.zip',
        'https://naciscdn.org/naturalearth/50m/physical/ne_50m_ocean.zip',
    ),
    'clouds': (
        'land_ocean_ice_cloud_hires.jpg',
        'https://upload.wikimedia.org/wikipedia/commons/6/6b/Land_ocean_ice_cloud_hires.jpg',
    ),
    'day_4k': (
        'world.topo.bathy.200408.3x5400x2700.jpg',
        'https://assets.science.nasa.gov/content/dam/science/esd/eo/images/bmng/bmng-topography-bathymetry/august/world.topo.bathy.200408.3x5400x2700.jpg',
    ),
}

OUTPUT_FILES = (
    'earth-day.webp',
    'earth-bump.webp',
    'earth-specular.webp',
    'earth-clouds.webp',
)


def make_ssl_context() -> ssl.SSLContext:
    if os.path.exists('/etc/ssl/cert.pem'):
        return ssl.create_default_context(cafile='/etc/ssl/cert.pem')
    try:
        import certifi  # type: ignore[import-not-found]

        return ssl.create_default_context(cafile=certifi.where())
    except Exception:
        return ssl.create_default_context()


def download_cached(key: str, ctx: ssl.SSLContext) -> Path:
    filename, url = SOURCES[key]
    CACHE_DIR.mkdir(parents=True, exist_ok=True)
    dest = CACHE_DIR / filename
    if dest.exists() and dest.stat().st_size > 0:
        print(f'[cache] {key}: {dest.name} ({dest.stat().st_size:,} B)')
        return dest
    print(f'[fetch] {key}: {url}')
    req = urllib.request.Request(url, headers={'User-Agent': USER_AGENT})
    tmp = dest.with_suffix(dest.suffix + '.part')
    with urllib.request.urlopen(req, context=ctx, timeout=120) as resp, tmp.open('wb') as fh:
        while True:
            chunk = resp.read(1 << 16)
            if not chunk:
                break
            fh.write(chunk)
    tmp.replace(dest)
    print(f'[saved] {key}: {dest.name} ({dest.stat().st_size:,} B)')
    return dest


def _ring_signed_area(ring: list[tuple[float, float]]) -> float:
    """在地理 (lng, lat) 坐标系下计算有向面积：顺时针（外环海洋）< 0，逆时针（内孔岛屿/陆地）> 0。"""
    n = len(ring)
    if n < 3:
        return 0.0
    total = 0.0
    for i in range(n - 1):
        x1, y1 = ring[i]
        x2, y2 = ring[i + 1]
        total += x1 * y2 - x2 * y1
    return 0.5 * total


def rasterize_ocean_mask(zip_path: Path) -> Image.Image:
    """纯 Python 解析 Natural Earth 50m Ocean ESRI Shapefile 并光栅化海洋=255 / 陆地=0。"""
    scale = 2
    rw, rh = TARGET_W * scale, TARGET_H * scale
    rings: list[tuple[float, bool, list[tuple[float, float]]]] = []

    with zipfile.ZipFile(zip_path, 'r') as zf:
        shp_names = [name for name in zf.namelist() if name.lower().endswith('.shp')]
        if not shp_names:
            raise RuntimeError(f'{zip_path} 中未找到 .shp 文件')
        shp = zf.read(shp_names[0])

    pos = 100  # 跳过 100 字节 Shapefile 主文件头
    total_len = len(shp)
    while pos + 8 <= total_len:
        _rec_num, content_words = struct.unpack_from('>2i', shp, pos)
        pos += 8
        rec_end = pos + content_words * 2
        if rec_end > total_len:
            break
        (shape_type,) = struct.unpack_from('<i', shp, pos)
        if shape_type in (5, 15, 25):  # Polygon / PolygonZ / PolygonM
            num_parts, num_points = struct.unpack_from('<2i', shp, pos + 36)
            parts_offset = pos + 44
            parts = list(struct.unpack_from(f'<{num_parts}i', shp, parts_offset))
            pts_offset = parts_offset + 4 * num_parts
            raw_coords = struct.unpack_from(f'<{num_points * 2}d', shp, pts_offset)
            for idx, start in enumerate(parts):
                end = parts[idx + 1] if idx + 1 < num_parts else num_points
                ring = [(raw_coords[2 * i], raw_coords[2 * i + 1]) for i in range(start, end)]
                if len(ring) >= 3:
                    area = _ring_signed_area(ring)
                    # Shapefile 规范：顺时针（area < 0）为外环（海洋），逆时针（area > 0）为孔洞（陆地/岛屿）
                    rings.append((abs(area), area < 0.0, ring))
        pos = rec_end

    # 按面积从大到小依次绘制：外环海洋置 255、内孔陆地/岛屿置 0，天然兼容多层嵌套。
    rings.sort(key=lambda item: item[0], reverse=True)
    canvas = Image.new('L', (rw, rh), 0)
    draw = ImageDraw.Draw(canvas)
    for _abs_area, is_ocean, ring in rings:
        pts = [((lng + 180.0) / 360.0 * rw, (90.0 - lat) / 180.0 * rh) for lng, lat in ring]
        draw.polygon(pts, fill=255 if is_ocean else 0)

    out = canvas.resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
    out = out.filter(ImageFilter.GaussianBlur(radius=0.8))

    # 抽检地球海洋占比（理论值约 70–72%）防止内外环符号反转
    ocean_ratio = float(np.mean(np.asarray(out, dtype=np.float32) > 127.5))
    print(f'[ocean] rasterized {len(rings)} rings, ocean coverage = {ocean_ratio * 100:.1f}%')
    if not (0.62 <= ocean_ratio <= 0.78):
        raise RuntimeError(f'海洋掩膜占比异常（{ocean_ratio:.3f}），请核查 Shapefile 环方向')
    return out


def extract_clouds_alpha(day_img: Image.Image, cloud_src_img: Image.Image, ocean_img: Image.Image) -> Image.Image:
    """结合无云卫星底图与带云合成图提取纯净 8-bit 灰度薄云 alphaMap，并抑制极地雪盖残留。"""
    day_arr = np.asarray(day_img, dtype=np.float32) / 255.0
    cloud_arr = np.asarray(cloud_src_img, dtype=np.float32) / 255.0
    ocean_arr = np.asarray(ocean_img, dtype=np.float32) / 255.0

    lum_day = 0.299 * day_arr[..., 0] + 0.587 * day_arr[..., 1] + 0.114 * day_arr[..., 2]
    lum_cloud = 0.299 * cloud_arr[..., 0] + 0.587 * cloud_arr[..., 1] + 0.114 * cloud_arr[..., 2]

    c_max = np.max(cloud_arr, axis=2)
    c_min = np.min(cloud_arr, axis=2)
    sat_cloud = (c_max - c_min) / (c_max + 1e-5)

    # 云层显著亮于无云底图且低饱和度（近中性白）
    delta = np.clip(lum_cloud - lum_day, 0.0, 1.0)
    low_sat = np.clip((0.30 - sat_cloud) / 0.22, 0.0, 1.0)
    # 陆地上稍微收紧门槛以进一步抑制季节性积雪差异，海洋上保留轻柔气旋云带
    threshold = 0.085 - 0.025 * ocean_arr
    alpha = np.clip((delta - threshold) / 0.44, 0.0, 1.0) * low_sat

    # 高纬（|lat| > 64°）平滑衰减，避免两份 NASA 合成图之间极地海冰/雪盖差异渗入云壳
    lat = np.linspace(90.0, -90.0, TARGET_H, dtype=np.float32)[:, None]
    polar_mask = np.clip((80.0 - np.abs(lat)) / 16.0, 0.0, 1.0)
    alpha = np.power(np.clip(alpha * polar_mask, 0.0, 1.0), 0.88)

    out = Image.fromarray(np.clip(np.round(alpha * 255.0), 0, 255).astype(np.uint8), mode='L')
    return out.filter(ImageFilter.GaussianBlur(radius=0.5))


def save_webp_bundle(images: dict[str, Image.Image]) -> dict[str, int]:
    OUT_DIR.mkdir(parents=True, exist_ok=True)
    quality_steps = [
        {'earth-day.webp': 84, 'earth-bump.webp': 76, 'earth-specular.webp': 80, 'earth-clouds.webp': 75},
        {'earth-day.webp': 80, 'earth-bump.webp': 72, 'earth-specular.webp': 76, 'earth-clouds.webp': 70},
        {'earth-day.webp': 76, 'earth-bump.webp': 68, 'earth-specular.webp': 72, 'earth-clouds.webp': 65},
        {'earth-day.webp': 72, 'earth-bump.webp': 64, 'earth-specular.webp': 68, 'earth-clouds.webp': 60},
    ]

    sizes: dict[str, int] = {}
    for step_idx, qualities in enumerate(quality_steps):
        sizes = {}
        for name, img_obj in images.items():
            dest = OUT_DIR / name
            img_obj.save(dest, format='WEBP', quality=qualities[name], method=6)
            sizes[name] = dest.stat().st_size
        total = sum(sizes.values())
        print(f'[pack] step {step_idx}: total = {total:,} B (limit {MAX_TOTAL_BYTES:,} B)')
        if total <= MAX_TOTAL_BYTES:
            return sizes

    raise RuntimeError(f'WebP 总包 {sum(sizes.values()):,} B 仍超过上限 {MAX_TOTAL_BYTES:,} B')


def build() -> int:
    ctx = make_ssl_context()
    day_path = download_cached('day', ctx)
    bump_path = download_cached('bump', ctx)
    ocean_path = download_cached('ocean', ctx)
    clouds_path = download_cached('clouds', ctx)

    with Image.open(day_path) as im:
        day_img = im.convert('RGB').resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)

    with Image.open(bump_path) as im:
        bump_img = im.convert('L').resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)

    ocean_img = rasterize_ocean_mask(ocean_path)

    with Image.open(clouds_path) as im:
        cloud_src = im.convert('RGB').resize((TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
    clouds_img = extract_clouds_alpha(day_img, cloud_src, ocean_img)

    sizes = save_webp_bundle(
        {
            'earth-day.webp': day_img,
            'earth-bump.webp': bump_img,
            'earth-specular.webp': ocean_img,
            'earth-clouds.webp': clouds_img,
        }
    )
    for name in OUTPUT_FILES:
        print(f'  - public/img/globe/{name}: {sizes[name]:,} B ({sizes[name] / 1024:.1f} KiB)')
    print(f'  Total: {sum(sizes.values()):,} B ({sum(sizes.values()) / 1024:.1f} KiB)')
    build_high_res_day(ctx)
    return 0


def srgb_to_linear(rgb: np.ndarray) -> np.ndarray:
    value = rgb.astype(np.float32) / 255.0
    return np.where(value <= 0.04045, value / 12.92, ((value + 0.055) / 1.055) ** 2.4)


def linear_to_srgb(rgb: np.ndarray) -> np.ndarray:
    value = np.clip(rgb, 0.0, 1.0)
    encoded = np.where(value <= 0.0031308, value * 12.92, 1.055 * value ** (1.0 / 2.4) - 0.055)
    return np.clip(np.rint(encoded * 255.0), 0, 255).astype(np.uint8)


def resize_float_rgb(rgb: np.ndarray, size: tuple[int, int], resample: Image.Resampling) -> np.ndarray:
    width, height = size
    resized = np.empty((height, width, 3), dtype=np.float32)
    for channel in range(3):
        plane = Image.fromarray(rgb[:, :, channel].astype(np.float32), mode='F')
        resized[:, :, channel] = np.asarray(plane.resize(size, resample), dtype=np.float32)
    return resized


def gaussian_blur_wrap_reflect(plane: np.ndarray) -> np.ndarray:
    radius = HIGH_RES_COLOR_MATCH_RADIUS
    axis = np.arange(-radius, radius + 1, dtype=np.float32)
    kernel = np.exp(-(axis * axis) / (2.0 * HIGH_RES_COLOR_MATCH_SIGMA * HIGH_RES_COLOR_MATCH_SIGMA))
    kernel /= np.sum(kernel)
    horizontal = np.apply_along_axis(
        lambda row: np.convolve(row, kernel, mode='valid'),
        1,
        np.pad(plane, ((0, 0), (radius, radius)), mode='wrap'),
    )
    return np.apply_along_axis(
        lambda column: np.convolve(column, kernel, mode='valid'),
        0,
        np.pad(horizontal, ((radius, radius), (0, 0)), mode='reflect'),
    )


def harmonize_high_res_day(image: Image.Image, reference: Image.Image) -> Image.Image:
    candidate_srgb = np.asarray(image.convert('RGB'), dtype=np.uint8)
    reference_srgb = np.asarray(reference.convert('RGB'), dtype=np.uint8)
    candidate_linear = srgb_to_linear(candidate_srgb)
    reference_linear = srgb_to_linear(reference_srgb)
    candidate_2k = resize_float_rgb(candidate_linear, (TARGET_W, TARGET_H), Image.Resampling.LANCZOS)
    residual = reference_linear - candidate_2k

    smoothed = np.empty_like(residual)
    for channel in range(3):
        smoothed[:, :, channel] = gaussian_blur_wrap_reflect(residual[:, :, channel])
    correction = resize_float_rgb(
        smoothed,
        (HIGH_RES_TARGET_W, HIGH_RES_TARGET_H),
        Image.Resampling.BICUBIC,
    )
    matched = np.clip(candidate_linear + correction, 0.0, 1.0)
    return Image.fromarray(linear_to_srgb(matched), mode='RGB')


def build_high_res_day(ctx: ssl.SSLContext | None = None) -> int:
    reference_path = OUT_DIR / 'earth-day.webp'
    if not reference_path.is_file():
        raise RuntimeError(f'缺少 2K 色彩匹配参考图：{reference_path}')
    reference_sha256 = hashlib.sha256(reference_path.read_bytes()).hexdigest()
    if reference_sha256 != HIGH_RES_REFERENCE_SHA256:
        raise RuntimeError(f'2K 色彩匹配参考图 SHA-256 不匹配：{reference_sha256}')
    with Image.open(reference_path) as reference_image:
        if reference_image.size != (TARGET_W, TARGET_H):
            raise RuntimeError(f'2K 色彩匹配参考图尺寸异常：{reference_image.width}x{reference_image.height}')
        reference = reference_image.convert('RGB')

    source_path = download_cached('day_4k', ctx or make_ssl_context())
    source_sha256 = hashlib.sha256(source_path.read_bytes()).hexdigest()
    if source_sha256 != HIGH_RES_SOURCE_SHA256:
        raise RuntimeError(f'4K 色图原图 SHA-256 不匹配：{source_sha256}')

    with Image.open(source_path) as im:
        if im.size != (5400, 2700):
            raise RuntimeError(f'4K 色图原图尺寸异常：{im.width}x{im.height}，要求 5400x2700')
        image = im.convert('RGB').resize((HIGH_RES_TARGET_W, HIGH_RES_TARGET_H), Image.Resampling.LANCZOS)

    image = harmonize_high_res_day(image, reference)

    OUT_DIR.mkdir(parents=True, exist_ok=True)
    dest = OUT_DIR / HIGH_RES_OUTPUT_FILE
    image.save(dest, format='WEBP', quality=84, method=6)
    raw = dest.read_bytes()
    if len(raw) < 12 or raw[:4] != b'RIFF' or raw[8:12] != b'WEBP':
        raise RuntimeError(f'{HIGH_RES_OUTPUT_FILE} 不是合法的 WebP 文件')
    if len(raw) > HIGH_RES_MAX_BYTES:
        raise RuntimeError(f'4K 色图 {len(raw):,} B 超过独立上限 {HIGH_RES_MAX_BYTES:,} B')
    with Image.open(dest) as check_image:
        if check_image.size != (HIGH_RES_TARGET_W, HIGH_RES_TARGET_H):
            raise RuntimeError(f'4K 色图输出尺寸异常：{check_image.width}x{check_image.height}')
    print(f'[pack] public/img/globe/{HIGH_RES_OUTPUT_FILE}: {len(raw):,} B ({len(raw) / 1024:.1f} KiB)')
    return len(raw)


def check() -> int:
    errors: list[str] = []
    total_bytes = 0
    for name in OUTPUT_FILES:
        path = OUT_DIR / name
        if not path.is_file():
            errors.append(f'缺少文件：{path}')
            continue
        raw = path.read_bytes()
        size = len(raw)
        total_bytes += size
        if len(raw) < 12 or raw[:4] != b'RIFF' or raw[8:12] != b'WEBP':
            errors.append(f'{name} 不是合法的 WebP 文件（缺少 RIFF/WEBP 头）')
            continue
        try:
            with Image.open(path) as im:
                w, h = im.size
                if w > TARGET_W or h > TARGET_H or w <= 0 or h <= 0:
                    errors.append(f'{name} 尺寸 {w}x{h} 越界（要求 <= {TARGET_W}x{TARGET_H}）')
                print(f'[ok] {name}: {w}x{h}, {size:,} B ({size / 1024:.1f} KiB)')
        except Exception as exc:
            errors.append(f'{name} 解码失败：{exc}')

    if total_bytes > MAX_TOTAL_BYTES:
        errors.append(f'总包体积 {total_bytes:,} B 超过硬上限 {MAX_TOTAL_BYTES:,} B (800 KiB)')

    reference_path = OUT_DIR / 'earth-day.webp'
    if reference_path.is_file():
        reference_sha256 = hashlib.sha256(reference_path.read_bytes()).hexdigest()
        if reference_sha256 != HIGH_RES_REFERENCE_SHA256:
            errors.append(f'2K 色彩匹配参考图 SHA-256 不匹配：{reference_sha256}')

    high_res_path = OUT_DIR / HIGH_RES_OUTPUT_FILE
    if not high_res_path.is_file():
        errors.append(f'缺少文件：{high_res_path}')
    else:
        raw = high_res_path.read_bytes()
        if len(raw) < 12 or raw[:4] != b'RIFF' or raw[8:12] != b'WEBP':
            errors.append(f'{HIGH_RES_OUTPUT_FILE} 不是合法的 WebP 文件（缺少 RIFF/WEBP 头）')
        else:
            size = len(raw)
            try:
                with Image.open(high_res_path) as im:
                    w, h = im.size
                    if (w, h) != (HIGH_RES_TARGET_W, HIGH_RES_TARGET_H):
                        errors.append(f'{HIGH_RES_OUTPUT_FILE} 尺寸 {w}x{h} 异常（要求 {HIGH_RES_TARGET_W}x{HIGH_RES_TARGET_H}）')
                    print(f'[ok] {HIGH_RES_OUTPUT_FILE}: {w}x{h}, {size:,} B ({size / 1024:.1f} KiB)')
            except Exception as exc:
                errors.append(f'{HIGH_RES_OUTPUT_FILE} 解码失败：{exc}')
            if size > HIGH_RES_MAX_BYTES:
                errors.append(f'4K 色图 {size:,} B 超过独立硬上限 {HIGH_RES_MAX_BYTES:,} B (768 KiB)')

    if errors:
        for err in errors:
            print(f'[fail] {err}', file=sys.stderr)
        return 1

    high_res_size = high_res_path.stat().st_size
    print(f'离线纹理核验通过：4 张 2K WebP，总计 {total_bytes:,} B ({total_bytes / 1024:.1f} KiB <= 800.0 KiB)；4K 色图 {high_res_size:,} B ({high_res_size / 1024:.1f} KiB <= 768.0 KiB)')
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description='生成并离线校验 3D 历史地球公有领域 WebP 纹理')
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument('--build', action='store_true', help='下载原始公有领域素材并生成 4 张 2K WebP 与独立 4K 色图')
    group.add_argument('--build-hires', action='store_true', help='仅下载固定 NASA 原图并生成独立 4K 色图')
    group.add_argument('--check', action='store_true', help='100% 离线核验 public/img/globe/ 下 4 张 2K WebP 与独立 4K 色图')
    args = parser.parse_args()
    if args.build:
        return build()
    if args.build_hires:
        build_high_res_day()
        return 0
    return check()


if __name__ == '__main__':
    sys.exit(main())
