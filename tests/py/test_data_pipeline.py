"""数据更新、覆盖清单、跨表对齐、stats_crosscheck、补丁差异、北京时间与开局证据预算回归校验。"""
import contextlib
import copy
import datetime
import gzip
import hashlib
import http.client
import io
import json
import os
import shutil
import subprocess
import sys
import tempfile
import time
import unittest
import urllib.request
from pathlib import Path
from unittest import mock
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
FIXTURES = ROOT / 'data/fixtures/py/fixtures'
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import build_sim_source as bss  # noqa: E402
from dat_source import check_markers, markers_of  # noqa: E402
from data_diff import detect_patch, diff, load_dir  # noqa: E402
import data_update  # noqa: E402
import data_update_coverage as coverage  # noqa: E402
import effects_build  # noqa: E402
import icons_hires  # noqa: E402
import patch_notes  # noqa: E402
import stats_crosscheck as sc  # noqa: E402
import units_build  # noqa: E402

UTC = datetime.timezone.utc
EXAMPLE_SRC = ROOT / 'data/evidence/mayans197-source-summary.json'
HIST_PIN = {
    'repo': 'SiegeEngineers/auto-mods',
    'commit': '0c38027504532826c9922e4db77e2c1d33554291',
    'path': 'dat/empires2_x2_p1.dat',
    'sha256': '4aa2f0a719e88e5f1502517eddb27c669aeb40c2fe9d8c4f3eec7751c01e7baa',
}


class _ReachedQuery(Exception):
    """哨兵异常：用于截停已通过覆盖预检并抵达上游查询分支的更新入口。"""


def _mirror_root(
    tmp: Path,
    *,
    omit: tuple[str, ...] = (),
    overrides: dict[str, str] | None = None,
) -> Path:
    """构造隔离只读符号链接镜像，普通拷贝 data_sources.json 并隔离 scripts/.cache。"""
    overrides = dict(overrides or {})
    omit_set = set(omit) | {'scripts/.cache'}
    copy_files = {'data/sources/data_sources.json'} - omit_set - set(overrides)
    expand_dirs: set[Path] = {Path('.')}
    for rel in (*omit_set, *overrides.keys(), *copy_files):
        parent = Path(rel).parent
        while True:
            expand_dirs.add(parent)
            if parent == Path('.'):
                break
            parent = parent.parent

    def populate(rel_dir: Path) -> None:
        src_dir = ROOT if rel_dir == Path('.') else ROOT / rel_dir
        dst_dir = tmp if rel_dir == Path('.') else tmp / rel_dir
        dst_dir.mkdir(parents=True, exist_ok=True)
        for child in src_dir.iterdir():
            if rel_dir == Path('.') and child.name in ('.git', 'node_modules', 'dist'):
                continue
            child_rel = Path(child.name) if rel_dir == Path('.') else rel_dir / child.name
            child_posix = child_rel.as_posix()
            if child_posix in omit_set or child_posix in overrides:
                continue
            if child_posix in copy_files:
                (dst_dir / child.name).write_bytes(child.read_bytes())
                continue
            if child.is_dir() and child_rel in expand_dirs:
                populate(child_rel)
            else:
                (dst_dir / child.name).symlink_to(child)

    populate(Path('.'))
    for rel, content in overrides.items():
        target = tmp / rel
        target.parent.mkdir(parents=True, exist_ok=True)
        target.write_text(content, encoding='utf-8')
    return tmp


