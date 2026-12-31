import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / 'scripts'))
import dat_source  # noqa: E402
from effects_build import CIV_DAT  # noqa: E402

spec = importlib.util.spec_from_file_location('market_build', ROOT / 'scripts/market_build.py')
market = importlib.util.module_from_spec(spec)
spec.loader.exec_module(market)


class MarketDataTest(unittest.TestCase):
    def test_generated_data_separates_dat_from_engine_claims(self):
        data = json.loads((ROOT / 'data/game/market.json').read_text())
        rules = json.loads((ROOT / 'data/sources/market_rules.json').read_text())
        civs = json.loads((ROOT / 'data/game/civs.json').read_text())
        self.assertEqual(data['engine'], rules)
        self.assertIn('DE 188329', data['engine']['status'])
        self.assertNotIn('185872', data['engine']['status'])
        self.assertIn('未在 DE 188329 引擎逐笔实测', data['engine']['status'])
        self.assertEqual(data['meta']['datSha256'], market.DAT['sha256'])
        self.assertFalse(data['meta']['engineVerifiedInPinnedBuild'])
        self.assertEqual(data['meta']['feeResource'], 78)

        guilds_civs = data['guilds']['civs']
        all_civs = {c['en'] for c in civs}
        self.assertEqual(len(all_civs), 56)
        self.assertEqual(len(guilds_civs), 38)
        self.assertEqual(len(all_civs - set(guilds_civs)), 18)
        for excluded in ('Bulgarians', 'Japanese', 'Hindustanis', 'Saracens'):
            self.assertNotIn(excluded, guilds_civs)
        self.assertIn('Malay', guilds_civs)

        dat_path = dat_source.CACHE / f"empires2_x2_p1.{dat_source.DAT['commit'][:7]}.dat"
        if dat_path.exists():
            parsed = dat_source.parse(dat_path)
            disabled = set()
            for c in parsed['Civs'][1:]:
                eid = c['TechTreeID']
                if eid is not None and 0 <= eid < len(parsed['Effects']):
                    if any(cmd['Type'] == 102 and int(round(cmd['D'])) == 15 for cmd in parsed['Effects'][eid]['EffectCommands']):
                        disabled.add(CIV_DAT.get(c['Name'], c['Name']))
            expected = sorted(en for en in all_civs if en not in disabled)
            self.assertEqual(guilds_civs, expected)

    def test_exporter_requires_the_known_effect_civilizations(self):
        civs = json.loads((ROOT / 'data/game/civs.json').read_text())
        raw = {
            'baseFee': 0.3,
            'feeEffects': [
                {'tech': 15, 'civ': -1, 'fee': 0.15},
                {'tech': 355, 'civ': 9, 'fee': 0.05},
                {'tech': 506, 'civ': 20, 'fee': 0.1},
            ],
            'datCivs': sorted(c['en'] for c in civs),
            'guildsDisabledCivs': ['Bulgarians', 'Hindustanis', 'Japanese', 'Saracens'],
        }
        techs = json.loads((ROOT / 'data/game/techs.json').read_text())
        rules = json.loads((ROOT / 'data/sources/market_rules.json').read_text())
        built = market.build(raw, techs, rules, civs)
        self.assertEqual(built['civFees']['Saracens']['fee'], 0.05)
        self.assertEqual(built['uniqueFees']['Hindustanis']['fee'], 0.1)
        self.assertNotIn('Bulgarians', built['guilds']['civs'])
        self.assertNotIn('Japanese', built['guilds']['civs'])
        self.assertIn('Malay', built['guilds']['civs'])
        bad_civ = {**raw, 'feeEffects': [raw['feeEffects'][0], {**raw['feeEffects'][1], 'civ': 10}, raw['feeEffects'][2]]}
        with self.assertRaises(AssertionError):
            market.build(bad_civ, techs, rules, civs)

    def test_exporter_fails_closed_on_invalid_dat_civs_or_disabled_list(self):
        civs = json.loads((ROOT / 'data/game/civs.json').read_text())
        techs = json.loads((ROOT / 'data/game/techs.json').read_text())
        rules = json.loads((ROOT / 'data/sources/market_rules.json').read_text())
        base = {
            'baseFee': 0.3,
            'feeEffects': [
                {'tech': 15, 'civ': -1, 'fee': 0.15},
                {'tech': 355, 'civ': 9, 'fee': 0.05},
                {'tech': 506, 'civ': 20, 'fee': 0.1},
            ],
            'datCivs': sorted(c['en'] for c in civs),
            'guildsDisabledCivs': ['Saracens'],
        }
        cases = {
            'datCivs missing': {k: v for k, v in base.items() if k != 'datCivs'},
            'datCivs empty': {**base, 'datCivs': []},
            'datCivs wrong type': {**base, 'datCivs': {}},
            'datCivs missing catalog civ': {**base, 'datCivs': [c['en'] for c in civs if c['en'] != 'Japanese']},
            'guildsDisabledCivs missing': {k: v for k, v in base.items() if k != 'guildsDisabledCivs'},
            'guildsDisabledCivs wrong type': {**base, 'guildsDisabledCivs': 'Saracens'},
        }
        for label, payload in cases.items():
            with self.subTest(label):
                with self.assertRaises(ValueError):
                    market.build(payload, techs, rules, civs)


if __name__ == '__main__':
    unittest.main()
