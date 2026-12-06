import json
import subprocess
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))

import dat_source  # noqa: E402
import effects_build  # noqa: E402
import units_build  # noqa: E402

SUBFORM_IDS = {1252, 1253, 1738, 1740, 1980}
EXPECTED_PAIRS = [
    (1225, 1252),
    (1227, 1253),
    (1254, 1252),
    (1255, 1253),
    (1759, 1738),
    (1761, 1740),
    (1962, 1980),
]


class UnitForms1456Test(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.units = json.loads((ROOT / 'data/game/units.json').read_text(encoding='utf-8'))
        cls.effects = json.loads((ROOT / 'data/game/effects.json').read_text(encoding='utf-8'))
        cls.civs = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        cls.unit_by_id = {u['id']: u for u in cls.units}

    def test_catalog_structure_aliases_and_combat_ability_base(self):
        # 顶层目录保持 248 且不含任何子形态，UNIT_FORM_ALIASES 保持 {42: 331}
        self.assertEqual(len(self.units), 248)
        self.assertEqual(effects_build.UNIT_FORM_ALIASES, {42: 331})

        pairs = sorted((u['id'], u['form']['id']) for u in self.units if 'form' in u)
        self.assertEqual(pairs, EXPECTED_PAIRS)
        catalog_ids = set(self.unit_by_id.keys())
        self.assertTrue(SUBFORM_IDS.isdisjoint(catalog_ids))

        # combatAbilityBase 仅覆盖 248 目录单位，不混入子形态
        ca_keys = {int(k) for k in self.effects['combatAbilityBase'].keys()}
        self.assertEqual(ca_keys, catalog_ids)
        self.assertTrue(SUBFORM_IDS.isdisjoint(ca_keys))

    def test_form_dat_fields_match_pinned_dat_when_cached(self):
        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if not dat_path.exists():
            self.skipTest('pinned .dat not cached locally')
        parsed = dat_source.parse(dat_path)
        du = parsed['Civs'][1]['Units']

        form_fields = (
            'accuracyDispersion',
            'collisionRadiusX',
            'collisionRadiusY',
            'blastDamage',
            'blastAttackLevel',
            'friendlyFireDamage',
            'totalProjectiles',
            'hasSecondaryProjectile',
            'projectilePassThrough',
            'projectilePassThroughRatio',
        )
        for u in self.units:
            form = u.get('form')
            if not form:
                continue
            fid = form['id']
            expected = units_build.enrich_form_dat_fields(du[fid], du)
            actual = {k: form[k] for k in form_fields if k in form}
            self.assertEqual(actual, expected, f'subform {fid} (owner {u["id"]}) .dat fields mismatch')

        # 具名关键字段断言：1980 9 弹丸且非直线穿透（#1919 主弹 1957 V=0）；1738/1740 溅射 0.2 / 等级 2
        f1980 = self.unit_by_id[1962]['form']
        self.assertEqual(f1980['totalProjectiles'], 9)
        self.assertNotIn('projectilePassThrough', f1980)
        self.assertNotIn('projectilePassThroughRatio', f1980)
        self.assertAlmostEqual(f1980['accuracyDispersion'], 0.65, places=4)
        for oid in (1759, 1761):
            f = self.unit_by_id[oid]['form']
            self.assertAlmostEqual(f['blastDamage'], 0.2, places=4)
            self.assertEqual(f['blastAttackLevel'], 2)
            self.assertEqual(f['friendlyFireDamage'], 1)

    def test_enrich_form_dat_fields_pass_through_ratio_synthetic(self):
        # 独立无条件单测（不依赖本地 .dat 缓存）：验证子形态对称透传 projectilePassThrough 与规范化倍率
        du = [
            None,
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 1.0},
            {
                'ProjectileHitMode': 1,
                'ProjectileVanishMode': 3,
                'ProjectileSmartMode': 2,
                'FriendlyFireDamage': 0.15000000596046448,
            },
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 1, 'ProjectileSmartMode': 0, 'FriendlyFireDamage': 1.0},
            {'ProjectileHitMode': 1, 'ProjectileVanishMode': 0, 'ProjectileSmartMode': 2, 'FriendlyFireDamage': 0.5},
        ]
        res_int = units_build.enrich_form_dat_fields({'Projectiles': [1, -1], 'CombatTasks': []}, du)
        self.assertIs(res_int.get('projectilePassThrough'), True)
        self.assertEqual(res_int.get('projectilePassThroughRatio'), 1)
        self.assertIs(type(res_int['projectilePassThroughRatio']), int)

        res_float = units_build.enrich_form_dat_fields({'Projectiles': [2, -1], 'CombatTasks': []}, du)
        self.assertIs(res_float.get('projectilePassThrough'), True)
        self.assertEqual(res_float.get('projectilePassThroughRatio'), 0.15)

        res_default = units_build.enrich_form_dat_fields({'Projectiles': [3, -1], 'CombatTasks': []}, du)
        self.assertIs(res_default.get('projectilePassThrough'), True)
        self.assertNotIn('projectilePassThroughRatio', res_default)

        res_non_pt = units_build.enrich_form_dat_fields({'Projectiles': [4, -1], 'CombatTasks': []}, du)
        self.assertNotIn('projectilePassThrough', res_non_pt)
        self.assertNotIn('projectilePassThroughRatio', res_non_pt)

    def _tech_rule_stats_for(self, tech_en: str, uid: int):
        rec = self.effects['techs'][tech_en]
        stats = []
        for rule in rec['rules']:
            if not rule.get('b') and uid in rule.get('t', ()):
                for fx in rule['fx']:
                    stats.append((fx['s'], fx.get('op', 'add'), fx['v']))
        return stats

    def test_five_subforms_effects_and_zero_parent_cross_pollution(self):
        techs = self.effects['techs']
        civs = self.effects['civs']

        # 1) 孟加拉近战战车 1738 / 1740：12 项数值科技 + 877 对掷矛手 +2；不吃骑甲/化学/弹道/846 a:24
        for fid in (1738, 1740):
            for en in (
                'Forging',
                'Iron Casting',
                'Blast Furnace',
                'Padded Archer Armor',
                'Leather Archer Armor',
                'Ring Archer Armor',
                'Bloodlines',
                'Husbandry',
                'Paiks',
            ):
                self.assertTrue(self._tech_rule_stats_for(en, fid), f'{en} should hit {fid}')
            for en in ('Fletching', 'Bodkin Arrow', 'Bracer'):
                stats = self._tech_rule_stats_for(en, fid)
                self.assertEqual(stats, [('los', 'add', 1)], f'{en} should only add +1 los to {fid}')
            for en in ('Scale Barding Armor', 'Chain Barding Armor', 'Plate Barding Armor', 'Chemistry'):
                self.assertEqual(self._tech_rule_stats_for(en, fid), [], f'{en} must not hit {fid}')
            self.assertNotIn(fid, self.effects['ballistics']['units'])

            ben_877 = [e for e in civs['Bengalis']['bonus'] if e['tech'] == 877]
            self.assertTrue(any(fid in r['t'] for e in ben_877 for r in e['rules']), f'Bengalis 877 should hit {fid}')
            ben_a24_targets = {
                uid for e in civs['Bengalis']['bonus'] for x in e['eco'] if x.get('a') == 24 for uid in (x.get('t') or ())
            }
            self.assertNotIn(fid, ben_a24_targets)

        # 父形态 1759 / 1761 绝不吃近战铁匠铺攻（零交叉污染）
        for oid in (1759, 1761):
            for en in ('Forging', 'Iron Casting', 'Blast Furnace'):
                self.assertEqual(self._tech_rule_stats_for(en, oid), [], f'parent {oid} polluted by {en}')

        # 2) 蜀战车掩护 1980：6 项数值科技 + 93 弹道学 + 1069 弩箭匣 (+3) + 1068/1072 移速
        for en in ('Husbandry', 'Scale Barding Armor', 'Chain Barding Armor', 'Plate Barding Armor', 'Chemistry', 'Siege Engineers'):
            self.assertTrue(self._tech_rule_stats_for(en, 1980), f'{en} should hit 1980')
        self.assertIn(1980, self.effects['ballistics']['units'])
        bm_eco = techs['Bolt Magazine']['eco']
        self.assertTrue(any(e['a'] == 102 and e['v'] == 3 and 1980 in e['t'] for e in bm_eco))
        self.assertTrue(any(e['a'] == 107 and e['v'] == 3 and 1980 in e['t'] for e in bm_eco))
        self.assertTrue(any(e['a'] == 102 and e['v'] == 2 and 1962 in e['t'] for e in bm_eco))
        for tid in (1068, 1072):
            shu_b = [e for e in civs['Shu']['bonus'] if e['tech'] == tid]
            self.assertTrue(any(1980 in r['t'] for e in shu_b for r in e['rules']), f'Shu {tid} should hit 1980')

        # 3) 保加利亚骑兵下马 1252 / 1253：8 项数值科技 + 90 追踪术；不吃血统/畜牧/骑甲/马镫/巴甘斯
        tracking = [g for g in self.effects['generic'] if g['tech'] == 90]
        self.assertEqual(len(tracking), 1)
        tracking_targets = {uid for r in tracking[0]['rules'] for uid in r['t']}
        for fid in (1252, 1253):
            for en in (
                'Forging',
                'Iron Casting',
                'Blast Furnace',
                'Scale Mail Armor',
                'Chain Mail Armor',
                'Plate Mail Armor',
                'Squires',
                'Arson',
            ):
                self.assertTrue(self._tech_rule_stats_for(en, fid), f'{en} should hit {fid}')
            for en in ('Bloodlines', 'Husbandry', 'Scale Barding Armor', 'Chain Barding Armor', 'Plate Barding Armor', 'Stirrups', 'Bagains'):
                self.assertEqual(self._tech_rule_stats_for(en, fid), [], f'{en} must not hit {fid}')
            self.assertIn(fid, tracking_targets)

        # 骑乘父形态 1225/1227/1254/1255 绝不吃步兵甲/护卫/纵火/追踪术
        for oid in (1225, 1227, 1254, 1255):
            for en in ('Scale Mail Armor', 'Chain Mail Armor', 'Plate Mail Armor', 'Squires', 'Arson'):
                self.assertEqual(self._tech_rule_stats_for(en, oid), [], f'parent {oid} polluted by {en}')
            self.assertNotIn(oid, tracking_targets)

    def test_cost_discounts_excludes_subforms_before_bucketing(self):
        # 1) 真实导出 costDiscounts 不含任何子形态 ID
        for civ_en, entries in self.effects['costDiscounts'].items():
            for entry in entries:
                self.assertTrue(entry['groups'], f'{civ_en} costDiscounts entry has empty groups')
                for group in entry['groups']:
                    leaked = set(group['units']) & SUBFORM_IDS
                    self.assertEqual(leaked, set(), f'{civ_en} costDiscounts leaked subforms {leaked}')

        # 2) 合成纯子形态费用命令：必须在入桶 by_idx 前跳过，不得生成空 groups 条目
        fake_civs = [{'en': 'SynthCiv', 'bonEn': ['Units cost -20% in Castle Age']}]
        fake_out = {
            'civs': {
                'SynthCiv': {
                    'bonus': [
                        {
                            'tech': 99991,
                            'age': 3,
                            'idx': 0,
                            'req': [],
                            'eco': [{'a': 100, 'op': 'mul', 'v': 0.8, 't': [1738, 1740]}],
                            'rules': [],
                        },
                    ],
                },
            },
        }
        self.assertEqual(effects_build.cost_discounts(fake_out, fake_civs), {})

    def test_data_update_coverage_script_passes(self):
        proc = subprocess.run(
            [sys.executable, str(ROOT / 'scripts/data_update_coverage.py')],
            cwd=str(ROOT),
            capture_output=True,
            text=True,
        )
        self.assertEqual(proc.returncode, 0, f'data_update_coverage.py failed:\n{proc.stdout}\n{proc.stderr}')


if __name__ == '__main__':
    unittest.main()