class DataPipelineTests(unittest.TestCase):
    def test_data_update_args_beijing_dates_diff_patch_notes_and_markers(self):
        # 1) --source-ref 校验 & exact ref
        with self.assertRaises(SystemExit):
            data_update.parse_args(['--source-ref', 'dat=' + 'a' * 40])
        for bad in (['dat=main'], ['dat=abcdef0'], ['dat=' + 'a' * 40, 'dat=' + 'a' * 40]):
            with self.assertRaises(SystemExit):
                data_update.parse_args(sum((['--source-ref', v] for v in bad), []))
        args = data_update.parse_args(sum((['--source-ref', f'{k}={"a" * 40}'] for k in ('dat', 'aoe2techtree', 'halfon')), []))
        self.assertEqual(set(args.source_refs), {'dat', 'aoe2techtree', 'halfon'})
        val = {'sha': 'a' * 40, 'commit': {'committer': {'date': '2026-10-27T19:58:16Z'}, 'message': 'Update 188329\n\nbody'}}
        with mock.patch('data_update.gh', return_value=val):
            self.assertEqual(data_update.frozen('SiegeEngineers/auto-mods', 'a' * 40), {'commit': 'a' * 40, 'date': '2026-10-28', 'message': 'Update 188329'})
        with mock.patch('data_update.gh', return_value=val), self.assertRaises(SystemExit):
            data_update.frozen('SiegeEngineers/auto-mods', 'b' * 40)

        # 2) 北京时间（含跨日/跨年/偏移/时区无关 & latest() 使用 committer.date）
        for ts, want in (
            ('2026-09-22T15:59:59Z', '2026-09-22'), ('2026-09-22T16:00:00Z', '2026-09-23'),
            ('2026-12-31T23:59:59Z', '2027-01-01'), ('2026-09-22T10:16:33-07:00', '2026-09-23'),
            ('2026-09-22T23:59:59+08:00', '2026-09-22'), ('2026-10-07T11:52:25Z', '2026-10-07'),
        ):
            self.assertEqual(data_update.beijing_date(ts), want, ts)
            with mock.patch.object(data_update, 'gh', return_value=[{'sha': '3' * 40, 'commit': {'committer': {'date': ts}, 'author': {'date': '2026-09-11T00:00:00Z'}, 'message': 'Update 185872'}}]):
                self.assertEqual(data_update.latest('o/r', 'p')['date'], want)
        self.assertEqual(data_update.beijing_today(datetime.datetime(2026, 9, 22, 19, 21, tzinfo=UTC)), '2026-09-23')
        self.assertEqual(data_update.beijing_today('2026-12-31T16:00:00Z'), '2027-01-01')
        with self.assertRaises(ValueError):
            data_update.beijing_today(datetime.datetime(2026, 9, 22, 19, 0))
        if hasattr(time, 'tzset'):
            old_tz = os.environ.get('TZ')
            try:
                for tz in ('UTC', 'America/Los_Angeles'):
                    os.environ['TZ'] = tz
                    time.tzset()
                    self.assertEqual(data_update.beijing_date('2026-09-22T19:21:29Z'), '2026-09-23')
            finally:
                if old_tz is None:
                    os.environ.pop('TZ', None)
                else:
                    os.environ['TZ'] = old_tz
                time.tzset()

        # 3) detect_patch / diff (含 Jarl cls & armc 变更) / patch_notes / markers
        self.assertEqual(detect_patch(['Add X', 'Implement DE Update 177723', 'update 185872 hotfix', None]), 185872)
        self.assertIsNone(detect_patch(['No build here']))
        changes = diff(load_dir(FIXTURES / 'old'), load_dir(FIXTURES / 'new'))
        self.assertEqual(([len(changes['units'][k]) for k in ('added', 'removed', 'changed')], changes['units']['added'][0]['en']), ([1, 0, 1], 'Mounted Crossbowman'))
        self.assertIn({'kind': 'newCiv', 'zh': '丹麦', 'en': 'Danes'}, changes['civBonuses'])
        self.assertEqual(json.loads(json.dumps(changes, ensure_ascii=False)), changes)
        # Jarl 护甲类差异
        j_old = [{'id': 2708, 'en': 'Jarl', 'zh': '首领', 'cls': [3, 4, 36], 'armc': [['骑兵', 0], ['英雄/国王', 0]]}]
        j_new = [{'id': 2708, 'en': 'Jarl', 'zh': '首领', 'cls': [3, 4], 'armc': [['骑兵', 0]]}]
        self.assertEqual({f['key'] for f in diff({'units': j_old}, {'units': j_new})['units']['changed'][0]['fields']}, {'cls', 'armc'})

        self.assertEqual(patch_notes.check(ROOT), [])
        srcs = {'dat': {'repo': 'o/dat', 'commit': 'a' * 40, 'date': '2026-01-02', 'sha256': 'x'}}
        with tempfile.TemporaryDirectory() as tmp:
            r = Path(tmp)
            view = patch_notes.write(patch_notes.record(200000, 188329, srcs, changes), r)
            self.assertEqual(patch_notes.check(r), [])
            view.unlink()
            self.assertEqual(len(patch_notes.check(r)), 1)
            self.assertEqual(patch_notes.check(r, fix=True), [])
        d63 = {'Civs': [{'Name': f'C{i}'} for i in range(63)], 'Techs': [{}] * 1510, 'Effects': [{}] * 1500}
        self.assertEqual(check_markers(d63, markers_of(d63)), [])
        self.assertTrue(check_markers({**d63, 'Civs': d63['Civs'][:-1]}, markers_of(d63)))

    def test_data_update_coverage_and_fail_closed(self):
        self.assertEqual(coverage.check(ROOT), [])
        self.assertTrue(any('new_bonus_build.py' in e for e in coverage.check(ROOT, extra_build_scripts=['new_bonus_build.py'])))
        manifest = json.loads((ROOT / 'data/sources/data_update_coverage.json').read_text(encoding='utf-8'))
        m_drop = copy.deepcopy(manifest)
        m_drop['orchestrated'] = [s for s in m_drop['orchestrated'] if s['script'] != 'scripts/effects_build.py']
        self.assertTrue(any('编排漂移' in e for e in coverage.check(ROOT, manifest=m_drop)))
        m_dual = copy.deepcopy(manifest)
        m_dual['costBonuses']['status'] = 'current-dual-track'
        self.assertTrue(any('unified-cost-policy' in e for e in coverage.check(ROOT, manifest=m_dual)))
        self.assertTrue(any('ghostEconomy.ts' in e for e in coverage.check(ROOT, extra_economy=['ghostEconomy.ts'])))
        sample_mech = (
            'export const CIV_MECHANISMS: Readonly<Record<string, object>> = {\n'
            '  // FakeComment: { }\n'
            '  /* BlockComment: { Alpha: {} } */\n'
            '  Alpha: { label: "NotKey: { } \\"}", nested: { Inner: 1 } },\n'
            '  Beta: { note: `x}y` },\n'
            '};\n'
        )
        self.assertEqual(coverage.mechanism_keys(sample_mech), ['Alpha', 'Beta'])
        for bad_mech in (
            'export const OTHER = { Alpha: {} };\n',
            'export const CIV_MECHANISMS = {\n  Alpha: { nested: {} },\n',
            'export const CIV_MECHANISMS = {};\n',
        ):
            with self.subTest(bad_mech=bad_mech), self.assertRaisesRegex(ValueError, '找不到 CIV_MECHANISMS'):
                coverage.mechanism_keys(bad_mech)
        src_du = (ROOT / 'scripts/data_update.py').read_text(encoding='utf-8').replace('check=True', 'check=False')
        self.assertTrue(any('失败即停' in e for e in coverage.check(ROOT, sources={'scripts/data_update.py': src_du})))
        # P2-1：civs_build 静默改写、eco_build 未登记 *_CONTEXT_TECHS 与成本策略漂移负例
        for rel, mutate, needles in (
            ('scripts/civs_build.py', lambda s: s.replace('unique-tech source changed; review civ_text_corrections.json', 'continue'), ('失败即停', 'civ_text_corrections.json')),
            ('scripts/eco_build.py', lambda s: s + '\nFOO_CONTEXT_TECHS = (1,)\n', ('漏登记：eco_build.py 的 FOO_CONTEXT_TECHS',)),
            ('src/domain/buildSim.ts', lambda s: s.replace('civDiscountFactors', 'removedCivDiscount'), ('buildSim.ts', 'civDiscountFactors')),
            ('src/domain/costDiscount.ts', lambda s: s.replace('matchCostGroup', 'removedMatch'), ('costDiscount.ts', 'matchCostGroup')),
        ):
            errs = coverage.check(ROOT, sources={rel: mutate((ROOT / rel).read_text(encoding='utf-8'))})
            self.assertTrue(any(all(n in e for n in needles) for e in errs), (rel, errs))
        with mock.patch.object(sys, 'argv', ['data_update.py']), mock.patch('data_update_coverage.check', return_value=['boom']), \
                mock.patch.object(data_update, 'latest', side_effect=AssertionError('net')), mock.patch('builtins.print'):
            with self.assertRaises(SystemExit) as ctx:
                data_update.main()
            self.assertIn('未运行生成器', str(ctx.exception))

    def test_aliases_coverage_normal_path_and_four_entries(self):
        self.assertEqual(coverage.check(ROOT), [])
        orig_real_pins = (ROOT / 'data/sources/data_sources.json').read_bytes()
        proc = subprocess.run(
            [sys.executable, '-B', str(ROOT / 'scripts/data_update_coverage.py')],
            cwd=ROOT,
            text=True,
            capture_output=True,
            check=False,
        )
        self.assertEqual(proc.returncode, 0, proc.stdout + proc.stderr)
        self.assertIn('数据更新覆盖清单：通过', proc.stdout)
        self.assertIn('未运行生成器，未下载或更新 pin', proc.stdout)
        self.assertEqual((ROOT / 'data/sources/data_sources.json').read_bytes(), orig_real_pins)

        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = _mirror_root(Path(tmp))
            tmp_src = tmp_root / 'data/sources/data_sources.json'
            tmp_cache = tmp_root / 'scripts/.cache'
            self.assertTrue(tmp_src.is_file() and not tmp_src.is_symlink())
            orig_pins = tmp_src.read_bytes()
            sources_pin = json.loads(orig_pins.decode('utf-8'))['sources']
            pin_by_repo = {row['repo']: row for row in sources_pin.values()}

            def same_latest(repo, path):
                row = pin_by_repo[repo]
                return {'commit': row['commit'], 'date': row['date'], 'message': 'Update 188329'}

            def changed_latest(repo, path):
                row = pin_by_repo[repo]
                commit = 'f' * 40 if repo == sources_pin['dat']['repo'] else row['commit']
                return {'commit': commit, 'date': row['date'], 'message': 'Update 188329'}

            def run_with_isolation(argv, *, latest_side_effect=None, frozen_side_effect=None):
                m_latest = mock.MagicMock(side_effect=latest_side_effect)
                m_frozen = mock.MagicMock(side_effect=frozen_side_effect)
                with (
                    mock.patch.object(coverage, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'SRC', tmp_src),
                    mock.patch.object(data_update, 'CACHE', tmp_cache),
                    mock.patch.object(sys, 'argv', ['data_update.py', *argv]),
                    mock.patch.object(data_update, 'latest', m_latest),
                    mock.patch.object(data_update, 'frozen', m_frozen),
                    mock.patch.object(data_update, 'gh', side_effect=AssertionError('gh')),
                    mock.patch.object(urllib.request, 'urlopen', side_effect=AssertionError('urlopen')),
                    mock.patch.object(data_update, 'run', side_effect=AssertionError('run')),
                    mock.patch.object(subprocess, 'run', side_effect=AssertionError('subprocess.run')),
                    mock.patch.object(shutil, 'copy', side_effect=AssertionError('shutil.copy')),
                    mock.patch.object(shutil, 'rmtree', side_effect=AssertionError('shutil.rmtree')),
                    mock.patch.object(patch_notes, 'write', side_effect=AssertionError('patch_notes.write')),
                    contextlib.redirect_stdout(io.StringIO()),
                ):
                    data_update.main()
                return m_latest, m_frozen

            # 1) data:status（--check）无变化退出 0
            with self.assertRaises(SystemExit) as ctx_same:
                m_latest = mock.MagicMock(side_effect=same_latest)
                with (
                    mock.patch.object(coverage, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'SRC', tmp_src),
                    mock.patch.object(data_update, 'CACHE', tmp_cache),
                    mock.patch.object(sys, 'argv', ['data_update.py', '--check']),
                    mock.patch.object(data_update, 'latest', m_latest),
                    mock.patch.object(data_update, 'frozen', side_effect=AssertionError('frozen')),
                    mock.patch.object(data_update, 'gh', side_effect=AssertionError('gh')),
                    mock.patch.object(urllib.request, 'urlopen', side_effect=AssertionError('urlopen')),
                    mock.patch.object(data_update, 'run', side_effect=AssertionError('run')),
                    mock.patch.object(subprocess, 'run', side_effect=AssertionError('subprocess.run')),
                    mock.patch.object(shutil, 'copy', side_effect=AssertionError('shutil.copy')),
                    mock.patch.object(patch_notes, 'write', side_effect=AssertionError('patch_notes.write')),
                    contextlib.redirect_stdout(io.StringIO()),
                ):
                    data_update.main()
            self.assertEqual(ctx_same.exception.code, 0)
            self.assertEqual(m_latest.call_count, 3)
            self.assertEqual(tmp_src.read_bytes(), orig_pins)
            self.assertFalse((tmp_cache / 'prev-data').exists())

            # 2) data:status（--check）有变化退出 10
            with self.assertRaises(SystemExit) as ctx_diff:
                m_latest = mock.MagicMock(side_effect=changed_latest)
                with (
                    mock.patch.object(coverage, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'ROOT', tmp_root),
                    mock.patch.object(data_update, 'SRC', tmp_src),
                    mock.patch.object(data_update, 'CACHE', tmp_cache),
                    mock.patch.object(sys, 'argv', ['data_update.py', '--check']),
                    mock.patch.object(data_update, 'latest', m_latest),
                    mock.patch.object(data_update, 'frozen', side_effect=AssertionError('frozen')),
                    mock.patch.object(data_update, 'gh', side_effect=AssertionError('gh')),
                    mock.patch.object(urllib.request, 'urlopen', side_effect=AssertionError('urlopen')),
                    mock.patch.object(data_update, 'run', side_effect=AssertionError('run')),
                    mock.patch.object(subprocess, 'run', side_effect=AssertionError('subprocess.run')),
                    mock.patch.object(shutil, 'copy', side_effect=AssertionError('shutil.copy')),
                    mock.patch.object(patch_notes, 'write', side_effect=AssertionError('patch_notes.write')),
                    contextlib.redirect_stdout(io.StringIO()),
                ):
                    data_update.main()
            self.assertEqual(ctx_diff.exception.code, 10)
            self.assertEqual(m_latest.call_count, 3)
            self.assertEqual(tmp_src.read_bytes(), orig_pins)
            self.assertFalse((tmp_cache / 'prev-data').exists())

            # 3) 普通更新与 --force：通过预检后抵达 latest() 分支即截停
            for argv in ([], ['--force']):
                with self.assertRaisesRegex(_ReachedQuery, 'latest'):
                    run_with_isolation(
                        argv,
                        latest_side_effect=_ReachedQuery('latest'),
                        frozen_side_effect=AssertionError('frozen'),
                    )
                self.assertEqual(tmp_src.read_bytes(), orig_pins)
                self.assertFalse((tmp_cache / 'prev-data').exists())

            # 4) 合法三源 --source-ref：通过预检后抵达 frozen() 分支即截停且不调 latest()
            source_ref_argv = [
                '--source-ref', 'dat=' + 'a' * 40,
                '--source-ref', 'aoe2techtree=' + 'b' * 40,
                '--source-ref', 'halfon=' + 'c' * 40,
            ]
            with self.assertRaisesRegex(_ReachedQuery, 'frozen'):
                run_with_isolation(
                    source_ref_argv,
                    latest_side_effect=AssertionError('latest'),
                    frozen_side_effect=_ReachedQuery('frozen'),
                )
            self.assertEqual(tmp_src.read_bytes(), orig_pins)
            self.assertFalse((tmp_cache / 'prev-data').exists())

    def test_aliases_coverage_evidence_anomalies_and_human_item_modes(self):
        manifest = json.loads((ROOT / coverage.MANIFEST_PATH).read_text(encoding='utf-8'))
        alias_idx, alias_item = next(
            (idx, row) for idx, row in enumerate(manifest['humanItems']) if row['id'] == 'aliases'
        )
        self.assertEqual(alias_item['path'], 'src/data/aliases.ts')
        self.assertEqual(alias_item['evidenceFile'], 'docs/DATA-UPDATE.md')
        guide_rel = alias_item['evidenceFile']
        guide_text = (ROOT / guide_rel).read_text(encoding='utf-8')
        aliases_text = (ROOT / 'src/data/aliases.ts').read_text(encoding='utf-8')

        def assert_err(errs, *needles, label=''):
            self.assertTrue(errs, f'{label}: 预期报错但返回空列表')
            self.assertTrue(
                any(all(needle in err for needle in needles) for err in errs),
                f'{label}: 缺少包含 {needles!r} 的错误，实际 {errs!r}',
            )

        # 1) humanItems 容器异常与 aliases 缺失 / 重复
        for bad_container in (None, {}, 'invalid'):
            m = copy.deepcopy(manifest)
            m['humanItems'] = bad_container
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', coverage.MANIFEST_PATH, 'humanItems', label=f'humanItems={bad_container!r}')

        m_nondict = copy.deepcopy(manifest)
        m_nondict['humanItems'].append('not-a-dict')
        assert_err(coverage.check(ROOT, manifest=m_nondict), 'humanItems[', coverage.MANIFEST_PATH, '对象', label='humanItems non-dict')

        m_missing = copy.deepcopy(manifest)
        m_missing['humanItems'] = [row for row in m_missing['humanItems'] if row['id'] != 'aliases']
        assert_err(coverage.check(ROOT, manifest=m_missing), 'aliases', 'src/data/aliases.ts', 'docs/DATA-UPDATE.md', '缺少', label='aliases missing')

        m_dup = copy.deepcopy(manifest)
        m_dup['humanItems'].append(copy.deepcopy(alias_item))
        assert_err(coverage.check(ROOT, manifest=m_dup), 'aliases', coverage.MANIFEST_PATH, '重复登记', label='aliases duplicate')

        # 2) path 错配 / 缺键 / 无效值
        m_bad_path = copy.deepcopy(manifest)
        m_bad_path['humanItems'][alias_idx]['path'] = 'src/data/index.ts'
        assert_err(coverage.check(ROOT, manifest=m_bad_path), 'aliases', 'src/data/aliases.ts', 'src/data/index.ts', '错配', label='path mismatch')

        m_no_path = copy.deepcopy(manifest)
        del m_no_path['humanItems'][alias_idx]['path']
        assert_err(coverage.check(ROOT, manifest=m_no_path), 'aliases', 'src/data/aliases.ts', 'path', '缺键', label='path missing')

        for bad_val, reason in (('', '为空串'), ('  \t\n', '为纯空白'), (None, '为 null'), (123, '不是字符串'), ([], '不是字符串'), (True, '不是字符串')):
            m = copy.deepcopy(manifest)
            m['humanItems'][alias_idx]['path'] = bad_val
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'src/data/aliases.ts', 'path', reason, label=f'path={bad_val!r}')

        # 3) evidenceFile 缺键（且不重复报回落错配） / 错配 / 无效值
        m_no_ev = copy.deepcopy(manifest)
        del m_no_ev['humanItems'][alias_idx]['evidenceFile']
        errs_no_ev = coverage.check(ROOT, manifest=m_no_ev)
        assert_err(errs_no_ev, 'aliases', 'docs/DATA-UPDATE.md', '显式指定', label='evidenceFile missing')
        self.assertFalse(any('evidenceFile 错配' in e for e in errs_no_ev), errs_no_ev)

        for bad_ev in ('README.md', 'src/data/aliases.ts'):
            m = copy.deepcopy(manifest)
            m['humanItems'][alias_idx]['evidenceFile'] = bad_ev
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'docs/DATA-UPDATE.md', bad_ev, '错配', label=f'evidenceFile={bad_ev!r}')

        for bad_val, reason in (('', '为空串'), ('  \t\n', '为纯空白'), (None, '为 null'), (123, '不是字符串'), (True, '不是字符串')):
            m = copy.deepcopy(manifest)
            m['humanItems'][alias_idx]['evidenceFile'] = bad_val
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'docs/DATA-UPDATE.md', 'evidenceFile', reason, label=f'evidenceFile={bad_val!r}')

        # 4) 维护指南表格行级绑定正例与异常（合法调序 / 删行 / 移到他节 / 子标题截断 / 正文段落 / 无关三列表 / 围栏代码块 / HTML 注释 / 表下孤行 / 移到无关条目 / 重复行 / 改项名）
        guide_lines = guide_text.splitlines()
        alias_line = next(line for line in guide_lines if '`src/data/aliases.ts`' in line)

        guide_deleted = '\n'.join(line for line in guide_lines if line != alias_line) + '\n'
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_deleted}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '找不到', label='guide row deleted')

        guide_reordered = guide_deleted.replace('| 文明类型/参考开局', f'{alias_line}\n| 文明类型/参考开局', 1)
        self.assertEqual(coverage.check(ROOT, sources={guide_rel: guide_reordered}), [])
        self.assertEqual(len(coverage.markdown_table_owner_cells(guide_reordered, coverage.ALIASES_GUIDE_SECTION, 'src/data/aliases.ts')), 1)

        sec_start = guide_deleted.index(coverage.ALIASES_GUIDE_SECTION)
        sec_end = guide_deleted.index('\n## ', sec_start + 5)

        def append_in_section(snippet: str) -> str:
            return guide_deleted[:sec_end] + '\n\n' + snippet + '\n' + guide_deleted[sec_end:]

        for case_name, snippet in (
            ('unrelated_table', f'例外情况\n\n| 编辑记录 | 位置 | 原文 |\n| --- | --- | --- |\n{alias_line}'),
            ('fenced_backticks', f'旧版示例\n\n```markdown\n{alias_line}\n```'),
            ('fenced_tildes_with_header', f'旧版示例\n\n~~~markdown\n| 项 | 文件 | 主人 |\n| --- | --- | --- |\n{alias_line}\n~~~'),
            ('html_comment_multiline', f'<!-- 原登记\n{alias_line}\n-->'),
            ('html_comment_inline', f'<!-- {alias_line} -->'),
            ('orphan_row_below_table', f'旧版登记示例\n\n{alias_line}'),
        ):
            mutated = append_in_section(snippet)
            self.assertEqual(
                coverage.markdown_table_owner_cells(mutated, coverage.ALIASES_GUIDE_SECTION, 'src/data/aliases.ts'),
                [],
                case_name,
            )
            assert_err(coverage.check(ROOT, sources={guide_rel: mutated}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '找不到', label=case_name)

        guide_other_sec = guide_deleted.replace(
            '## 故意不跑，以及主人\n',
            f'## 故意不跑，以及主人\n\n| 项 | 文件 | 主人 |\n| --- | --- | --- |\n{alias_line}\n',
            1,
        )
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_other_sec}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '找不到', label='guide row moved section')

        guide_subhead = guide_text.replace(alias_line, f'### 其他子节\n\n| 项 | 文件 | 主人 |\n| --- | --- | --- |\n{alias_line}', 1)
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_subhead}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '找不到', label='guide row under h3')

        guide_para = guide_deleted + f'\n{alias_item["ownerEvidence"]}\n'
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_para}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '找不到', label='guide prose only')

        guide_moved_row = guide_text.replace(
            alias_line,
            '| 搜索别名 | `src/data/aliases.ts` | 其他说明 |',
            1,
        ).replace(
            '开局短句非空 |',
            f'开局短句非空；{alias_item["ownerEvidence"]} |',
            1,
        )
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_moved_row}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '不匹配', label='guide prose moved to other row')

        guide_dup_row = guide_text.replace(alias_line, f'{alias_line}\n{alias_line}', 1)
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_dup_row}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '重复登记', label='guide duplicate row')

        guide_bad_label = guide_text.replace('| 搜索别名', '| 其他条目', 1)
        assert_err(coverage.check(ROOT, sources={guide_rel: guide_bad_label}), 'aliases', 'docs/DATA-UPDATE.md', 'src/data/aliases.ts', '搜索别名', label='guide wrong label')

        # 5) 隔离副本删除指南文件或删除别名源码文件
        with tempfile.TemporaryDirectory() as tmp_g:
            miss_guide_root = _mirror_root(Path(tmp_g), omit=(guide_rel,))
            assert_err(coverage.check(miss_guide_root), 'aliases', 'docs/DATA-UPDATE.md', '找不到证据文件', label='guide file missing')
        with tempfile.TemporaryDirectory() as tmp_a:
            miss_alias_root = _mirror_root(Path(tmp_a), omit=('src/data/aliases.ts',))
            assert_err(coverage.check(miss_alias_root), 'aliases', 'src/data/aliases.ts', '找不到别名源码文件', label='aliases file missing')

        # 6) 单独移除单位或科技源码来源（另一处与指南完好，互不抵消）
        unit_snippet = next(e['snippet'] for e in alias_item['sourceEvidence'] if e['scope'] == 'unit')
        tech_snippet = next(e['snippet'] for e in alias_item['sourceEvidence'] if e['scope'] == 'tech')
        assert_err(
            coverage.check(ROOT, sources={'src/data/aliases.ts': aliases_text.replace(unit_snippet, '已移除单位来源说明')}),
            'aliases', 'src/data/aliases.ts', 'unit', '#44', label='unit source removed',
        )
        assert_err(
            coverage.check(ROOT, sources={'src/data/aliases.ts': aliases_text.replace(tech_snippet, '已移除科技来源说明')}),
            'aliases', 'src/data/aliases.ts', 'tech', '#18 / #36', label='tech source removed',
        )

        # 7) owner 与 ownerEvidence 异常全矩阵
        for field in ('owner', 'ownerEvidence'):
            m_del = copy.deepcopy(manifest)
            del m_del['humanItems'][alias_idx][field]
            assert_err(coverage.check(ROOT, manifest=m_del), 'aliases', 'docs/DATA-UPDATE.md', field, '缺键', label=f'{field} missing')
            for bad_val, reason in (
                ('', '为空串'), ('   \t\n ', '为纯空白'), (None, '为 null'),
                (0, '不是字符串'), (123, '不是字符串'), (False, '不是字符串'),
                (True, '不是字符串'), ([], '不是字符串'), ({}, '不是字符串'),
            ):
                m = copy.deepcopy(manifest)
                m['humanItems'][alias_idx][field] = bad_val
                assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'docs/DATA-UPDATE.md', field, reason, label=f'{field}={bad_val!r}')
            m_mismatch = copy.deepcopy(manifest)
            m_mismatch['humanItems'][alias_idx][field] = '其他人整理'
            assert_err(coverage.check(ROOT, manifest=m_mismatch), 'aliases', 'docs/DATA-UPDATE.md', field, '不匹配', label=f'{field} mismatch')
            m_weak = copy.deepcopy(manifest)
            m_weak['humanItems'][alias_idx][field] = 'Reid'
            assert_err(coverage.check(ROOT, manifest=m_weak), 'aliases', 'docs/DATA-UPDATE.md', field, '缺少既有分工范围声明', label=f'{field} weakened')

        # 8) sourceEvidence 异常全矩阵
        m_no_se = copy.deepcopy(manifest)
        del m_no_se['humanItems'][alias_idx]['sourceEvidence']
        assert_err(coverage.check(ROOT, manifest=m_no_se), 'aliases', 'src/data/aliases.ts', 'sourceEvidence', '缺少', label='sourceEvidence missing')

        for bad_se, reason in ((None, '为 null'), ({}, '不是数组'), (123, '不是数组'), ([], '空数组')):
            m = copy.deepcopy(manifest)
            m['humanItems'][alias_idx]['sourceEvidence'] = bad_se
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'src/data/aliases.ts', 'sourceEvidence', reason, label=f'sourceEvidence={bad_se!r}')

        for drop_scope in ('unit', 'tech'):
            m = copy.deepcopy(manifest)
            m['humanItems'][alias_idx]['sourceEvidence'] = [e for e in alias_item['sourceEvidence'] if e['scope'] != drop_scope]
            assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'src/data/aliases.ts', 'sourceEvidence', drop_scope, '缺少必需', label=f'missing scope {drop_scope}')

        m_dup_scope = copy.deepcopy(manifest)
        m_dup_scope['humanItems'][alias_idx]['sourceEvidence'].append(copy.deepcopy(alias_item['sourceEvidence'][0]))
        assert_err(coverage.check(ROOT, manifest=m_dup_scope), 'aliases', 'src/data/aliases.ts', 'sourceEvidence', '重复登记', label='dup scope')

        m_bad_elem = copy.deepcopy(manifest)
        m_bad_elem['humanItems'][alias_idx]['sourceEvidence'] = ['bad-entry']
        assert_err(coverage.check(ROOT, manifest=m_bad_elem), 'aliases', 'src/data/aliases.ts', 'sourceEvidence[0]', '对象', label='non-dict sourceEvidence elem')

        for subkey in ('scope', 'snippet'):
            m_miss = copy.deepcopy(manifest)
            del m_miss['humanItems'][alias_idx]['sourceEvidence'][0][subkey]
            assert_err(coverage.check(ROOT, manifest=m_miss), 'aliases', 'src/data/aliases.ts', subkey, '缺键', label=f'se.{subkey} missing')
            for bad_val, reason in (('', '为空串'), ('  ', '为纯空白'), (None, '为 null'), (123, '不是字符串')):
                m = copy.deepcopy(manifest)
                m['humanItems'][alias_idx]['sourceEvidence'][0][subkey] = bad_val
                assert_err(coverage.check(ROOT, manifest=m), 'aliases', 'src/data/aliases.ts', subkey, reason, label=f'se.{subkey}={bad_val!r}')

        m_bad_snip = copy.deepcopy(manifest)
        m_bad_snip['humanItems'][alias_idx]['sourceEvidence'][0]['snippet'] = '#44 issuecomment-6106741314 不存在的源码片段'
        assert_err(coverage.check(ROOT, manifest=m_bad_snip), 'aliases', 'src/data/aliases.ts', 'unit', '不在', label='se snippet mismatch')

        m_weak_unit = copy.deepcopy(manifest)
        m_weak_unit['humanItems'][alias_idx]['sourceEvidence'][0]['snippet'] = '搜索别名'
        assert_err(coverage.check(ROOT, manifest=m_weak_unit), 'aliases', 'src/data/aliases.ts', 'unit', '缺少必需来源标识', label='se unit weakened')

        m_weak_tech = copy.deepcopy(manifest)
        m_weak_tech['humanItems'][alias_idx]['sourceEvidence'][1]['snippet'] = '详情与全局搜索共用'
        assert_err(coverage.check(ROOT, manifest=m_weak_tech), 'aliases', 'src/data/aliases.ts', 'tech', '缺少必需来源标识', label='se tech weakened')

        # 9) 恢复校验：真实仓库未篡改，再次通过
        self.assertEqual(coverage.check(ROOT), [])

        # 10) 保留其他人工项的默认 path 与独立 evidenceFile 两种用法
        pinyin_idx, pinyin_item = next(
            (idx, row) for idx, row in enumerate(manifest['humanItems']) if row['id'] == 'pinyin-fix'
        )
        self.assertNotIn('evidenceFile', pinyin_item)
        pinyin_src = (ROOT / pinyin_item['path']).read_text(encoding='utf-8').replace(pinyin_item['ownerEvidence'], 'removed')
        assert_err(coverage.check(ROOT, sources={pinyin_item['path']: pinyin_src}), 'pinyin-fix', pinyin_item['path'], label='default path drift')
        for field in ('owner', 'ownerEvidence'):
            for bad_val in ('', None):
                m = copy.deepcopy(manifest)
                m['humanItems'][pinyin_idx][field] = bad_val
                assert_err(coverage.check(ROOT, manifest=m), 'pinyin-fix', field, label=f'pinyin {field}={bad_val!r}')

        civ_idx, civ_item = next(
            (idx, row) for idx, row in enumerate(manifest['humanItems']) if row['id'] == 'civ-meta'
        )
        self.assertEqual(civ_item['evidenceFile'], 'scripts/civs_build.py')
        civ_ev_src = (ROOT / civ_item['evidenceFile']).read_text(encoding='utf-8').replace(civ_item['ownerEvidence'], 'removed')
        assert_err(coverage.check(ROOT, sources={civ_item['evidenceFile']: civ_ev_src}), 'civ-meta', civ_item['evidenceFile'], label='explicit evidenceFile drift')
        for bad_val in (None, ''):
            m = copy.deepcopy(manifest)
            m['humanItems'][civ_idx]['evidenceFile'] = bad_val
            assert_err(coverage.check(ROOT, manifest=m), 'civ-meta', 'evidenceFile', label=f'civ-meta evidenceFile={bad_val!r}')

    def test_data_update_fail_closed_four_entries_with_real_bad_manifest(self):
        manifest = json.loads((ROOT / coverage.MANIFEST_PATH).read_text(encoding='utf-8'))
        alias_idx, alias_item = next(
            (idx, row) for idx, row in enumerate(manifest['humanItems']) if row['id'] == 'aliases'
        )
        guide_rel = alias_item['evidenceFile']
        guide_text = (ROOT / guide_rel).read_text(encoding='utf-8')
        aliases_text = (ROOT / 'src/data/aliases.ts').read_text(encoding='utf-8')
        unit_snippet = next(e['snippet'] for e in alias_item['sourceEvidence'] if e['scope'] == 'unit')
        tech_snippet = next(e['snippet'] for e in alias_item['sourceEvidence'] if e['scope'] == 'tech')

        guide_no_row = '\n'.join(line for line in guide_text.splitlines() if '`src/data/aliases.ts`' not in line) + '\n'
        m_null_owner = copy.deepcopy(manifest)
        m_null_owner['humanItems'][alias_idx]['owner'] = None

        scenarios = (
            ('guide-row-missing', {guide_rel: guide_no_row}, 'docs/DATA-UPDATE.md'),
            ('unit-source-missing', {'src/data/aliases.ts': aliases_text.replace(unit_snippet, 'removed')}, 'unit'),
            ('tech-source-missing', {'src/data/aliases.ts': aliases_text.replace(tech_snippet, 'removed')}, 'tech'),
            ('owner-null', {coverage.MANIFEST_PATH: json.dumps(m_null_owner, ensure_ascii=False, indent=2) + '\n'}, '为 null'),
        )
        four_argvs = (
            ['--check'],
            [],
            ['--force'],
            [
                '--source-ref', 'dat=' + 'a' * 40,
                '--source-ref', 'aoe2techtree=' + 'b' * 40,
                '--source-ref', 'halfon=' + 'c' * 40,
            ],
        )

        for name, overrides, needle in scenarios:
            with tempfile.TemporaryDirectory() as tmp:
                bad_root = _mirror_root(Path(tmp), overrides=overrides)
                bad_src = bad_root / 'data/sources/data_sources.json'
                bad_cache = bad_root / 'scripts/.cache'
                orig_pins = bad_src.read_bytes()

                for argv in four_argvs:
                    buf = io.StringIO()
                    m_gh = mock.MagicMock(side_effect=AssertionError('gh'))
                    m_latest = mock.MagicMock(side_effect=AssertionError('latest'))
                    m_frozen = mock.MagicMock(side_effect=AssertionError('frozen'))
                    m_urlopen = mock.MagicMock(side_effect=AssertionError('urlopen'))
                    m_run = mock.MagicMock(side_effect=AssertionError('run'))
                    m_subproc = mock.MagicMock(side_effect=AssertionError('subprocess.run'))
                    m_copy = mock.MagicMock(side_effect=AssertionError('shutil.copy'))
                    m_rmtree = mock.MagicMock(side_effect=AssertionError('shutil.rmtree'))
                    m_pwrite = mock.MagicMock(side_effect=AssertionError('patch_notes.write'))
                    with (
                        mock.patch.object(coverage, 'ROOT', bad_root),
                        mock.patch.object(data_update, 'ROOT', bad_root),
                        mock.patch.object(data_update, 'SRC', bad_src),
                        mock.patch.object(data_update, 'CACHE', bad_cache),
                        mock.patch.object(sys, 'argv', ['data_update.py', *argv]),
                        mock.patch.object(data_update, 'gh', m_gh),
                        mock.patch.object(data_update, 'latest', m_latest),
                        mock.patch.object(data_update, 'frozen', m_frozen),
                        mock.patch.object(urllib.request, 'urlopen', m_urlopen),
                        mock.patch.object(data_update, 'run', m_run),
                        mock.patch.object(subprocess, 'run', m_subproc),
                        mock.patch.object(shutil, 'copy', m_copy),
                        mock.patch.object(shutil, 'rmtree', m_rmtree),
                        mock.patch.object(patch_notes, 'write', m_pwrite),
                        contextlib.redirect_stdout(buf),
                    ):
                        with self.assertRaises(SystemExit) as ctx:
                            data_update.main()
                    self.assertIn('数据更新覆盖清单未通过，已停止，未运行生成器', str(ctx.exception), (name, argv))
                    out = buf.getvalue()
                    self.assertIn('aliases', out, (name, argv, out))
                    self.assertIn(needle, out, (name, argv, out))
                    for spy in (m_gh, m_latest, m_frozen, m_urlopen, m_run, m_subproc, m_copy, m_rmtree, m_pwrite):
                        self.assertEqual(spy.call_count, 0, (name, argv, spy))
                    self.assertEqual(bad_src.read_bytes(), orig_pins)
                    self.assertFalse((bad_cache / 'prev-data').exists())

                if name == 'guide-row-missing':
                    cov_sub = subprocess.run(
                        [
                            sys.executable, '-B', '-c',
                            'import sys; from pathlib import Path; '
                            f'sys.path.insert(0, {str(ROOT / "scripts")!r}); '
                            'import data_update_coverage as c; '
                            f'c.ROOT = Path({str(bad_root)!r}); '
                            'c.main()',
                        ],
                        cwd=ROOT,
                        text=True,
                        capture_output=True,
                        check=False,
                    )
                    self.assertEqual(cov_sub.returncode, 1, cov_sub.stdout + cov_sub.stderr)
                    self.assertIn('aliases', cov_sub.stdout)

                    for argv in four_argvs:
                        du_sub = subprocess.run(
                            [
                                sys.executable, '-B', '-c',
                                'import sys; from pathlib import Path; '
                                f'sys.path.insert(0, {str(ROOT / "scripts")!r}); '
                                'import data_update_coverage as c, data_update as u; '
                                f'r = Path({str(bad_root)!r}); '
                                'c.ROOT = r; u.ROOT = r; '
                                'u.SRC = r / "data/sources/data_sources.json"; '
                                'u.CACHE = r / "scripts/.cache"; '
                                f'sys.argv = ["data_update.py", *{argv!r}]; '
                                'u.main()',
                            ],
                            cwd=ROOT,
                            text=True,
                            capture_output=True,
                            check=False,
                        )
                        self.assertEqual(du_sub.returncode, 1, (argv, du_sub.stdout, du_sub.stderr))
                        self.assertNotEqual(du_sub.returncode, 10)
                        self.assertIn('aliases', du_sub.stdout)
                        self.assertIn('数据更新覆盖清单未通过，已停止，未运行生成器', du_sub.stderr)

    def test_data_alignment_links_identity_fx_poison_death_heal_and_train_time(self):
        fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        links = json.loads((ROOT / 'data/sources/effects_links.json').read_text(encoding='utf-8'))
        units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        eco = json.loads((ROOT / 'data/game/eco.json').read_text(encoding='utf-8'))
        ar = json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8'))
        civs = fx['civs']
        by_tech = lambda c: {e['tech']: e for e in civs[c]['bonus']}
        # 10 国被动链接 + 46 非目标国摘要防漂移
        self.assertIsNone(links['Spanish']['-3'])
        self.assertIsNone(links['Muisca']['1363'])
        self.assertNotIn(1363, by_tech('Muisca'))
        self.assertEqual((by_tech('Italians')[-4]['idx'], by_tech('Mapuche')[1386]['idx'], by_tech('Byzantines')[-6]['idx']), (4, 4, 3))
        targets = {'Bulgarians', 'Burgundians', 'Byzantines', 'Dravidians', 'Italians', 'Mapuche', 'Poles', 'Spanish', 'Turks', 'Vietnamese'}
        non_t = {c: [[e['tech'], e['idx'], e['linked']] for e in civs[c]['bonus']] for c in sorted(civs) if c not in targets}
        self.assertEqual(hashlib.sha256(json.dumps(non_t, sort_keys=True, separators=(',', ':')).encode()).hexdigest(), 'bde50e33ffa13ac3170ec1f9e1d0b42b083e8a545eed6a12681e9e3a3f77d38a')

        # is_identity_fx 1e-3 阈值与 Herbalism excluded + direct_combat_units
        for v, want in ((1.0005, True), (1.000999, True), (1.001, False), (0.999, False)):
            self.assertIs(effects_build.is_identity_fx({'s': 'spd', 'op': 'mul', 'v': v}), want)
        self.assertEqual({en: t['excluded'] for en, t in fx['techs'].items() if 'excluded' in t}, {'Herbalism': [6, 7, 185, 1155, 2562, 2564]})
        self.assertEqual(army_research_build.direct_combat_units(
            [{'Type': 5, 'A': -1, 'B': 0, 'C': 5, 'D': 1.15}, {'Type': 5, 'A': 0, 'B': -1, 'C': 5, 'D': 0.87}, {'Type': 5, 'A': 1, 'B': -1, 'C': 9, 'D': 4 * 256 + 125}],
            [{'id': 0}, {'id': 1}], {0: {0}, 1: {1}}, [{'Class': 0}, {'Class': 0}], {5, 8, 9},
        ), {1})
        # Curare projectilePoison / deathHealAura / 248 单位训练时间防漂移
        self.assertEqual(fx['projectilePoison'], {'Curare': {'units': [4, 24, 492, 2579, 2581], 'buildings': [79, 82, 109, 234, 235]}})
        self.assertEqual(sorted(u['id'] for u in units if u.get('deathHealAura') is True), [2562, 2564])
        self.assertTrue(units_build.derive_death_heal_aura({'BloodUnitID': 1}, [{'CombatAbility': 0}, {'CombatAbility': 32}]))
        with self.assertRaises(ValueError):
            units_build.derive_death_heal_aura({'BloodUnitID': 99}, [{'CombatAbility': 0}])
        for u in units:
            eu = eco['units'][str(u['id'])]
            self.assertEqual(u['tt'], eu.get('timeAt', {}).get(str(u['b']), eu['trainTime']), u['id'])
        self.assertNotIn(6, ar['nodes']['1365']['combatUnits'])

    def test_stats_crosscheck_dual_range_and_heterogeneous_attacks(self):
        orig = sc.load_allowlist
        sc.load_allowlist = lambda *a, **k: {}
        try:
            du = [None] * 1971
            du[74] = {'HP': 40, 'LOS': 11, 'Speed': 0.96, 'Attacks': [[4, 12]], 'Armours': [[3, 0], [4, 0]], 'Range': 0.0, 'DisplayedRange': 0.0, 'ChargeType': 0, 'MinRange': 0, 'Reload': 3.5, 'Accuracy': 85, 'TrainTime': 13, 'TrainAt': [[82, 13], [12, 16]]}
            du[1968] = {**du[74], 'Attacks': [[3, 6]], 'Range': 9.0, 'DisplayedRange': 5.0, 'ChargeType': 6, 'TrainTime': 17, 'TrainAt': []}
            du[79] = {'HP': 850, 'LOS': 10, 'Speed': 0.0, 'Attacks': [[3, 5]], 'Armours': [[3, 7], [4, 1]], 'Range': 8, 'DisplayedRange': 8, 'ChargeType': 0, 'MinRange': 1, 'Reload': 2.0, 'Accuracy': 100, 'TrainTime': 80}
            d = {'Civs': [None, {'Units': du}]}
            u_ok = [{'id': 74, 'en': 'Militia', 'b': 12, 'atks': [['近战', 12]], 'atk': 12, 'hp': 40, 'ma': 0, 'pa': 0, 'rng': 0, 'minr': 0, 'rof': 3.5, 'acc': 85, 'los': 11, 'spd': 0.96, 'tt': 16},
                    {'id': 1968, 'en': 'U1968', 'atks': [['穿刺', 6]], 'atk': 6, 'hp': 40, 'ma': 0, 'pa': 0, 'rng': 5, 'rngBd': 4, 'minr': 0, 'rof': 3.5, 'acc': 85, 'los': 11, 'spd': 0.96, 'tt': 17}]
            b_ok = [{'id': 79, 'en': 'Watch Tower', 'atks': [{'classId': 3, 'amount': 5, 'label': '穿刺'}], 'atk': 5, 'hp': 850, 'ma': 1, 'pa': 7, 'rng': 8, 'minr': 1, 'rof': 2, 'los': 10}]
            with contextlib.redirect_stdout(io.StringIO()):
                self.assertEqual(sc.main(copy.deepcopy(u_ok), copy.deepcopy(b_ok), d), 0)
                u_bad = copy.deepcopy(u_ok)
                u_bad[1]['rngBd'] = 3
                self.assertEqual(sc.main(u_bad, copy.deepcopy(b_ok), d), 1)
                b_bad = copy.deepcopy(b_ok)
                b_bad[0]['atk'] = 6
                self.assertEqual(sc.main(copy.deepcopy(u_ok), b_bad, d), 1)
                sc.load_allowlist = lambda *a, **k: {('Watch Tower', 'atk'): {'reason': 't'}}
                self.assertEqual(sc.main(copy.deepcopy(u_ok), b_bad, d), 0)
        finally:
            sc.load_allowlist = orig

    def test_build_sim_source_closure_budget_and_historical_pin(self):
        techs = [{'Name': f't{i}', 'Civ': -1, 'EffectID': -1, 'RequiredTechs': [-1], 'RequiredTechCount': 0, 'ResearchLocation': -1, 'ResearchTime': 0, 'ResearchAt': [], 'Cost': []} for i in range(8)]
        techs[1].update(Civ=1, EffectID=2, RequiredTechs=[2, -1])
        techs[2].update(RequiredTechs=[1])
        techs[3].update(EffectID=3)
        data = {'Version': 'f', 'Civs': [{'Name': 'Gaia'}, {'Name': 'Mayan', 'TechTreeID': 0, 'TeamBonusID': 1}], 'Techs': techs, 'Effects': [
            {'Name': 'tree', 'EffectCommands': [{'Type': 102, 'A': -1, 'D': 3.0}]}, {'Name': 'e', 'EffectCommands': []},
            {'Name': 'b', 'EffectCommands': [{'Type': 1, 'A': 7, 'D': 50}]}, {'Name': 'c', 'EffectCommands': [{'Type': 103, 'A': 4, 'D': 0}, {'Type': 8, 'A': 5, 'D': 0}]},
        ]}
        rep, raw = bss.build(data, 'Mayans', [6, 1, 6])
        self.assertEqual((rep['closure']['ids'], [r['id'] for r in rep['selectedTechs']], rep['closure']['sha256']), ([1, 2, 3, 4, 5, 6], [1, 6], bss.fingerprint(raw['techClosure'])))
        # 闭包中被省略科技变动仍改变指纹（防遗漏）；非法文明/科技/非整数引用 fail-closed
        d_mut = copy.deepcopy(data)
        d_mut['Techs'][4]['Cost'] = [[0, 100, 1]]
        rep_mut, _ = bss.build(d_mut, 'Mayans', [6, 1, 6])
        self.assertNotEqual(rep['closure']['sha256'], rep_mut['closure']['sha256'])
        self.assertEqual(rep['selectedTechs'], rep_mut['selectedTechs'])
        with self.assertRaises(ValueError):
            bss.build(data, 'Missing')
        with self.assertRaises(ValueError):
            bss.build(data, 'Mayans', [999])
        d_frac = copy.deepcopy(data)
        d_frac['Effects'][0]['EffectCommands'][0]['D'] = 3.5
        with self.assertRaises(ValueError):
            bss.build(d_frac, 'Mayans')

        # 64 KiB 预算门禁负例：放行精确历史指纹、拒收新增/修改/缩小/删除历史大文件与超限 render
        self.assertEqual(bss.check_budget(), [])
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            p_hist = root / 'data/evidence/mayans197-source.json'
            p_hist.parent.mkdir(parents=True)
            big = b' ' * (bss.MAX_REPORT_BYTES + 1)
            p_hist.write_bytes(big)
            baseline = {p_hist.relative_to(root).as_posix(): hashlib.sha256(big).hexdigest()}
            self.assertEqual(bss.check_budget(root, baseline), [])
            p_hist.write_bytes(big + b' ')
            self.assertEqual(len(bss.check_budget(root, baseline)), 1)
            p_hist.write_bytes(b'{}\n')
            self.assertEqual(len(bss.check_budget(root, baseline)), 1)
            p_hist.unlink()
            self.assertEqual(len(bss.check_budget(root, baseline)), 1)
            p_hist.write_bytes(big)
            p_hist.with_name('new197-source.json').write_bytes(big)
            self.assertEqual(len(bss.check_budget(root, baseline)), 1)
        with self.assertRaises(ValueError):
            bss.render({'dump': 'a' * bss.MAX_REPORT_BYTES})

        # 历史固定示例与篡改 sha/commit/markers/normalizedVersion 拒收
        orig = EXAMPLE_SRC.read_bytes()
        self.assertEqual(json.loads(orig)['source'], HIST_PIN)
        h_data, h_pin = bss.load_source(EXAMPLE_SRC)
        h_rep, _ = bss.build(h_data, 'Mayans', [554], pin=h_pin)
        self.assertEqual(bss.render(h_rep), orig)
        with tempfile.TemporaryDirectory() as tmp:
            p = Path(tmp) / 'bad.json'
            for changes in ({'sha256': '0' * 64}, {'commit': bss.DAT['commit']}):
                bad = json.loads(orig)
                bad['source'].update(changes)
                p.write_text(json.dumps(bad))
                with self.assertRaisesRegex(SystemExit, 'sha256'):
                    bss.load_source(p)
            bad = json.loads(orig)
            bad['source']['markers'] = {'civs': 999}
            p.write_text(json.dumps(bad))
            with self.assertRaisesRegex(SystemExit, '标记'):
                bss.load_source(p)
            bad = json.loads(orig)
            bad['normalizedVersion'] = 'incorrect'
            p.write_text(json.dumps(bad))
            with self.assertRaisesRegex(ValueError, 'normalizedVersion'):
                bss.load_source(p)
        out_bad = subprocess.run([sys.executable, str(ROOT / 'scripts/build_sim_source.py'), '--civ', 'Mayans', '--output', 'u.json', '--raw-output', str(ROOT / 'data/evidence/full-dump.json')], text=True, capture_output=True, check=False)
        self.assertEqual(out_bad.returncode, 2)


