"""数据更新、覆盖清单、跨表对齐、stats_crosscheck、补丁差异、北京时间与开局证据预算回归校验。"""
import contextlib
import copy
import datetime
import hashlib
import io
import json
import os
import subprocess
import sys
import tempfile
import time
import unittest
from pathlib import Path
from unittest import mock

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

    def test_data_alignment_links_identity_fx_poison_death_heal_and_train_time(self):
        fx = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        links = json.loads((ROOT / 'data/sources/effects_links.json').read_text(encoding='utf-8'))
        units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        by_id = {u['id']: u for u in units}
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
        self.assertEqual(hashlib.sha256(json.dumps(non_t, sort_keys=True, separators=(',', ':')).encode()).hexdigest(), '4c6b30d6846956e9235a4cff7b5ce3e808fad80f035732eb4c599fc6961df474')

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


if __name__ == '__main__':
    unittest.main()
