#!/usr/bin/env python3
"""按固定来源导入文明背景素描插画，不涉及游戏数据或图标管线。

python3 scripts/import_backgrounds.py [--check]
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

ASSETS = ROOT / 'src/shared/assets/civ-backgrounds'
REFERENCE = ROOT / 'data/reference/civs'


def verified(data, expected, label):
    return verify_sha256(data, expected, label, message=f'{label}: SHA256不符')


def fetch(source, path, checksum, cache):
    return fetch_cached_bytes(
        lambda: f'https://raw.githubusercontent.com/{source["repo"]}/{source["commit"]}/{path}',
        cache / path,
        expected_sha256=checksum,
        label=path,
        verify_message=f'{path}: SHA256不符',
    )


def write_or_check(path, data, check):
    write_or_check_bytes(path, data, check=check, stale_message=f'{path}: 文件缺失或非固定来源生成，请重新导入')


def generate(job):
    from PIL import Image

    source, civ, asset, cache, check = job
    raw = fetch(source, asset['sourcePath'], asset['sourceSha256'], cache)
    with Image.open(io.BytesIO(raw)) as image:
        if image.format != 'PNG' or image.size != (asset['width'], asset['height']):
            raise ValueError(f'{civ}: 原图格式或尺寸不符')
        output = io.BytesIO()
        image.save(output, 'WEBP', lossless=True, method=6)
        data = verified(output.getvalue(), asset['outputSha256'], civ)
        if len(data) != asset['outputBytes'] or len(data) > 300 * 1024:
            raise ValueError(f'{civ}: 输出字节数不符或超出300KiB')
    write_or_check(ASSETS / asset['file'], data, check)
    return civ, {key: asset[key] for key in ['file', 'width', 'height', 'sourcePath']}


def main():
    import PIL
    from PIL import features

    check = parse_check_flag(__doc__, '验证固定来源和已提交输出，不改文件')
    try:
        source = read_json(REFERENCE / 'backgrounds.source.json')
        encoding = source['encoding']
        if PIL.__version__ != encoding['pillowVersion'] or features.version('webp') != encoding['libwebpVersion']:
            raise ValueError('Pillow/libwebp版本与固定编码器不符')
        cache = ROOT / 'scripts/.cache' / f'civ-backgrounds-{source["commit"]}'
        fetch(source, 'src/helper/civs.ts', source['mappingSha256'], cache)
        jobs = [(source, civ, asset, cache, check) for civ, asset in source['assets'].items()]
        with ThreadPoolExecutor(max_workers=8) as executor:
            assets = dict(executor.map(generate, jobs))
        manifest = {key: source[key] for key in ['repo', 'commit']}
        manifest['assets'] = assets
        write_or_check(REFERENCE / 'backgrounds.json', format_json(manifest, sort_keys=False, hybrid=True).encode('utf-8'), check)
        print(f'文明背景：{len(assets)}项，' + ('核验通过' if check else '已生成'))
    except (OSError, ValueError) as error:
        print(error, file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())