class _IconFakeResponse:
    def __init__(self, status=200, body=b'', headers=None, *, incomplete=False):
        self.status = status
        self.code = status
        self._body = body
        self.headers = headers or {}
        self.incomplete = incomplete
        self.msg = 'fake'
        self.url = icons_hires.TREE_URL

    def read(self):
        if self.incomplete:
            raise http.client.IncompleteRead(self._body, len(self._body) + 16)
        return self._body

    def close(self):
        pass

    def getcode(self):
        return self.code

    def info(self):
        return self.headers

    def geturl(self):
        return self.url


class _IconFakeOpener:
    def __init__(self, routes):
        self.routes = dict(routes)
        self.requests = []
        self.counts = {}

    def open(self, req, timeout=None):
        self.requests.append(req)
        self.counts[req.full_url] = self.counts.get(req.full_url, 0) + 1
        outcome = self.routes[req.full_url]
        if callable(outcome):
            outcome = outcome(req)
        if isinstance(outcome, BaseException):
            raise outcome
        return outcome


class _IconStubHTTPSHandler(urllib.request.HTTPSHandler):
    def __init__(self, response):
        super().__init__()
        self.response = response
        self.calls = []

    def https_open(self, req):
        self.calls.append(req)
        return self.response


def _icon_header(mapping, name):
    return next((v for k, v in mapping.items() if k.lower() == name.lower()), None)


