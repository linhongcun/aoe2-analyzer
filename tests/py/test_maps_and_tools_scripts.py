"""地图目录/预览素材哈希校验与 WCAG 对比度脚本单测（归并 test_map_catalog / test_map_previews / test_contrast1776）。"""
import hashlib
import importlib.util
import json
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

from map_catalog_build import build_maps, read_snapshot  # noqa: E402
from map_previews import check_output, fetch_source, verify_source  # noqa: E402

CONTRAST_SCRIPT = ROOT / 'scripts/contrast.py'
_spec = importlib.util.spec_from_file_location('contrast_mod', CONTRAST_SCRIPT)
contrast = importlib.util.module_from_spec(_spec)
assert _spec.loader is not None
_spec.loader.exec_module(contrast)


def _map_fixture(identities=('shallows', 'marsh')):
    src = {'repo': 'owner/maps', 'commit': 'a' * 40, 'assets': {}}
    previews, zh, en = {}, {}, {}
    for ident in identities:
        p = f'app/assets/maps/rm_{ident}.png'
        src['assets'][ident] = {'path': p, 'width': 420, 'height': 420}
        previews[ident] = {'image': f'img/maps/{ident}.webp', 'sourceUrl': f'https://github.com/owner/maps/blob/{"a" * 40}/{p}', 'width': 420, 'height': 420}
        zh[f'rm_{ident}'] = {'mapId': f'rm_{ident}', 'mapName': '浅滩', 'description': '说明。', 'imageUrl': f'https://backend.cdn.aoe2companion.com/public/aoe2/de/maps/rm_{ident}.png'}
        en[f'rm_{ident}'] = {'mapId': f'rm_{ident}', 'mapName': ident.title(), 'description': 'Desc.', 'imageUrl': f'https://backend.cdn.aoe2companion.com/public/aoe2/de/maps/rm_{ident}.png'}
    return src, previews, zh, en


