"""Offline tests for timeline versions metadata validation and sync (Issue 1930)."""
from __future__ import annotations

import ast
import copy
import json
import re
import shutil
import sys
import tempfile
import unittest
from pathlib import Path
from unittest import mock

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import timeline_versions_sync as tvs  # noqa: E402


def _copy_ws(base: Path) -> Path:
    dest = base / 'data' / 'content' / 'timelines'
    dest.mkdir(parents=True, exist_ok=True)
    for name in ('civs.json', 'units.json', 'buildings.json', 'versions.json'):
        shutil.copy2(ROOT / 'data' / 'content' / 'timelines' / name, dest / name)
    return base


def _write_v(root: Path, doc: dict) -> None:
    (root / 'data/content/timelines/versions.json').write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def _read_v(root: Path) -> dict:
    return json.loads((root / 'data/content/timelines/versions.json').read_text(encoding='utf-8'))


class TestTimelineVersions1930(unittest.TestCase):
    def test_offline_isolation_cli_flags_and_repo_invariants(self) -> None:
        tree = ast.parse((ROOT / 'scripts/timeline_versions_sync.py').read_text(encoding='utf-8'))
        top_imports = {a.name for n in tree.body if isinstance(n, ast.Import) for a in n.names} | {
            n.module for n in tree.body if isinstance(n, ast.ImportFrom) and n.module}
        self.assertTrue(top_imports.isdisjoint({'urllib.request', 'urllib.error', 'ssl', 'http', 'http.client', 'socket', 'requests'}))
        with mock.patch('socket.create_connection', side_effect=AssertionError('offline check must not open sockets')):
            self.assertEqual(tvs.check_versions(ROOT), [])
            self.assertEqual(tvs.main(['--check', '--root', str(ROOT)]), 0)
        for bad in (['--check', '--dry-run'], ['--check', '--only-missing'], ['--check', '--refresh'], ['--check', '--sync']):
            with self.subTest(argv=bad), self.assertRaises(SystemExit) as ctx:
                tvs.main(bad)
            self.assertNotEqual(ctx.exception.code, 0)

        shard_rel, shard_ver, shard_err = tvs.collect_shard_context(ROOT)
        doc = _read_v(ROOT)
        keys = list(doc['versions'].keys())
        self.assertEqual((shard_err, len(shard_rel), len(shard_ver), len(keys)), ([], 15, 55, 55))
        self.assertEqual(([r['label'] for r in doc['releases']], set(keys), keys),
                         (shard_rel, shard_ver, sorted(keys, key=tvs.version_sort_key)))
        dates = [r['date'] for r in doc['releases']]
        self.assertEqual(dates, sorted(dates))
        de_keys = [k for k in keys if tvs.DE_VERSION_RE.fullmatch(k)]
        self.assertEqual((len(de_keys), sum(1 for k in de_keys if doc['versions'][k]['officialUrl'] is not None)), (44, 44))
        for ver in ('5.8', '5.7', '5.5', '5.4', '5.3', '5.2'):
            e = doc['versions'][ver]
            self.assertEqual((len(e['date']), tvs.validate_official_url(e['officialUrl'])), (10, None))
        self.assertEqual((doc['versions']['158894']['resolvedVersion'], doc['versions']['158894']['date'], doc['versions']['158894']['officialUrl']),
                         ('169123', doc['versions']['169123']['date'], doc['versions']['169123']['officialUrl']))
        for ver in ('4.8b',):
            self.assertEqual((doc['versions'][ver]['date'], doc['versions'][ver]['officialUrl']), (None, None))
        for ver in ('4.8', '1.0', '1.0b', '1.0c'):
            self.assertIsNotNone(doc['versions'][ver]['date'])
            self.assertIsNone(doc['versions'][ver]['officialUrl'])
        self.assertEqual(sorted(['1.0', '1.0c', '4.8', '1.0b', '4.8b', '5.2', '5.8', '34055', '188329'], key=tvs.version_sort_key),
                         ['188329', '34055', '5.8', '5.2', '4.8b', '4.8', '1.0c', '1.0b', '1.0'])

    def test_fail_closed_mutations_and_illegal_urls(self) -> None:
        base_doc = _read_v(ROOT)
        with tempfile.TemporaryDirectory() as tmp:
            root = _copy_ws(Path(tmp) / 'urls')
            for url in (
                'http://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
                'https://ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/',
                'https://WWW.AGEOFEMPIRES.COM/news/foo/', 'https://www.ageofempires.com:/news/foo/',
                'https://www.ageofempires.com:8443/news/foo/', 'https://user:pass@www.ageofempires.com/news/foo/',
                'https://www.ageofempires.com/games/foo/', 'https://www.ageofempires.com/news/',
                'https://www.ageofempires.com/news//', 'https://www.ageofempires.com/news/foo/?',
                'https://www.ageofempires.com/news/foo/#', 'https://www.ageofempires.com/news/foo/?a=1',
                'https://www.ageofempires.com/news/foo/#bar', 'https://www.ageofempires.com/news/foo<script>',
                'https://www.ageofempires.com/news/..', 'https://www.ageofempires.com/news/foo%2e%2e/',
            ):
                with self.subTest(url=url):
                    self.assertIsNotNone(tvs.validate_official_url(url))
                    d = copy.deepcopy(base_doc)
                    d['versions']['188329']['officialUrl'] = url
                    _write_v(root, d)
                    self.assertTrue(any('officialUrl' in e for e in tvs.check_versions(root)))

            def add_shard_ver(r: Path) -> None:
                p = r / 'data/content/timelines/civs.json'
                c = json.loads(p.read_text(encoding='utf-8'))
                c['entities']['Berbers']['groups'][0]['entries'][0]['versions'].append('199999')
                p.write_text(json.dumps(c, ensure_ascii=False), encoding='utf-8')

            def dup_key(r: Path) -> None:
                p = r / 'data/content/timelines/versions.json'
                raw = p.read_text(encoding='utf-8')
                mutated, count = re.subn(r'"schemaVersion"\s*:\s*1,', '"schemaVersion":1,"schemaVersion":1,', raw, count=1)
                assert count == 1
                p.write_text(mutated, encoding='utf-8')

            doc_cases = [
                ('orphan', lambda d: d['versions'].__setitem__('199998', {'date': '2026-11-01', 'officialUrl': 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-199998/', 'source': 'ageofempires.com'}), ('199998', '孤立')),
                ('rel_order', lambda d: d['releases'].__setitem__(slice(0, 2), [d['releases'][1], d['releases'][0]]), ()),
                ('rel_regress', lambda d: d['releases'][5].__setitem__('date', '2014-01'), ('单调',)),
                ('bad_cal', lambda d: d['versions']['188329'].__setitem__('date', '2025-02-30'), ('日历',)),
                ('alias_no_note', lambda d: d['versions']['151401'].pop('note'), ('note',)),
                ('alias_158894_no_note', lambda d: d['versions']['158894'].pop('note'), ('note',)),
                ('alias_158894_url_mismatch', lambda d: d['versions']['158894'].__setitem__('officialUrl', 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/'), ('officialUrl', '169123')),
                ('alias_url_mismatch', lambda d: d['versions']['151401'].__setitem__('officialUrl', 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-188329/'), ('officialUrl', '153015')),
                ('alias_self', lambda d: d['versions']['151401'].__setitem__('resolvedVersion', '151401'), ('自指',)),
                ('alias_chain', lambda d: d['versions']['39606'].__setitem__('resolvedVersion', '36909'), ('链式',)),
                ('no_official_forged', lambda d: d['versions']['4.8b'].__setitem__('officialUrl', 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-48/'), ('4.8b', '伪造')),
                ('meta_gen', lambda d: d['meta'].__setitem__('generatedBy', 'scripts/timeline_versions_sync.py'), ('generatedBy',)),
                ('schema_bool', lambda d: d['meta'].__setitem__('schemaVersion', True), ('schemaVersion',)),
            ]
            for name, fn, tokens in doc_cases:
                with self.subTest(case=name):
                    r = _copy_ws(Path(tmp) / name)
                    d = copy.deepcopy(base_doc)
                    fn(d)
                    _write_v(r, d)
                    errs = tvs.check_versions(r)
                    self.assertTrue(errs)
                    for tok in tokens:
                        self.assertTrue(any(tok in e for e in errs))

            for name, mut, tok in (('missing', add_shard_ver, '199999'), ('dup_key', dup_key, '重复')):
                with self.subTest(case=name):
                    r = _copy_ws(Path(tmp) / name)
                    mut(r)
                    self.assertTrue(any(tok in e for e in tvs.check_versions(r)))

    def test_sync_offline_mock_filters_noise_respects_dry_run_and_sorts(self) -> None:
        with tempfile.TemporaryDirectory() as tmp:
            root = _copy_ws(Path(tmp))
            cp = root / 'data/content/timelines/civs.json'
            civs = json.loads(cp.read_text(encoding='utf-8'))
            civs['entities']['Berbers']['groups'][-1]['entries'][0]['versions'].append('199999')
            cp.write_text(json.dumps(civs, ensure_ascii=False), encoding='utf-8')
            vp = root / 'data/content/timelines/versions.json'
            before = vp.read_bytes()
            queries: list[dict[str, str]] = []

            def fetcher(params: dict[str, str]) -> list[dict]:
                queries.append(params)
                if params.get('search') != '199999':
                    return []
                mk = lambda i, dt, slug, title: {'id': i, 'date': dt, 'slug': slug, 'title': {'rendered': title}, 'link': f'https://www.ageofempires.com/news/{slug}/'}
                return [
                    mk(200001, '2026-11-10T10:00:00', 'age-of-empires-iv-patch-199999', 'Age of Empires IV — Patch 199999'),
                    mk(200002, '2026-11-11T10:00:00', 'age-of-mythology-retold-update-199999', 'Age of Mythology: Retold Update 199999'),
                    mk(200003, '2026-11-12T10:00:00', 'preview-age-of-empires-ii-definitive-edition-update-199999', 'Preview: Age of Empires II: Definitive Edition Update 199999'),
                    mk(200004, '2026-11-15T10:00:00', 'age-of-empires-ii-definitive-edition-update-199999', 'Age of Empires II: Definitive Edition &#8211; Update 199999'),
                ]

            dry_doc, dry_ch = tvs.sync_versions(root, dry_run=True, only_missing=True, fetcher=fetcher, synced_at='2026-12-06T08:00:00Z')
            self.assertEqual(vp.read_bytes(), before)
            self.assertTrue(any('199999' in line for line in dry_ch))
            self.assertEqual(dry_doc['versions']['199999'], {
                'date': '2026-11-15',
                'officialUrl': 'https://www.ageofempires.com/news/age-of-empires-ii-definitive-edition-update-199999/',
                'source': 'ageofempires.com',
            })
            written, _ = tvs.sync_versions(root, dry_run=False, only_missing=True, fetcher=fetcher, synced_at='2026-12-06T08:00:00Z')
            keys = list(written['versions'].keys())
            self.assertEqual((keys[0], keys, tvs.check_versions(root)), ('199999', sorted(keys, key=tvs.version_sort_key), []))
            self.assertTrue(any(q.get('search') == '199999' for q in queries))


if __name__ == '__main__':
    unittest.main()