def _icon_png(size=(256, 256), color=(40, 80, 120, 255)):
    buf = io.BytesIO()
    Image.new('RGBA', size, color).save(buf, 'PNG')
    return buf.getvalue()


def _icon_webp(path, size=(48, 48), color=(90, 40, 20, 255)):
    path.parent.mkdir(parents=True, exist_ok=True)
    Image.new('RGBA', size, color).save(path, 'WEBP', quality=85)


def _icon_entry(path, raw):
    return {'path': path, 'type': 'blob', 'sha': icons_hires.git_blob_sha1(raw)}


def _icon_tree(entries, sha='a' * 40):
    return {'sha': sha, 'truncated': False, 'tree': entries}


def _icon_json_response(tree, *, gzip_body=False, status=200):
    body = json.dumps(tree).encode('utf-8')
    headers = {}
    if gzip_body:
        body = gzip.compress(body)
        headers['Content-Encoding'] = 'gzip'
    return _IconFakeResponse(status, body, headers)


def _icon_write_rows(root, rows_by_kind):
    for kind, rows in rows_by_kind.items():
        path = root / f'data/game/{kind}.json'
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(rows), encoding='utf-8')


def _icon_fixture(root, *, omit_flemish=False, flemish_size=(256, 256), include_flemish_fallback=False, whitelist=True, corrupt_whitelist=False):
    _icon_write_rows(root, {
        'units': [{'pic': 354, 'en': 'Flemish Militia'}],
        'techs': [{'pic': 33, 'en': 'Yeomen'}, {'pic': 147, 'en': 'Warships'}],
        'buildings': [{'pic': 2, 'en': 'Barracks'}],
    })
    raws = {
        'assets/techs/UniqueTechCastle.png': _icon_png(color=(10, 120, 40, 255)),
        'assets/buildings/Barracks.png': _icon_png(color=(20, 40, 160, 255)),
    }
    if not omit_flemish:
        raws['assets/units/FlemishMilitia.png'] = _icon_png(size=flemish_size, color=(160, 30, 30, 255))
    entries = [_icon_entry(path, raw) for path, raw in raws.items()]
    tree = _icon_tree(entries)
    if whitelist:
        target = root / 'public/img/techs/147.webp'
        if corrupt_whitelist:
            target.parent.mkdir(parents=True, exist_ok=True)
            target.write_bytes(b'not a webp')
        else:
            _icon_webp(target)
    if include_flemish_fallback:
        _icon_webp(root / 'public/img/units/354.webp')
    return tree, raws