class MapsAndToolsScriptsTests(unittest.TestCase):
    def test_map_catalog_integrity_join_and_pinned_corpus(self):
        # 1) 快照哈希 / 重复 ID / 未译占位符 fail-closed
        with tempfile.TemporaryDirectory() as d:
            r = Path(d)
            row = _map_fixture(('black-forest',))[2]['rm_black-forest']
            raw = (json.dumps([row], ensure_ascii=False) + '\n').encode()
            (r / 's.json').write_bytes(raw)
            pin = {'path': 's.json', 'sha256': hashlib.sha256(raw).hexdigest()}
            (r / 's.json').write_text('[]')
            with self.assertRaisesRegex(ValueError, 'sha256 不符'):
                read_snapshot(pin, r)
            for bad_rows, msg in (([row, row], '重复 mapId'), ([{**row, 'mapName': '[map.x]'}], '本地化占位符')):
                b = json.dumps(bad_rows, ensure_ascii=False).encode()
                (r / 's.json').write_bytes(b)
                with self.assertRaisesRegex(ValueError, msg):
                    read_snapshot({'path': 's.json', 'sha256': hashlib.sha256(b).hexdigest()}, r)

        # 2) displayName 消歧、同名不合并、featured 排序与非法配置拒绝
        src, pre, zh, en = _map_fixture(('shoals', 'wade', 'marsh'))
        rows = build_maps(src, pre, zh, en, {'shoals': {'displayName': '浅滩（Shoals）', 'featured': True, 'priority': 1, 'group': 'hybrid'}, 'wade': {'displayName': '浅滩（Wade）', 'featured': True, 'priority': 0, 'group': 'hybrid'}})
        self.assertEqual([r['id'] for r in rows[:2]], ['wade', 'shoals'])
        self.assertEqual((rows[0]['name'], rows[1]['name']), ('浅滩（Wade）', '浅滩（Shoals）'))
        for bad_dn in (None, '', '浅滩（Wade）', '自造译名'):
            with self.assertRaisesRegex(ValueError, '显示名'):
                build_maps(*_map_fixture(('shoals',)), {'shoals': {'displayName': bad_dn}})
        s1, p1, z1, e1 = _map_fixture(('black-forest',))
        with self.assertRaisesRegex(ValueError, '缺少中英双语来源'):
            build_maps(s1, p1, z1, {}, {})
        with self.assertRaisesRegex(ValueError, '未知地图 ID'):
            build_maps(s1, p1, z1, e1, {'typo': {}})
        with self.assertRaisesRegex(ValueError, '标准随机地图'):
            build_maps(*_map_fixture(('ctr_basin',)), {})

        # 3) 已提交 mapCatalog / mapPreviews 语料不变量
        pins = json.loads((ROOT / 'data/sources/data_sources.json').read_text(encoding='utf-8'))['assetSources']
        zh_snap = read_snapshot(pins['mapCatalog']['snapshots']['zh-hans'])
        en_snap = read_snapshot(pins['mapCatalog']['snapshots']['en'])
        self.assertEqual(set(zh_snap), set(en_snap))
        catalog = json.loads((ROOT / 'data/game/mapCatalog.json').read_text(encoding='utf-8'))['maps']
        ids = [r['id'] for r in catalog]
        self.assertEqual((len(ids), set(ids)), (len(set(ids)), set(pins['mapPreviews']['assets'])))
        self.assertEqual({r['id'] for r in catalog if r['name'] != zh_snap[f'rm_{r["id"]}']['mapName']}, {'shoals', 'wade'})
        self.assertIn('带城们的围墙环绕', zh_snap['rm_fortress']['description'])
        self.assertEqual({r['id'] for r in catalog if r['description'] != zh_snap[f'rm_{r["id"]}']['description']}, {'fortress'})
        fortress_item = next(r for r in catalog if r['id'] == 'fortress')
        self.assertIn('带城门的围墙环绕', fortress_item['description'])
        self.assertFalse(any('城们' in r['description'] for r in catalog))

        # 构建期简介纠错表 fail-closed 校验（未知 ID、空规则、非法规则项、0 次 / 多次命中）
        fs_src, fs_pre, fs_zh, fs_en = _map_fixture(('fortress',))
        fs_zh['rm_fortress']['description'] = '堡垒：带城们的围墙环绕。'
        fixed = build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'fortress': (('带城们的围墙环绕', '带城门的围墙环绕'),)})
        self.assertEqual(fixed[0]['description'], '堡垒：带城门的围墙环绕。')
        with self.assertRaisesRegex(ValueError, '未知地图 ID'):
            build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'typo': (('城们', '城门'),)})
        with self.assertRaisesRegex(ValueError, '不能为空'):
            build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'fortress': ()})
        for bad_rule in (('', '城门'), ('城们', ''), ('城们', '城们'), ('城们',)):
            with self.assertRaisesRegex(ValueError, '规则无效'):
                build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'fortress': (bad_rule,)})
        with self.assertRaisesRegex(ValueError, '命中 0 次'):
            build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'fortress': (('不存在的错字', '正确'),)})
        fs_zh['rm_fortress']['description'] = '城们与城们。'
        with self.assertRaisesRegex(ValueError, '命中 2 次'):
            build_maps(fs_src, fs_pre, fs_zh, fs_en, {}, description_corrections={'fortress': (('城们', '城门'),)})
        atacama = json.loads((ROOT / 'data/game/mapPreviews.json').read_text(encoding='utf-8'))['atacama']
        self.assertEqual((atacama['width'], atacama['height']), (423, 420))

    def test_map_previews_hash_and_cache_guards(self):
        expected = hashlib.sha256(b'fixed source').hexdigest()
        with self.assertRaisesRegex(ValueError, 'sha256 不符'):
            verify_source(b'changed', expected, 'map.png')
        with tempfile.TemporaryDirectory() as d:
            cache = Path(d)
            (cache / 'map.png').write_bytes(b'corrupted')
            with patch('urllib.request.urlopen') as dl:
                with self.assertRaisesRegex(ValueError, 'sha256 不符'):
                    fetch_source({}, {'path': 'map.png', 'sha256': expected}, cache)
                dl.assert_not_called()
            (cache / 'map.png').unlink()
            with patch('urllib.request.urlopen') as dl:
                dl.return_value.__enter__.return_value.read.return_value = b'changed'
                with self.assertRaisesRegex(ValueError, 'sha256 不符'):
                    fetch_source({'repo': 'o/r', 'commit': 'fixed'}, {'path': 'map.png', 'sha256': expected}, cache)
            self.assertFalse((cache / 'map.png').exists())
            out = cache / 'map.webp'
            with self.assertRaisesRegex(ValueError, '缺失或已变化'):
                check_output(out, b'ok')
            out.write_bytes(b'ok')
            check_output(out, b'ok')

    def test_contrast_parser_alpha_composite_and_cli(self):
        tokens_text = (ROOT / 'src/shared/styles/tokens.css').read_text(encoding='utf-8')
        themes = contrast.parse_blocks(tokens_text)
        self.assertEqual((themes['light']['bg'], themes['dark']['bg']), ('#f6f5f1', '#0b1120'))
        self.assertEqual((len(contrast.checks_for_theme(themes['light'])), len(contrast.checks_for_theme(themes['dark']))), (162, 162))
        # nested @media 不污染顶层 & 缺 dark 块报错 & 循环 var 报错 & alpha 合成
        parsed = contrast.parse_blocks(":root { --color-bg: #f7f7f2; --c-gold: var(--color-bg); }\n:root[data-theme='dark'] { --color-bg: #101713; }\n@media (max-width: 900px) { :root { --color-bg: #000001; } }")
        self.assertEqual((parsed['light']['bg'], contrast.resolve_var(parsed['light']['c-gold'], parsed['light'])), ('#f7f7f2', '#f7f7f2'))
        with self.assertRaisesRegex(ValueError, 'dark'):
            contrast.parse_blocks(':root { --color-bg: #f7f7f2; }')
        with self.assertRaisesRegex(ValueError, 'cyclic'):
            contrast.resolve_var('var(--b)', {'a': 'var(--b)', 'b': 'var(--a)'})
        self.assertEqual(contrast.composite(contrast.parse_color('#755a1f1a'), contrast.parse_color('#f7f7f2')), (234, 231, 220))
        rgba = contrast.parse_color('rgba(117, 90, 31, 10.2%)')
        self.assertEqual(rgba[:3], (117, 90, 31))
        self.assertAlmostEqual(rgba[3], 0.102)
        # CLI 与不达标/缺 token 退出非零
        res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT)], cwd=str(ROOT), text=True, capture_output=True)
        self.assertEqual(res.returncode, 0, res.stderr + res.stdout)
        self.assertIn('全部 325 组达标', res.stdout)
        with tempfile.TemporaryDirectory() as d:
            bad_p = Path(d) / 'bad.css'
            bad_p.write_text(tokens_text.replace('--color-text: #0f172a;', '--color-text: #f6f5f1;', 1), encoding='utf-8')
            bad_res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT), '--tokens', str(bad_p)], text=True, capture_output=True)
            self.assertNotEqual(bad_res.returncode, 0)
            self.assertIn('FAIL', bad_res.stdout)
            # 缺失或贴底的 --color-control-border 必须非零退出
            miss_p = Path(d) / 'missing-cb.css'
            miss_p.write_text(tokens_text.replace('  --color-control-border: #56667c;\n', '').replace('  --color-control-border: #90a2ba;\n', ''), encoding='utf-8')
            miss_res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT), '--tokens', str(miss_p)], text=True, capture_output=True)
            self.assertNotEqual(miss_res.returncode, 0)
            self.assertIn('control-border', miss_res.stderr)
            low_p = Path(d) / 'low-cb.css'
            low_p.write_text(tokens_text.replace('--color-control-border: #56667c;', '--color-control-border: #dce3ec;', 1), encoding='utf-8')
            low_res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT), '--tokens', str(low_p)], text=True, capture_output=True)
            self.assertNotEqual(low_res.returncode, 0)
            self.assertIn('control-border', low_res.stdout)
            # 缺失或贴近槽底的 --color-distribution-3 必须非零退出
            miss_dist = Path(d) / 'missing-dist.css'
            miss_dist.write_text(tokens_text.replace('  --color-distribution-3: #647d9b;\n', '').replace('  --color-distribution-3: #698eb8;\n', ''), encoding='utf-8')
            miss_dist_res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT), '--tokens', str(miss_dist)], text=True, capture_output=True)
            self.assertNotEqual(miss_dist_res.returncode, 0)
            self.assertIn('distribution-3', miss_dist_res.stderr)
            low_dist = Path(d) / 'low-dist.css'
            low_dist.write_text(tokens_text.replace('--color-distribution-3: #647d9b;', '--color-distribution-3: #dbe2ea;', 1), encoding='utf-8')
            low_dist_res = subprocess.run([sys.executable, str(CONTRAST_SCRIPT), '--tokens', str(low_dist)], text=True, capture_output=True)
            self.assertNotEqual(low_dist_res.returncode, 0)
            self.assertIn('distribution-3', low_dist_res.stdout)


if __name__ == '__main__':
    unittest.main()
