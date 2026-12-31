#!/usr/bin/env python3
"""Export market fees from the pinned .dat; keep engine rules and their evidence separate.

python3 scripts/market_build.py [--check]
The proprietary .dat and parsed cache are never distributed.
"""
import sys

from dat_source import DAT
from effects_build import CIV_DAT
from py_build_common import ROOT, read_json, run_dat_dump, write_or_check_json

DUMP = r'''
import json, sys
from genieutils.datfile import DatFile
d = DatFile.parse(sys.argv[1])
disabled_guilds = []
dat_civs = []
for c in d.civs[1:]:
    eid = c.tech_tree_id
    if eid is None or eid < 0 or eid >= len(d.effects):
        continue
    dat_civs.append(c.name)
    if any(cmd.type == 102 and int(round(cmd.d)) == 15 for cmd in d.effects[eid].effect_commands):
        disabled_guilds.append(c.name)
json.dump({'baseFee': round(d.civs[1].resources[78], 6),
 'feeEffects': [{'tech': i, 'civ': t.civ, 'name': t.name,
                'fee': round(c.d, 6)} for i, t in enumerate(d.techs)
               if t.effect_id >= 0 for c in d.effects[t.effect_id].effect_commands
               if c.type == 1 and c.a == 78 and c.b == 0],
 'datCivs': sorted(dat_civs),
 'guildsDisabledCivs': sorted(disabled_guilds)}, open(sys.argv[2], 'w'))
'''


def build(raw, techs, rules, civs=None):
    fees = {r['tech']: r for r in raw['feeEffects']}
    special = next(t for t in techs if t['id'] == 506)
    assert fees[15]['civ'] == -1 and fees[355]['civ'] == 9 and fees[506]['civ'] == 20
    if civs is None:
        civs = read_json(ROOT / 'data/game/civs.json')
    raw_dat_civs = raw.get('datCivs')
    if not isinstance(raw_dat_civs, list) or not raw_dat_civs:
        raise ValueError('raw.datCivs must be a non-empty list of civilizations with valid tech trees')
    valid_tree_civs = {CIV_DAT.get(name, name) for name in raw_dat_civs}
    missing = sorted(c['en'] for c in civs if c['en'] not in valid_tree_civs)
    if missing:
        raise ValueError(f'Missing valid .dat tech tree for catalog civs: {missing}')
    raw_disabled = raw.get('guildsDisabledCivs')
    if not isinstance(raw_disabled, list):
        raise ValueError('raw.guildsDisabledCivs must be a list')
    disabled = {CIV_DAT.get(name, name) for name in raw_disabled}
    guilds_civs = sorted(c['en'] for c in civs if c['en'] not in disabled)
    return {
        'meta': {
            'generatedBy': 'scripts/market_build.py',
            'patch': DAT['patch'],
            'datCommit': DAT['commit'],
            'datSha256': DAT['sha256'],
            'feeResource': 78,
            'engineVerifiedInPinnedBuild': False,
        },
        'baseFee': raw['baseFee'],
        'guilds': {'tech': 15, 'fee': fees[15]['fee'], 'civs': guilds_civs},
        'civFees': {'Saracens': {'tech': 355, 'fee': fees[355]['fee']}},
        'uniqueFees': {c: {'tech': 506, 'name': special['zh'], 'fee': fees[506]['fee']} for c in special['civs']},
        'engine': rules,
    }


def main():
    raw = run_dat_dump(DUMP, 'market.v2', key_len=12)
    result = build(raw, read_json(ROOT / 'data/game/techs.json'), read_json(ROOT / 'data/sources/market_rules.json'))
    write_or_check_json(
        ROOT / 'data/game/market.json',
        result,
        check='--check' in sys.argv,
        stale_message='market.json is stale; run python3 scripts/market_build.py',
        compact=True,
        sort_keys=False,
    )
    print('市场数据：固定 .dat 费率及独立引擎规则配置校验通过')


if __name__ == '__main__':
    main()