def _icon_openers(tree, raws, *, tree_response=None, raw_overrides=None):
    tree_response = tree_response or _icon_json_response(tree)
    tree_opener = _IconFakeOpener({icons_hires.TREE_URL: tree_response})
    tree_sha = tree['sha'] if isinstance(tree, dict) and isinstance(tree.get('sha'), str) else 'a' * 40
    raw_routes = {
        f'{icons_hires.RAW_BASE}/{tree_sha}/{path}': _IconFakeResponse(200, raw)
        for path, raw in raws.items()
    }
    for url, outcome in (raw_overrides or {}).items():
        raw_routes[url] = outcome
    raw_opener = _IconFakeOpener(raw_routes)
    openers = iter((tree_opener, raw_opener))
    return tree_opener, raw_opener, lambda: next(openers)


def _icon_raw_url(tree, path):
    return f"{icons_hires.RAW_BASE}/{tree['sha']}/{path}"


class IconsHiresPipelineTests(unittest.TestCase):
    def test_token_resolution_and_unredirected_authorization_matrix(self):
        for name, env, want in (
            ('none', {}, None),
            ('blank fallback', {'GITHUB_TOKEN': ' \t ', 'GH_TOKEN': 'gh-token'}, 'gh-token'),
            ('github only', {'GITHUB_TOKEN': 'github-token'}, 'github-token'),
            ('gh only', {'GH_TOKEN': 'gh-token'}, 'gh-token'),
            ('both priority', {'GITHUB_TOKEN': 'github-token', 'GH_TOKEN': 'gh-token'}, 'github-token'),
            ('both blank', {'GITHUB_TOKEN': ' \t ', 'GH_TOKEN': ' '}, None),
        ):
            with self.subTest(name):
                self.assertEqual(icons_hires.resolve_github_token(env), want)
                tree = _icon_tree([_icon_entry('assets/units/Arambai.png', b'x')])
                opener = _IconFakeOpener({icons_hires.TREE_URL: _icon_json_response(tree)})
                icons_hires.fetch_tree(opener, env=env)
                self.assertEqual(len(opener.requests), 1)
                req = opener.requests[0]
                self.assertIsNone(_icon_header(req.headers, 'Authorization'))
                self.assertEqual(req.unredirected_hdrs.get('Authorization'), f'Bearer {want}' if want else None)
                self.assertEqual(_icon_header(req.headers, 'Accept-Encoding'), 'gzip')

    def test_redirect_blocked_once_without_token_leak_and_raw_requests_are_unauthenticated(self):
        secret = 'mock-secret-token'
        redirect = _IconFakeResponse(302, b'', {'location': 'https://raw.githubusercontent.com/denniske/aoe2companion/x.png'})
        stub = _IconStubHTTPSHandler(redirect)
        opener = urllib.request.build_opener(icons_hires._NoRedirectHandler(), stub)
        out, err = io.StringIO(), io.StringIO()
        with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
            with self.assertRaises(RuntimeError) as cm:
                icons_hires.fetch_tree(opener, env={'GH_TOKEN': secret})
        self.assertIn('redirect blocked', str(cm.exception))
        self.assertEqual(len(stub.calls), 1)
        self.assertEqual(stub.calls[0].unredirected_hdrs.get('Authorization'), f'Bearer {secret}')
        self.assertNotIn(secret, str(cm.exception) + out.getvalue() + err.getvalue())

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            raw = _icon_png()
            sha = icons_hires.git_blob_sha1(raw)
            raw_opener = _IconFakeOpener({
                f'{icons_hires.RAW_BASE}/{"b" * 40}/assets/units/FlemishMilitia.png': _IconFakeResponse(200, raw),
            })
            outcome = icons_hires.download_and_encode(
                ('units', 354, 'assets/units/FlemishMilitia.png', sha),
                tree_sha='b' * 40,
                opener=raw_opener,
                root=root,
            )
            self.assertEqual(outcome, ('units', 354, 'generated'))
            req = raw_opener.requests[0]
            self.assertEqual(req.full_url, f'{icons_hires.RAW_BASE}/{"b" * 40}/assets/units/FlemishMilitia.png')
            self.assertIsNone(_icon_header(req.headers, 'Authorization'))
            self.assertIsNone(_icon_header(req.unredirected_hdrs, 'Authorization'))
            with Image.open(root / 'public/img/units/354.webp') as img:
                img.load()
                self.assertEqual(img.size, (128, 128))

    def test_tree_json_gzip_and_fail_closed_shapes_use_single_request(self):
        good_entries = [_icon_entry('assets/units/Arambai.png', b'x')]
        good = _icon_tree(good_entries)
        cases = []
        cases.append(('plain', _icon_json_response(good), True))
        cases.append(('gzip', _icon_json_response(good, gzip_body=True), True))
        cases.append(('bad gzip', _IconFakeResponse(200, b'not-gzip', {'Content-Encoding': 'gzip'}), False))
        cases.append(('bad json', _IconFakeResponse(200, b'{'), False))
        cases.append(('top-level list', _IconFakeResponse(200, b'[]'), False))
        bad_shape_payloads = {
            'tree non-list': {**good, 'tree': {}},
            'truncated': {**good, 'truncated': True},
            'missing sha': {k: v for k, v in good.items() if k != 'sha'},
            'bad sha': {**good, 'sha': 'ABC'},
            'empty tree': {**good, 'tree': []},
        }
        for name, payload in bad_shape_payloads.items():
            cases.append((name, _icon_json_response(payload), False))
        for name, response, ok in cases:
            with self.subTest(name):
                opener = _IconFakeOpener({icons_hires.TREE_URL: response})
                if ok:
                    self.assertEqual(icons_hires.fetch_tree(opener)['sha'], good['sha'])
                else:
                    with self.assertRaises(Exception):
                        icons_hires.fetch_tree(opener)
                self.assertEqual(len(opener.requests), 1)

    def test_tree_http_and_stream_failures_use_single_request(self):
        good = _icon_tree([_icon_entry('assets/units/Arambai.png', b'x')])
        for status in (206, 403, 500, 502):
            with self.subTest(f'status {status}'):
                opener = _IconFakeOpener({icons_hires.TREE_URL: _IconFakeResponse(status, json.dumps(good).encode())})
                with self.assertRaises(Exception):
                    icons_hires.fetch_tree(opener)
                self.assertEqual(len(opener.requests), 1)
        for name, outcome in (
            ('HTTPError 403', urllib.error.HTTPError(icons_hires.TREE_URL, 403, 'forbidden', {}, None)),
            ('HTTPError 500', urllib.error.HTTPError(icons_hires.TREE_URL, 500, 'server', {}, None)),
            ('URLError', urllib.error.URLError('offline')),
        ):
            with self.subTest(name):
                opener = _IconFakeOpener({icons_hires.TREE_URL: outcome})
                with self.assertRaises(Exception):
                    icons_hires.fetch_tree(opener)
                self.assertEqual(len(opener.requests), 1)
        with self.subTest('IncompleteRead'):
            opener = _IconFakeOpener({icons_hires.TREE_URL: _IconFakeResponse(200, b'partial', incomplete=True)})
            with self.assertRaises(http.client.IncompleteRead):
                icons_hires.fetch_tree(opener)
            self.assertEqual(len(opener.requests), 1)

    def test_tree_entry_metadata_empty_match_and_directory_failure_block_image_stage(self):
        raw = _icon_png()
        for entry in (
            {'path': 'assets/units/Arambai.png', 'type': 'tree', 'sha': icons_hires.git_blob_sha1(raw)},
            {'path': 'assets/units/Arambai.png', 'type': 'blob', 'sha': 'zzzz'},
        ):
            with self.subTest(entry):
                with self.assertRaises(RuntimeError):
                    icons_hires.index_tree(_icon_tree([entry]))

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            _icon_write_rows(root, {'units': [{'pic': 354, 'en': 'Flemish Militia'}], 'techs': [], 'buildings': []})
            unrelated = _icon_tree([_icon_entry('assets/units/Unrelated.png', raw)])
            with self.assertRaisesRegex(RuntimeError, 'no matching'):
                icons_hires.plan_icon_jobs(unrelated, root)

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            tree, raws = _icon_fixture(root)
            tree_opener, raw_opener, factory = _icon_openers(
                tree,
                raws,
                tree_response=_IconFakeResponse(500, b'server error'),
            )
            with self.assertRaises(RuntimeError):
                icons_hires.main(root, opener_factory=factory, env={})
            self.assertEqual(len(tree_opener.requests), 1)
            self.assertEqual(len(raw_opener.requests), 0)

    def test_successful_offline_rebuild_whitelist_fallback_and_credential_isolation(self):
        secret = 'fixture-secret-token'
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            tree, raws = _icon_fixture(root)
            tree_opener, raw_opener, factory = _icon_openers(tree, raws)
            out, err = io.StringIO(), io.StringIO()
            with contextlib.redirect_stdout(out), contextlib.redirect_stderr(err):
                self.assertEqual(icons_hires.main(root, opener_factory=factory, env={'GH_TOKEN': secret}), 0)
            self.assertEqual(len(tree_opener.requests), 1)
            self.assertEqual(tree_opener.requests[0].unredirected_hdrs.get('Authorization'), f'Bearer {secret}')
            self.assertGreaterEqual(len(raw_opener.requests), 3)
            for req in raw_opener.requests:
                self.assertIsNone(_icon_header(req.headers, 'Authorization'))
                self.assertIsNone(_icon_header(req.unredirected_hdrs, 'Authorization'))
                self.assertIn(f'/{"a" * 40}/', req.full_url)
            self.assertNotIn(secret, out.getvalue() + err.getvalue())
            for kind, pic in (('units', 354), ('techs', 33), ('buildings', 2)):
                with Image.open(root / f'public/img/{kind}/{pic}.webp') as img:
                    img.load()
                    self.assertEqual(img.size, (128, 128))
            with Image.open(root / 'public/img/techs/147.webp') as img:
                img.load()
                self.assertEqual(img.size, (48, 48))
            self.assertIn('generated=1', out.getvalue())
            self.assertIn('unmatched=1', out.getvalue())

    def test_uncaught_worker_failure_exits_nonzero(self):
        code = r"""
import sys
import tempfile
from pathlib import Path
sys.path.insert(0, 'scripts')
sys.path.insert(0, '.')
import icons_hires
from tests.py.test_data_pipeline import _IconFakeResponse, _icon_fixture, _icon_openers, _icon_raw_url

with tempfile.TemporaryDirectory() as td:
    root = Path(td)
    tree, raws = _icon_fixture(root)
    overrides = {
        _icon_raw_url(tree, path): _IconFakeResponse(200, raw + b'x')
        for path, raw in raws.items()
    }
    tree_opener, raw_opener, factory = _icon_openers(tree, raws, raw_overrides=overrides)
    icons_hires.main(td, opener_factory=factory, env={})
"""
        cp = subprocess.run([sys.executable, '-B', '-c', code], cwd=ROOT, capture_output=True, text=True, timeout=20)
        self.assertNotEqual(cp.returncode, 0)
        self.assertIn('blob sha mismatch', cp.stderr)

    def test_image_failures_propagate_through_main_thread_without_retry(self):
        target = 'assets/units/FlemishMilitia.png'
        for name in ('status 206', 'status 404', 'status 500', 'IncompleteRead', 'sha mismatch', 'corrupt png'):
            with self.subTest(name), tempfile.TemporaryDirectory() as td:
                root = Path(td)
                tree, raws = _icon_fixture(root)
                url = _icon_raw_url(tree, target)
                overrides = {}
                if name.startswith('status'):
                    status = int(name.rsplit(' ', 1)[1])
                    overrides[url] = _IconFakeResponse(status, raws[target])
                elif name == 'IncompleteRead':
                    overrides[url] = _IconFakeResponse(200, raws[target], incomplete=True)
                elif name == 'sha mismatch':
                    other = _icon_png(color=(1, 2, 3, 255))
                    overrides[url] = _IconFakeResponse(200, other)
                else:
                    corrupt = b'not a png'
                    overrides[url] = _IconFakeResponse(200, corrupt)
                    for entry in tree['tree']:
                        if entry['path'] == target:
                            entry['sha'] = icons_hires.git_blob_sha1(corrupt)
                tree_opener, raw_opener, factory = _icon_openers(tree, raws, raw_overrides=overrides)
                with contextlib.redirect_stdout(io.StringIO()):
                    with self.assertRaises(Exception):
                        icons_hires.main(root, opener_factory=factory, env={})
                self.assertEqual(raw_opener.counts.get(url, 0), 1)

    def test_flemish_militia_deleted_upstream_is_blocked_despite_stale_units_354_webp(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            tree, raws = _icon_fixture(root, omit_flemish=True)
            _icon_webp(root / 'public/img/units/354.webp', size=(128, 128))
            tree_opener, raw_opener, factory = _icon_openers(tree, raws)
            with self.assertRaisesRegex(RuntimeError, r'units/354'):
                icons_hires.main(root, opener_factory=factory, env={})
            self.assertEqual(len(tree_opener.requests), 1)
            self.assertEqual(len(raw_opener.requests), 0)

    def test_whitelist_and_low_resolution_retained_icons_must_exist_and_decode(self):
        for mode in ('missing whitelist', 'corrupt whitelist'):
            with self.subTest(mode), tempfile.TemporaryDirectory() as td:
                root = Path(td)
                tree, raws = _icon_fixture(root, whitelist=(mode == 'corrupt whitelist'), corrupt_whitelist=(mode == 'corrupt whitelist'))
                tree_opener, raw_opener, factory = _icon_openers(tree, raws)
                with contextlib.redirect_stdout(io.StringIO()):
                    with self.assertRaises(RuntimeError):
                        icons_hires.main(root, opener_factory=factory, env={})

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            tree, raws = _icon_fixture(root, flemish_size=(100, 100), include_flemish_fallback=True)
            tree_opener, raw_opener, factory = _icon_openers(tree, raws)
            out = io.StringIO()
            with contextlib.redirect_stdout(out):
                self.assertEqual(icons_hires.main(root, opener_factory=factory, env={}), 0)
            self.assertIn('low_res_skipped=1', out.getvalue())
            with Image.open(root / 'public/img/units/354.webp') as img:
                img.load()
                self.assertEqual(img.size, (48, 48))

        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            tree, raws = _icon_fixture(root, flemish_size=(100, 100), include_flemish_fallback=False)
            tree_opener, raw_opener, factory = _icon_openers(tree, raws)
            with contextlib.redirect_stdout(io.StringIO()):
                with self.assertRaisesRegex(RuntimeError, 'missing'):
                    icons_hires.main(root, opener_factory=factory, env={})

    def test_accounting_rejects_incomplete_classification(self):
        with self.assertRaises(RuntimeError):
            icons_hires.reconcile_counts(
                {'units': 1, 'techs': 0, 'buildings': 0},
                [],
                [],
                {'units': [], 'techs': [], 'buildings': []},
            )


if __name__ == '__main__':
    unittest.main()
