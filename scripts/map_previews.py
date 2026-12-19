#!/usr/bin/env python3
"""固定 AoE2 Companion 地图选择预览，生成随站点发布的 WebP。

用法：python3 scripts/map_previews.py [--check]
"""
from concurrent.futures import ThreadPoolExecutor
import io
import sys

from py_build_common import (
    ROOT,
    fetch_cached_bytes,
    format_json,
    parse_check_flag,
    read_json,
    verify_sha256,
    write_or_check_bytes,
)

SOURCES_FILE = ROOT / 'data/sources/data_sources.json'


def verify_source(data, expected_sha256, name):
    return verify_sha256(data, expected_sha256, name)


def fetch_source(source, asset, cache):
    return fetch_cached_bytes(
        lambda: f'https://raw.githubusercontent.com/{source["repo"]}/{source["commit"]}/{asset["path"]}',
        cache / asset['path'],
        expected_sha256=asset['sha256'],
        label=asset['path'],
    )


def encode_preview(data, expected_size=(420, 420)):
    from PIL import Image

    with Image.open(io.BytesIO(data)) as image:
        if image.format != 'PNG' or image.size != tuple(expected_size):
            raise ValueError(f'预览原图应为 {expected_size[0]}×{expected_size[1]} PNG，实际 {image.format} {image.size}')
        output = io.BytesIO()
        image.convert('RGBA').save(output, 'WEBP', quality=90, method=6)
        return output.getvalue()


def check_output(path, generated, command='python3 scripts/map_previews.py'):
    write_or_check_bytes(path, generated, check=True, stale_message=f'{path}: 生成文件缺失或已变化，请运行 {command}')


def generate_preview(job):
    source, name, asset, cache, directory, check = job
    size = (asset.get('width', 420), asset.get('height', 420))
    generated = encode_preview(fetch_source(source, asset, cache), size)
    write_or_check_bytes(directory / f'{name}.webp', generated, check=check, stale_message=f'{directory / f"{name}.webp"}: 生成文件缺失或已变化，请运行 python3 scripts/map_previews.py')
    return name, {
        'image': f'img/maps/{name}.webp',
        'sourceUrl': f'https://github.com/{source["repo"]}/blob/{source["commit"]}/{asset["path"]}',
        'width': size[0],
        'height': size[1],
    }


def main():
    check = parse_check_flag(__doc__, '核对地图预览及 data/game/mapPreviews.json，不写入生成文件')
    source = read_json(SOURCES_FILE)['assetSources']['mapPreviews']
    cache = ROOT / 'scripts/.cache' / f'map-previews-{source["commit"]}'
    directory = ROOT / 'public/img/maps'
    try:
        jobs = [(source, name, asset, cache, directory, check) for name, asset in source['assets'].items()]
        with ThreadPoolExecutor(max_workers=8) as executor:
            manifest = dict(executor.map(generate_preview, jobs))
        manifest_path = ROOT / 'data/game/mapPreviews.json'
        manifest_data = format_json(manifest, sort_keys=False, compact=True).encode('utf-8')
        write_or_check_bytes(manifest_path, manifest_data, check=check, stale_message=f'{manifest_path}: 生成文件缺失或已变化，请运行 python3 scripts/map_previews.py')
        print(f'地图预览：{len(source["assets"])} 张，' + ('校验通过' if check else '已生成'))
    except (OSError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
