"""#1877：.dat 属性 a=115（BlastDamage，溅射伤害）导出与跨管线归类回归测试。

覆盖：
1. scripts/effects_build.py ECO_ATTR[115] == '溅射伤害'（不进 ATTR）与 scripts/army_research_build.py combat_attrs 含 115，零硬编码科技/文明 ID；
2. army_research_build.direct_combat_units 与 build() 对纯 C=115 命令（按单位 A>=0 与按类 A=-1,B=12，Type 0/4/5）的纯合成校验；
3. 已提交 data/game/effects.json 精确不变量：仅 Vendel Legacy 含 a=115（顺序追加 4 条 set -5 命中 38/283/569/1813），其余 55 国与全部文明/团队加成零污染；
4. 本地缓存固定 DE 188329 .dat 时全量扫描 1,500 效果 / 1,510 科技 / 63 文明交叉核验。
"""
import inspect
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import army_research_build  # noqa: E402
import dat_source  # noqa: E402
import effects_build  # noqa: E402

VENDEL_UNITS = [38, 283, 569, 1813]


class EffectsBlastDamage1877Tests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.army_research = json.loads((ROOT / 'data/game/army_research.json').read_text(encoding='utf-8'))
        cls.techs = json.loads((ROOT / 'data/game/techs.json').read_text(encoding='utf-8'))
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.tech_by_id = {t['id']: t for t in cls.techs}
        cls.unit_ids = {u['id'] for u in cls.units}

    def test_scripts_register_attr_115_without_hardcoding(self):
        self.assertEqual(effects_build.ECO_ATTR.get(115), '溅射伤害')
        self.assertNotIn(115, effects_build.ATTR)
        ar_src = inspect.getsource(army_research_build.build)
        combat_line = next(line for line in ar_src.splitlines() if 'combat_attrs =' in line)
        self.assertRegex(combat_line, r'\b115\b')

        eff_src = (ROOT / 'scripts/effects_build.py').read_text(encoding='utf-8')
        ar_full = (ROOT / 'scripts/army_research_build.py').read_text(encoding='utf-8')
        for forbidden in ('1473', 'Vendel Legacy', 'Varangians'):
            self.assertNotRegex(eff_src, rf'\b{forbidden}\b', f'effects_build.py must not hardcode {forbidden}')
            self.assertNotRegex(ar_full, rf'\b{forbidden}\b', f'army_research_build.py must not hardcode {forbidden}')

    def test_synthetic_attr_115_only_tech_collects_combat_units(self):
        max_uid = max(self.unit_ids) + 1
        dat_units = [
            {'Class': 0, 'Projectiles': [-1, -1], 'ChargeProjectile': -1, 'ChargeEvent': 0, 'RechargeRate': 0, 'Transform': -1}
            for _ in range(max_uid)
        ]
        for uid in (38, 283, 569):
            dat_units[uid]['Class'] = 12
        fake_dat = {
            'Techs': [
                {'Name': 'Synth115Unit', 'EffectID': 0, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 82, 'ResearchTime': 40, 'Cost': []},
                {'Name': 'Synth115Class', 'EffectID': 1, 'Civ': -1, 'RequiredTechs': [], 'RequiredTechCount': 0, 'ResearchLocation': 82, 'ResearchTime': 40, 'Cost': []},
            ],
            'Effects': [
                {
                    'Name': 'Eff115Unit',
                    'EffectCommands': [
                        {'Type': 0, 'A': 38, 'B': -1, 'C': 115, 'D': -5.0},
                        {'Type': 4, 'A': 283, 'B': -1, 'C': 115, 'D': -2.0},
                        {'Type': 5, 'A': 1813, 'B': -1, 'C': 115, 'D': 1.5},
                        {'Type': 0, 'A': 569, 'B': -1, 'C': 999, 'D': -5.0},  # unknown attr ignored
                    ],
                },
                {
                    'Name': 'Eff115Class',
                    'EffectCommands': [
                        {'Type': 0, 'A': -1, 'B': 12, 'C': 115, 'D': -5.0},
                    ],
                },
            ],
            'Civs': [
                {'Name': 'Gaia', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': dat_units},
                {'Name': 'Byzantine', 'TechTreeID': -1, 'TeamBonusID': -1, 'Units': dat_units},
            ],
            'BuildTech': {},
        }
        built = army_research_build.build(fake_dat)
        self.assertEqual(built['nodes']['0']['combatUnits'], [38, 283, 1813])
        self.assertEqual(built['nodes']['1']['combatUnits'], [38, 283, 569])

    def test_committed_effects_json_has_exact_vendel_legacy_attr_115_entries(self):
        techs = self.effects['techs']
        hit_techs = sorted(
            en for en, rec in techs.items()
            if any(e.get('a') == 115 for e in rec.get('eco', []))
        )
        self.assertEqual(hit_techs, ['Vendel Legacy'])

        vendel = techs['Vendel Legacy']
        self.assertEqual(vendel['id'], 1473)
        self.assertEqual(vendel['rules'], [])
        expected_eco = [
            {'a': 22, 'op': 'add', 'v': 0.5, 't': [uid], 'cls': None, 'unit': uid}
            for uid in VENDEL_UNITS
        ] + [
            {'a': 115, 'op': 'set', 'v': -5, 't': [uid], 'cls': None, 'unit': uid}
            for uid in VENDEL_UNITS
        ]
        self.assertEqual(vendel['eco'], expected_eco)

        # Zero civ bonus / conditional / team bonus hits on a=115 across all 56 civs
        for civ_en, cre in self.effects['civs'].items():
            for bucket in ('bonus', 'conditional'):
                for ent in cre.get(bucket) or ():
                    bad = [e for e in ent.get('eco') or () if e.get('a') == 115]
                    self.assertEqual(bad, [], f'Unexpected a=115 in {civ_en}.{bucket}: {bad}')
            team_bad = [e for e in (cre.get('team') or {}).get('eco') or () if e.get('a') == 115]
            self.assertEqual(team_bad, [], f'Unexpected a=115 in {civ_en}.team: {team_bad}')

        self.assertEqual(self.army_research['nodes']['1473']['combatUnits'], VENDEL_UNITS)

    def test_matches_pinned_dat_full_scan_when_cached(self):
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if not dat_path.exists():
            self.skipTest('pinned .dat not cached locally')
        parsed = dat_source.parse(dat_path)
        du = parsed['Civs'][1]['Units']
        at = parsed['Techs']
        ae = parsed['Effects']

        by_class = {}
        for uid in self.unit_ids:
            by_class.setdefault(du[uid]['Class'], []).append(uid)

        # Full scan of all 1,500 effects for C == 115
        all_effect_hits = sorted(
            eid for eid, eff in enumerate(ae)
            if any(cmd['C'] == 115 for cmd in eff['EffectCommands'])
        )
        self.assertEqual(all_effect_hits, [1123, 1261, 1274, 1473])

        # Verify 0 civ tech-tree / team-bonus commands touch C == 115 on catalog units
        for civ in parsed['Civs'][1:]:
            for key in ('TechTreeID', 'TeamBonusID'):
                eid = civ.get(key, -1)
                if 0 <= eid < len(ae):
                    for cmd in ae[eid]['EffectCommands']:
                        if cmd['Type'] in (0, 4, 5) and cmd['C'] == 115:
                            targets = [cmd['A']] if cmd['A'] >= 0 else by_class.get(cmd['B'], [])
                            hit = [u for u in targets if u in self.unit_ids]
                            self.assertEqual(hit, [], f"Unexpected civ bonus hit {civ['Name']} {key} {cmd}")

        # Full scan of all 1,510 techs for catalog hits on C == 115
        catalog_hits = {}
        for tid, tech in enumerate(at):
            eid = tech['EffectID']
            if not (0 <= eid < len(ae)):
                continue
            hits = set()
            for cmd in ae[eid]['EffectCommands']:
                if cmd['Type'] in (0, 4, 5) and cmd['C'] == 115:
                    targets = [cmd['A']] if cmd['A'] >= 0 else by_class.get(cmd['B'], [])
                    hits.update(u for u in targets if u in self.unit_ids)
            if hits and tid in self.tech_by_id:
                catalog_hits[tid] = sorted(hits)

        self.assertEqual(catalog_hits, {1473: VENDEL_UNITS})


if __name__ == '__main__':
    unittest.main()
