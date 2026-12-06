"""Offline tests for timeline versions metadata validation and sync (Issue 1930)."""

from __future__ import annotations

import ast
import copy
import json
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import timeline_versions_sync as tvs  # noqa: E402


def _copy_timelines_workspace(base: Path) -> Path:
    dest = base / 'data' / 'content' / 'timelines'
    dest.mkdir(parents=True, exist_ok=True)
    src = ROOT / 'data' / 'content' / 'timelines'
    for name in ('civs.json', 'units.json', 'buildings.json', 'versions.json'):
        shutil.copy2(src / name, dest / name)
    return base


def _write_versions(root: Path, doc: dict) -> None:
    path = root / 'data' / 'content' / 'timelines' / 'versions.json'
    path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def _read_versions(root: Path) -> dict:
    return json.loads((root / 'data' / 'content' / 'timelines' / 'versions.json').read_text(encoding='utf-8'))


class TestTimelineVersions1930(unittest.TestCase):
    def test_offline_isolation_and_cli_check_zero_network(self) -> None:
        source = (ROOT / 'scripts' / 'timeline_versions_sync.py').read_text(encoding='utf-8')
        tree = ast.parse(source)
        forbidden_modules = {'urllib.request', 'urllib.error', 'ssl', 'http', 'http.client', 'socket', 'requests'}
        top_imports: set[str] = set()
        for node in tree.body:
            if isinstance(node, ast.Import):
                for alias in node.names:
                    top_imports.add(alias.name)
            elif isinstance(node, ast.ImportFrom) and node.module:
                top_imports.add(node.module)
        self.assertTrue(
            top_imports.isdisjoint(forbidden_modules),
            f'模块顶层禁止导入网络模块：{top_imports & forbidden_modules}',
        )

        with mock.patch('socket.create_connection', side_effect=AssertionError('offline check must not open sockets')):
            self.assertEqual(tvs.check_versions(ROOT), [])
            self.assertEqual(tvs.main(['--check', '--root', str(ROOT)]), 0)

    def test_cli_flag_mutual_exclusion(self) -> None:
        for bad_argv in (
            ['--check', '--dry-run'],
            ['--check', '--only-missing'],
            ['--check', '--refresh'],
            ['--check', '--sync'],
        ):
            with self.subTest(argv=bad_argv):
                with self.assertRaises(SystemExit) as ctx:
                    tvs.main(bad_argv)
                self.assertNotEqual(ctx.exception.code, 0)

    def test_real_repository_invariants_and_sort_order(self) -> None:
        shard_releases, shard_versions, shard_errors = tvs.collect_shard_context(ROOT)
        self.assertEqual(shard_errors, [])
        self.assertEqual(len(shard_releases), 15)
        self.assertEqual(len(shard_versions), 55)

        doc = _read_versions(ROOT)
        self.assertEqual([r['label'] for r in doc['releases']], shard_releases)
        dates = [r['date'] for r in doc['releases']]
        self.assertEqual(dates, sorted(dates))

        keys = list(doc['versions'].keys())
        self.assertEqual(len(keys), 55)
        self.assertEqual(set(keys), shard_versions)
        self.assertEqual(keys, sorted(keys, key=tvs.version_sort_key))

        de_keys = [k for k in keys if tvs.DE_VERSION_RE.fullmatch(k)]
        self.assertEqual(len(de_keys), 44)
        de_with_url = [k for k in de_keys if doc['versions'][k]['officialUrl'] is not None]
        self.assertEqual(len(de_with_url), 43)

        for hd_ver in ('5.8', '5.7', '5.5', '5.4', '5.3', '5.2'):
            entry = doc['versions'][hd_ver]
            self.assertIsNotNone(entry['date'])
            self.assertEqual(len(entry['date']), 10)
            self.assertIsNotNone(entry['officialUrl'])
            self.assertIsNone(tvs.validate_official_url(entry['officialUrl']))

        for null_ver in ('158894', '4.8b'):
            self.assertIsNone(doc['versions'][null_ver]['date'])
            self.assertIsNone(doc['versions'][null_ver]['officialUrl'])

        for date_only_ver in ('4.8', '1.0', '1.0b', '1.0c'):
            self.assertIsNotNone(doc['versions'][date_only_ver]['date'])
            self.assertIsNone(doc['versions'][date_only_ver]['officialUrl'])

        self.assertEqual(
            sorted(['1.0', '1.0c', '4.8', '1.0b', '4.8b', '5.2', '5.8', '34055', '188329'], key=tvs.version_sort_key),
            ['188329', '34055', '5.8', '5.2', '4.8b', '4.8', '1.0c', '1.0b', '1.0'],
        )

    def test_fail_closed_missing_and_orphan_versions(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            # 1. 分片新增未登记补丁号
            root = _copy_timelines_workspace(tmp_path / 'missing')
            civs_path = root / 'data' / 'content' / 'timelines' / 'civs.json'
            civs = json.loads(civs_path.read_text(encoding='utf-8'))
            civs['entities']['Berbers']['groups'][0]['entries'][0]['versions'].append('199999')
            civs_path.write_text(json.dumps(civs, ensure_ascii=False), encoding='utf-8')
            errs = tvs.check_versions(root)
            self.assertTrue(any('199999' in e for e in errs))

            # 2. 孤立冗余版本键
            root2 = _copy_timelines_workspace(tmp_path / 'orphan')
            doc = _read_versions(root2)
            doc['versions']['199998'] = {
                'date': '2026-11-01',
                'officialUrl': 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-199998/',
                'source': 'ageofempires.com',
            }
            _write_versions(root2, doc)
            errs2 = tvs.check_versions(root2)
            self.assertTrue(any('199998' in e and '孤立' in e for e in errs2))

    def test_fail_closed_releases_and_calendar_dates(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)
            # 3. releases 错序
            root = _copy_timelines_workspace(tmp_path / 'order')
            doc = _read_versions(root)
            doc['releases'][0], doc['releases'][1] = doc['releases'][1], doc['releases'][0]
            _write_versions(root, doc)
            self.assertTrue(tvs.check_versions(root))

            # 3b. releases 日期倒退
            root_reg = _copy_timelines_workspace(tmp_path / 'regress')
            doc_reg = _read_versions(root_reg)
            doc_reg['releases'][5]['date'] = '2014-01'
            _write_versions(root_reg, doc_reg)
            self.assertTrue(any('单调' in e for e in tvs.check_versions(root_reg)))

            # 4. 伪合法日期 2025-02-30
            root_cal = _copy_timelines_workspace(tmp_path / 'cal')
            doc_cal = _read_versions(root_cal)
            doc_cal['versions']['188329']['date'] = '2025-02-30'
            _write_versions(root_cal, doc_cal)
            self.assertTrue(any('日历' in e for e in tvs.check_versions(root_cal)))

    def test_fail_closed_illegal_url_matrix(self) -> None:
        bad_urls = (
            'http://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
            'https://ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
            'https://WWW.AGEOFEMPIRES.COM/news/foo/',
            'https://www.ageofempires.com:/news/foo/',
            'https://www.ageofempires.com:8443/news/foo/',
            'https://user:pass@www.ageofempires.com/news/foo/',
            'https://www.ageofempires.com/games/foo/',
            'https://www.ageofempires.com/news/',
            'https://www.ageofempires.com/news//',
            'https://www.ageofempires.com/news/foo/?',
            'https://www.ageofempires.com/news/foo/#',
            'https://www.ageofempires.com/news/foo/?a=1',
            'https://www.ageofempires.com/news/foo/#bar',
            'https://www.ageofempires.com/news/foo<script>',
            'https://www.ageofempires.com/news/..',
            'https://www.ageofempires.com/news/foo%2e%2e/',
        )
        with tempfile.TemporaryDirectory() as tmp:
            root = _copy_timelines_workspace(Path(tmp))
            base_doc = _read_versions(root)
            for bad_url in bad_urls:
                with self.subTest(url=bad_url):
                    self.assertIsNotNone(tvs.validate_official_url(bad_url))
                    doc = copy.deepcopy(base_doc)
                    doc['versions']['188329']['officialUrl'] = bad_url
                    _write_versions(root, doc)
                    errs = tvs.check_versions(root)
                    self.assertTrue(any('officialUrl' in e for e in errs))

    def test_fail_closed_alias_no_official_meta_bool_and_duplicate_keys(self) -> None:
        base_doc = _read_versions(ROOT)
        with tempfile.TemporaryDirectory() as tmp:
            tmp_path = Path(tmp)

            # 6a. 别名缺 note
            root = _copy_timelines_workspace(tmp_path / 'alias_no_note')
            d = copy.deepcopy(base_doc)
            d['versions']['151401'].pop('note')
            _write_versions(root, d)
            self.assertTrue(any('note' in e for e in tvs.check_versions(root)))

            # 6b. 别名 URL 与目标不一致
            root = _copy_timelines_workspace(tmp_path / 'alias_url_mismatch')
            d = copy.deepcopy(base_doc)
            d['versions']['151401']['officialUrl'] = 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/'
            _write_versions(root, d)
            self.assertTrue(any('officialUrl' in e and '153015' in e for e in tvs.check_versions(root)))

            # 6c. 别名自指
            root = _copy_timelines_workspace(tmp_path / 'alias_self')
            d = copy.deepcopy(base_doc)
            d['versions']['151401']['resolvedVersion'] = '151401'
            _write_versions(root, d)
            self.assertTrue(any('自指' in e for e in tvs.check_versions(root)))

            # 6d. 别名链式映射
            root = _copy_timelines_workspace(tmp_path / 'alias_chain')
            d = copy.deepcopy(base_doc)
            d['versions']['39606']['resolvedVersion'] = '36909'
            _write_versions(root, d)
            self.assertTrue(any('链式' in e for e in tvs.check_versions(root)))

            # 7. 158894 误填非空 officialUrl
            root = _copy_timelines_workspace(tmp_path / 'no_official_forged')
            d = copy.deepcopy(base_doc)
            d['versions']['158894']['officialUrl'] = 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-158894/'
            _write_versions(root, d)
            self.assertTrue(any('158894' in e and '伪造' in e for e in tvs.check_versions(root)))

            # 8. meta 误加 generatedBy
            root = _copy_timelines_workspace(tmp_path / 'meta_gen')
            d = copy.deepcopy(base_doc)
            d['meta']['generatedBy'] = 'scripts/timeline_versions_sync.py'
            _write_versions(root, d)
            self.assertTrue(any('generatedBy' in e for e in tvs.check_versions(root)))

            # 9. schemaVersion: true 布尔真值拒收（P2-2）
            root = _copy_timelines_workspace(tmp_path / 'schema_bool')
            d = copy.deepcopy(base_doc)
            d['meta']['schemaVersion'] = True
            _write_versions(root, d)
            self.assertTrue(any('schemaVersion' in e for e in tvs.check_versions(root)))

            # 10. 重复 JSON 键拒收
            root = _copy_timelines_workspace(tmp_path / 'dup_key')
            raw_path = root / 'data' / 'content' / 'timelines' / 'versions.json'
            raw_text = raw_path.read_text(encoding='utf-8').replace(
                '"schemaVersion": 1,',
                '"schemaVersion": 1,\n    "schemaVersion": 1,',
                1,
            )
            raw_path.write_text(raw_text, encoding='utf-8')
            self.assertTrue(any('重复' in e for e in tvs.check_versions(root)))

    def test_sync_offline_mock_filters_noise_respects_dry_run_and_sorts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = _copy_timelines_workspace(Path(tmp))
            civs_path = root / 'data' / 'content' / 'timelines' / 'civs.json'
            civs = json.loads(civs_path.read_text(encoding='utf-8'))
            civs['entities']['Berbers']['groups'][-1]['entries'][0]['versions'].append('199999')
            civs_path.write_text(json.dumps(civs, ensure_ascii=False), encoding='utf-8')

            versions_path = root / 'data' / 'content' / 'timelines' / 'versions.json'
            before_bytes = versions_path.read_bytes()
            queries: list[dict[str, str]] = []

            def fake_fetcher(params: dict[str, str]) -> list[dict]:
                queries.append(params)
                if params.get('search') == '199999':
                    return [
                        {
                            'id': 200001,
                            'date': '2026-11-10T10:00:00',
                            'slug': 'age-of-empires-iv-patch-199999',
                            'title': {'rendered': 'Age of Empires IV — Patch 199999'},
                            'link': 'https://www.ageofempires.com/news/age-of-empires-iv-patch-199999/',
                        },
                        {
                            'id': 200002,
                            'date': '2026-11-11T10:00:00',
                            'slug': 'age-of-mythology-retold-update-199999',
                            'title': {'rendered': 'Age of Mythology: Retold Update 199999'},
                            'link': 'https://www.ageofempires.com/news/age-of-mythology-retold-update-199999/',
                        },
                        {
                            'id': 200003,
                            'date': '2026-11-12T10:00:00',
                            'slug': 'preview-age-of-empires-ii-definitive-edition-update-199999',
                            'title': {'rendered': 'Preview: Age of Empires II: Definitive Edition Update 199999'},
                            'link': 'https://www.ageofempires.com/news/preview-age-of-empires-ii-definitive-edition-update-199999/',
                        },
                        {
                            'id': 200004,
                            'date': '2026-11-15T10:00:00',
                            'slug': 'age-of-empires-ii-definitive-edition-update-199999',
                            'title': {'rendered': 'Age of Empires II: Definitive Edition &#8211; Update 199999'},
                            'link': 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-199999/',
                        },
                    ]
                return []

            dry_doc, dry_changes = tvs.sync_versions(
                root,
                dry_run=True,
                only_missing=True,
                fetcher=fake_fetcher,
                synced_at='2026-12-06T08:00:00Z',
            )
            self.assertEqual(versions_path.read_bytes(), before_bytes)
            self.assertTrue(any('199999' in line for line in dry_changes))
            self.assertEqual(
                dry_doc['versions']['199999'],
                {
                    'date': '2026-11-15',
                    'officialUrl': 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-199999/',
                    'source': 'ageofempires.com',
                },
            )

            written_doc, _ = tvs.sync_versions(
                root,
                dry_run=False,
                only_missing=True,
                fetcher=fake_fetcher,
                synced_at='2026-12-06T08:00:00Z',
            )
            keys = list(written_doc['versions'].keys())
            self.assertEqual(keys[0], '199999')
            self.assertEqual(keys, sorted(keys, key=tvs.version_sort_key))
            self.assertEqual(tvs.check_versions(root), [])
            self.assertTrue(any(q.get('search') == '199999' for q in queries))


if __name__ == '__main__':
    unittest.main()
