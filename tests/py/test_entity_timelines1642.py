"""Offline tests for entity timelines build, parsing, zero-silent gates, and CLI check (Issue 1642)."""
from __future__ import annotations

import ast
import gzip
import importlib.util
import json
import re
import shutil
import subprocess
import sys
import tempfile
import unittest
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
LEGACY_TOKEN = '_'.join(('civ', 'history'))


def _load(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / f'{name}.py')
    assert spec and spec.loader
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


builder = _load('entity_timelines_build')
SEICING = 'https://seicing.com/html/aoe2'
DATA_IMG = 'https://data.seicing.com/seicingdepot/3fatcatpool'
WRAP = lambda body: f'<div><h1><a id="change"></a><b>更新日志</b></h1><hr>{body}</div>'


def _imports(path: Path) -> set[str]:
    out: set[str] = set()
    for n in ast.walk(ast.parse(path.read_text(encoding='utf-8'))):
        if isinstance(n, ast.Import):
            out.update(a.name for a in n.names)
        elif isinstance(n, ast.ImportFrom):
            m = n.module or ''
            out.add(m)
            out.update(f'{m}.{a.name}' if m else a.name for a in n.names)
    return out


class TestParsingAndZeroSilentGates(unittest.TestCase):
    def test_offline_isolation_and_no_legacy_refs(self) -> None:
        build_imp = _imports(ROOT / 'scripts/entity_timelines_build.py')
        cls_imp = _imports(ROOT / 'scripts/entity_timelines_classifier.py')
        self.assertIn('urllib.parse', build_imp)
        for label, imps, exact, prefs in [
            ('build', build_imp, {'urllib', 'urllib.request', 'urllib.error', 'http', 'socket', 'ssl', 'requests', 'httpx'},
             ('urllib.request.', 'urllib.error.', 'http.', 'socket.', 'ssl.', 'requests.', 'httpx.')),
            ('classifier', cls_imp, {'urllib', 'urllib.parse', 'urllib.request', 'urllib.error', 'http', 'socket', 'ssl', 'requests', 'httpx'},
             ('urllib.', 'http.', 'socket.', 'ssl.', 'requests.', 'httpx.')),
        ]:
            for mod in imps:
                self.assertNotIn(mod, exact, f'{label}: {mod}')
                self.assertFalse(any(mod.startswith(p) for p in prefs), f'{label}: {mod}')
        for rel in ('scripts/entity_timelines_build.py', 'scripts/entity_timelines_classifier.py',
                    'scripts/entity_timelines_sync.py', 'data/sources/entity_timelines/manifest.json'):
            self.assertNotIn(LEGACY_TOKEN, (ROOT / rel).read_text(encoding='utf-8'))

    def test_ayanami_icons_slicing_and_long_tail_rules(self) -> None:
        sample = (
            '// header\nlet ayanami = {\n'
            '"维京便宜战船": /*html*/`维京<br>Vikings<br>战船在封建/城堡/帝王时代便宜10%/15%/20%`,\n'
            '"重复同值": /*html*/`名称<br>说明内容`, "重复同值": /*html*/`名称<br>说明内容`,\n'
            '"箭船": /*html*/`箭船<br>旧版描述`, "箭船": /*html*/`箭船<br>全能型战船，有不俗的攻击射程`,\n'
            f'"多行": /*html*/`标题\n<br>含<img src=\'{DATA_IMG}/aoe4/tech/木.png\'>90和<img src=\'{DATA_IMG}/aoe4/tech/金.png\'>30`\n}}\nlet other = 1;\n'
        )
        parsed = builder.parse_ayanami_dict(sample)
        self.assertEqual((len(parsed), builder.ayanami_injected_html(parsed['维京便宜战船']), builder.ayanami_injected_html(parsed['箭船'])),
                         (4, '战船在封建/城堡/帝王时代便宜10%/15%/20%', '全能型战船，有不俗的攻击射程'))
        self.assertIn('木.png', builder.ayanami_injected_html(parsed['多行']))
        with self.assertRaisesRegex(ValueError, 'Conflicting duplicate ayanami key'):
            builder.parse_ayanami_dict('let ayanami = {"冲突键": `甲<br>A`, "冲突键": `甲<br>B`}')

        sec = (f'<div><H1><a id="change"></a><b><span>更新日志</span></b></H1><hr class="hrsty"><b>国王时代</b><ul>'
               f'<li><img src="{DATA_IMG}/aoe2/CivIcon-Vikings.png" width="25px">维京：<span class="维京便宜战船"></span></li>'
               f'<li><span><img src="{DATA_IMG}/aoe4/tech/肉.png">100</span>与<span class="含资源图"></span></li></ul></div>')
        snips = {'维京便宜战船': '战船在封建/城堡/帝王时代便宜10%/15%/20%',
                 '含资源图': ' '.join(f"<img src='{DATA_IMG}/aoe4/tech/{n}.png'>{v}" for n, v in [('木', 50), ('金', 40), ('石', 30), ('时间', 25)])}
        res = builder.parse_change_section(sec, f'{SEICING}/unit/战舰.html', snips)
        self.assertEqual((res['record']['status'], [e['text'] for e in res['record']['groups'][0]['entries']],
                          res['metrics']['ayanamiHits'], res['metrics']['civIconStripped'], res['metrics']['resourceIconHits']),
                         ('ok', ['维京：战船在封建/城堡/帝王时代便宜10%/15%/20%', '食物100与木材50 黄金40 石头30 时间25'],
                          2, 1, {'food': 1, 'wood': 1, 'gold': 1, 'stone': 1, 'time': 1, 'total': 5}))

        full = '<html><body><div><H1><a id="change"></a><b><span>更新日志</span></b></H1><hr>暂无</div><div><h1><a id="oth"></a></h1><ul><li>不应穿透</li></ul></div></body></html>'
        s = builder.extract_change_section_html(full)
        self.assertNotIn('id="oth"', s)
        self.assertNotIn('不应穿透', s)
        self.assertEqual(builder.parse_change_section(s, f'{SEICING}/2/丹麦.html', {})['record'],
                         {'sourceUrl': f'{SEICING}/2/丹麦.html', 'status': 'no-log', 'groups': []})

        hussar = builder.parse_change_section('<div><H1><a id="change"></a><b><span>更新日志</span></b></H1><hr>暂时还没有任何更新</div>', f'{SEICING}/unit/波兰翼骑兵.html', {})['record']
        self.assertEqual((hussar['status'], hussar['groups']), ('no-log', []))
        cart_html = WRAP('<b>公爵崛起</b><ul><li>56005版本后调整</li></ul>')
        cart = builder.parse_change_section(cart_html, f'{SEICING}/unit/贸易马车.html', {})['record']['groups'][0]
        self.assertEqual((cart['label'], cart['release']), ('公爵的崛起', 7))
        with self.assertRaisesRegex(ValueError, 'Unknown release heading'):
            builder.parse_change_section(cart_html, f'{SEICING}/unit/步弓手.html', {})
        wonder_html = WRAP('<b>蛮王崛起</b><ul><li>甲</li></ul><b>最后的可汗</b><ul><li>乙</li></ul><b>蛮王崛起</b><ul><li>丙</li></ul>')
        self.assertEqual([g['label'] for g in builder.parse_change_section(wonder_html, f'{SEICING}/buildings/世界奇观.html', {})['record']['groups']],
                         ['蛮王崛起', '最后的可汗', '印度王朝'])
        with self.assertRaisesRegex(ValueError, 'Non-ascending or duplicate release heading'):
            builder.parse_change_section(wonder_html, f'{SEICING}/buildings/城堡.html', {})
        house = builder.parse_change_section(WRAP('<b>公爵的崛起</b><ul><li>56005版本后，护甲从 0(黑暗)<br>\n            1(封建)<br>下调</li></ul>'), f'{SEICING}/buildings/房屋.html', {})
        self.assertEqual(house['record']['groups'][0]['entries'][0]['text'], '56005版本后，护甲从 0(黑暗) 1(封建) 下调')

    def test_zero_silent_error_gates(self) -> None:
        with self.assertRaisesRegex(ValueError, 'outside any <div>'):
            builder.extract_change_section_html('<html><body><a id="change"></a><div>暂无</div></body></html>')
        with self.assertRaisesRegex(ValueError, 'Duplicate id="change"'):
            builder.extract_change_section_html('<div><h1><a id="change"></a></h1>暂无</div><div><h1><a id="change"></a></h1>暂无</div>')

        u_ship, u_cn, u_dk = f'{SEICING}/unit/战舰.html', f'{SEICING}/2/中国.html', f'{SEICING}/2/丹麦.html'
        bad_cases = [
            (WRAP('<ul><li>无归属条目</li></ul>'), u_cn, {}, 'Orphan <ul>'),
            (WRAP('<b>国王时代</b><ul><li>维京：<span class="未知加成"></span></li></ul>'), u_ship, {}, 'Unmatched empty <span'),
            (WRAP('<b>国王时代</b><ul><li>维京：</li></ul>'), u_ship, {}, 'Truncated colon-ending'),
            (WRAP('<b>国王时代</b><ul><li>日本:</li></ul>'), u_ship, {}, 'Truncated colon-ending'),
            (WRAP('<b>国王时代</b><ul><li>   </li></ul>'), u_ship, {}, 'Empty <li>'),
            (WRAP(f'<b>国王时代</b><ul><li><img src="{DATA_IMG}/aoe2/CivIcon-Vikings.png">：便宜20%</li></ul>'), u_ship, {}, 'Missing civ name after CivIcon'),
            (WRAP(f'<b>国王时代</b><ul><li>测试<img src="{DATA_IMG}/aoe2/unknown.png"></li></ul>'), u_ship, {}, 'Unregistered <img>'),
            (WRAP('<b>国王时代</b><ul><li>测试<span class="badImg"></span></li></ul>'), u_ship,
             {'badImg': f'<img src="{DATA_IMG}/aoe2/chrono/fortified_outpost.webp">说明'}, 'Unregistered <img>'),
            (WRAP('<b>未知资料片</b><ul><li>改动</li></ul>'), u_cn, {}, 'Unknown release heading'),
            (WRAP('<b>征服者</b><ul><li>甲</li></ul><b>国王时代</b><ul><li>乙</li></ul>'), u_cn, {}, 'Non-ascending or duplicate release heading'),
            (WRAP('<b>国王时代</b><ul><li>甲</li></ul><b>国王时代</b><ul><li>乙</li></ul>'), u_cn, {}, 'Non-ascending or duplicate release heading'),
            (WRAP('暂无<h1><a id="oth"></a><b>杂项</b></h1><ul><li>杂项文字</li></ul>'), u_dk, {}, 'forbidden anchor'),
            (WRAP('杂项文本意外混入'), u_dk, {}, 'Unexpected no-group'),
        ]
        for html_str, url, snips, pat in bad_cases:
            with self.subTest(pat=pat, html=html_str[:40]), self.assertRaisesRegex(ValueError, pat):
                builder.parse_change_section(html_str, url, snips)

        mapped = {f'{SEICING}/unit/步弓手.html'}
        with self.assertRaisesRegex(ValueError, 'unexpected unlisted page'):
            builder.validate_index_identity('units', mapped | {f'{SEICING}/unit/新未知单位.html'}, mapped)
        with self.assertRaisesRegex(ValueError, 'missing from seicing index'):
            builder.validate_index_identity('units', set(), mapped)

    def test_versions_pending_fidelity_unit_dedup_and_release_boundary(self) -> None:
        for text, exp in [
            ('141935版本更新后，训练时间减少', ['141935']), ('185872版本补丁后，鲜卑掠骑兵成本上调', ['185872']),
            ('DE 185872：改动了成本', ['185872']), ('DE Update 185872：调整生命值', ['185872']),
            ('34055版本后削弱，36202版本后回调', ['34055', '36202']), ('34699、35584、36906、42848版本后持续调整', ['34699', '35584', '36906', '42848']),
            ('39284、42848版本后调整护甲', ['39284', '42848']), ('在（34055、36202）调整了远程护甲', ['34055', '36202']),
            ('1.0b补丁后，造船匠减少20%木材成本', ['1.0b']), ('补丁1.0c后，以-200食物和-50木材开始游戏', ['1.0c']),
            ('4.8补丁中，射箭孔更变', ['4.8']), ('4.8b版本后下调攻击', ['4.8b']), ('5.3版本后、5.8版本后调整', ['5.3', '5.8']),
            ('攻击间隔为2.0，4.8版本后改为1.93', ['4.8']), ('移动速度从1.25提升到1.35，5.3补丁后改为1.3', ['5.3']),
            ('补丁4.8，1.35移动速度', ['4.8']), ('10000，141935版本后下调', ['141935']), ('在版本101.101.36202.0中调整', []),
            ('1.0.5版本后调整', []), ('补丁1.0cd测试', []), ('版本4.8-1.5秒', ['4.8']),
            ('远程护甲是0，攻速是1.93，移动速度1.35，视野0.7，成本4800，生命值1000', []),
        ]:
            with self.subTest(text=text):
                self.assertEqual(builder.extract_versions(text), exp)

        jp_txt = '步兵在封建/城堡/帝王时代增加11%/18/33%攻击速度'
        wei_txt = '177723版本更新后，虎豹骑/精锐虎豹骑生命值从115/130下调到125，训练时间从15秒上调到18秒'
        self.assertEqual(builder.parse_change_section(WRAP(f'<b>国王时代</b><ul><li>{jp_txt}</li></ul>'), f'{SEICING}/2/日本.html', {})['record']['groups'][0]['entries'][0]['text'], jp_txt)
        wei_e = builder.parse_change_section(WRAP(f'<b>最后的酋长</b><ul><li>{wei_txt}</li></ul>'), f'{SEICING}/2/魏.html', {})['record']['groups'][0]['entries'][0]
        self.assertEqual((wei_e['text'], wei_e['versions']), (wei_txt, ['177723']))

        m = builder.load_catalog_mappings(ROOT)
        st = m['unitStats']
        self.assertEqual((st['catalogTopLevelCount'], st['catalogFormCount'], st['idToPageCount'], len(m['unitPages']), st['oneToOnePages'], st['manyToOnePages']),
                         (248, 5, 253, 173, 107, 66))
        for page, ids in [('保加利亚骑兵', ('1225', '1227', '1254', '1255', '1252', '1253')),
                          ('战车', ('1759', '1761', '1738', '1740')), ('连弩战车', ('1962', '1980'))]:
            for uid in ids:
                self.assertEqual(m['unitIdToPage'][uid], page)

        mk_audit = lambda: {'filteredEntries': [], 'emptiedGroupsRemoved': [], 'noLogConverged': [], 'calibrations': []}
        mk_rec = lambda entries, url: {'sourceUrl': url, 'status': 'ok', 'groups': [{'release': 14, 'label': '维京传奇', 'entries': entries}]}
        apply = lambda rec, a: builder.apply_release_publication_rules(rec, entity_type='units', record_key='测试页', patch_build=188329, audit=a)
        u_chief, u_t = f'{SEICING}/unit/首领.html', f'{SEICING}/unit/测试.html'

        a1 = mk_audit()
        self.assertEqual(apply(mk_rec([{'versions': [], 'text': '【待补充】版本补丁后，首领的成本从75肉55金下调到70肉50金'}], u_chief), a1),
                         {'sourceUrl': u_chief, 'status': 'no-log', 'groups': []})
        self.assertEqual((a1['filteredEntries'][0]['reasons'], a1['emptiedGroupsRemoved'][0]['removedEntries'], a1['noLogConverged']),
                         (['unreleased-placeholder'], 1, [{'entityType': 'units', 'recordKey': '测试页', 'sourceUrl': u_chief}]))
        a2 = mk_audit()
        self.assertEqual(apply(mk_rec([{'versions': ['188330'], 'text': '188330版本补丁后，测试单位生命值下调'}], u_t), a2)['status'], 'no-log')
        self.assertEqual((a2['filteredEntries'][0]['versions'], a2['filteredEntries'][0]['reasons']), (['188330'], ['future-de-patch']))
        for bad_e in [{'versions': ['185872'], 'text': '185872版本补丁后，【待补充】测试单位攻击力上调'},
                      {'versions': ['141935', '188330'], 'text': '141935、188330版本补丁后，测试单位成本调整'}]:
            with self.assertRaisesRegex(ValueError, 'Mixed released and unreleased'):
                apply(mk_rec([bad_e], u_t), mk_audit())
        keep = [{'versions': ['1.0b'], 'text': '1.0b补丁后，造船匠减少20%木材成本'}, {'versions': ['4.8'], 'text': '4.8补丁中，射箭孔更变'},
                {'versions': ['188329'], 'text': '188329版本补丁后，正式改动保留'}, {'versions': ['141935'], 'text': '141935版本更新后，正式历史保留'},
                {'versions': [], 'text': '消耗199999食物后，测试单位训练完成'}]
        a3 = mk_audit()
        out3 = apply(mk_rec(keep, u_t), a3)
        self.assertEqual((out3['status'], out3['groups'][0]['entries'], a3['filteredEntries'], a3['emptiedGroupsRemoved'], a3['noLogConverged']),
                         ('ok', keep, [], [], []))
        a4 = mk_audit()
        out4 = apply({'sourceUrl': u_t, 'status': 'ok', 'groups': [
            {'release': 14, 'label': '维京传奇', 'entries': [{'versions': [], 'text': '【待补充】版本补丁后，测试改动'}]},
            {'release': 13, 'label': '最后的酋长', 'entries': [{'versions': ['177723'], 'text': '177723版本更新后，正式改动保留'}]},
        ]}, a4)
        self.assertEqual((out4['status'], len(out4['groups']), out4['groups'][0]['release'], len(a4['emptiedGroupsRemoved']), a4['noLogConverged']),
                         ('ok', 1, 13, 1, []))

        rule = builder.ENTRY_VERSION_CALIBRATIONS[4]
        cal_idx = {(r['sourceUrl'], r['matchText']): i for i, r in enumerate(builder.ENTRY_VERSION_CALIBRATIONS)}
        hits, a5 = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS), mk_audit()
        cal_out = builder.apply_entry_version_calibrations(mk_rec([{'versions': ['185872'], 'text': rule['matchText']}], rule['sourceUrl']),
                                                           entity_type='units', record_key='蔷琵斥候', calibration_index=cal_idx, calibration_hits=hits, audit=a5)
        e5 = cal_out['groups'][0]['entries'][0]
        self.assertTrue(e5['text'].startswith('188329版本补丁后，'))
        self.assertEqual((e5['versions'], hits, a5['calibrations'][0]['fromVersion'], a5['calibrations'][0]['toVersion']),
                         (['188329'], [0, 0, 0, 0, 1], '185872', '188329'))
        ohits, oa = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS), mk_audit()
        o_out = builder.apply_entry_version_calibrations(mk_rec([{'versions': ['185872'], 'text': rule['matchText']}], f'{SEICING}/unit/骑象射手.html'),
                                                         entity_type='units', record_key='骑象射手', calibration_index=cal_idx, calibration_hits=ohits, audit=oa)
        self.assertEqual((o_out['groups'][0]['entries'][0]['text'], ohits, oa['calibrations']), (rule['matchText'], [0, 0, 0, 0, 0], []))
        for bad_hits in ([0] * len(builder.ENTRY_VERSION_CALIBRATIONS), [2, 1, 1, 1, 1]):
            with self.assertRaisesRegex(ValueError, 'exactly once'):
                builder.verify_entry_version_calibrations(bad_hits)
        builder.verify_entry_version_calibrations([1] * len(builder.ENTRY_VERSION_CALIBRATIONS))

        # issue 2745: ENTRY_TERM_NORMALIZATIONS runs in parse_change_section before release filtering
        unfiltered = builder.parse_change_section(
            WRAP('<b>维京传奇</b><ul><li>188329版本补丁后，文德尔之遗成本从500肉300金下调到250肉300金</li></ul>'),
            f'{SEICING}/2/瓦兰吉.html',
            {},
        )['record']
        unfiltered_entry = unfiltered['groups'][0]['entries'][0]
        self.assertEqual(unfiltered_entry['text'], '188329版本补丁后，文德尔传承成本从500肉300金下调到250肉300金')
        self.assertEqual(unfiltered_entry['versions'], ['188329'])
        a_norm = mk_audit()
        kept_norm = builder.apply_release_publication_rules(
            unfiltered, entity_type='civs', record_key='Varangians', patch_build=188329, audit=a_norm
        )
        self.assertEqual(kept_norm['status'], 'ok')
        self.assertNotIn('文德尔之遗', kept_norm['groups'][0]['entries'][0]['text'])
        self.assertIn('文德尔传承', kept_norm['groups'][0]['entries'][0]['text'])
        self.assertEqual(a_norm['filteredEntries'], [])

        # Filtered audit report entry is also normalized at parse stage
        rep_raw = (ROOT / 'data/reports/entity-timelines-report.json').read_text(encoding='utf-8')
        self.assertNotIn('文德尔之遗', rep_raw)
        self.assertIn('文德尔传承', rep_raw)


class TestSemanticClassificationAndBuildAudit(unittest.TestCase):
    @classmethod
    def setUpClass(cls) -> None:
        cls.outputs, cls.report = builder.build_artifacts(ROOT)
        cls.entry_index, cls.all_entries = {}, []
        for kind in ('civs', 'units', 'buildings'):
            doc = json.loads(cls.outputs[f'data/content/timelines/{kind}.json'].decode('utf-8'))
            for key, rec in (doc['pages'] if kind == 'units' else doc['entities']).items():
                for g in rec['groups']:
                    for e in g['entries']:
                        cls.entry_index[(kind, key, g['release'], e['text'])] = e
                        cls.all_entries.append((kind, key, g['release'], e))

    def test_71_golden_and_polarity_samples_plus_global_and_boundary_invariants(self) -> None:
        boundary = self.report['releaseBoundary']
        self.assertEqual((boundary['baselinePatchBuild'], len(boundary['filteredEntries']), len(boundary['emptiedGroupsRemoved']),
                          len(boundary['noLogConverged']), len(boundary['calibrations'])), (188329, 11, 8, 2, 5))
        civs_doc = json.loads(self.outputs['data/content/timelines/civs.json'].decode('utf-8'))
        units_doc = json.loads(self.outputs['data/content/timelines/units.json'].decode('utf-8'))
        self.assertEqual((civs_doc['entities']['Varangians']['status'], civs_doc['entities']['Varangians']['groups'],
                          units_doc['pages']['首领']['status'], units_doc['pages']['首领']['groups']), ('no-log', [], 'no-log', []))

        samples = [
            ('buildings', '12', 5, '追踪技术删除，封建时代后自动获得其效果', 'rework'),
            ('buildings', '12', 12, '141935版本更新后，供给科技删除', 'rework'),
            ('buildings', '12', 12, '罗马：141935版本更新后，失去纵火', 'nerf'),
            ('buildings', '12', 8, '81058版本后，供给研发时间从35秒下调到20秒', 'buff'),
            ('buildings', '12', 7, '54480版本后，升级到长剑士的食物消耗量从200下调为150', 'buff'),
            ('buildings', '12', 5, '高丽：长枪兵系木材消耗-15%，39284版本后，木材消耗-20%', 'buff'),
            ('buildings', '12', 5, '哥特：36202版本后，无法研发纵火，步兵在黑暗时代/封建时代/城堡时代/帝王时代军营单位便宜20%/25%/30%/35%，而不是封建时代之后便宜35%', 'rework'),
            ('buildings', '12', 0, '封建时代可以研发追踪', 'other'), ('buildings', '12', 1, '引入长戟兵', 'other'),
            ('buildings', '12', 5, '鞑靼：35584版本后可以研发长戟兵', 'buff'), ('buildings', '12', 8, '孟加拉：81058版本后，获得供给', 'buff'),
            ('buildings', '12', 8, '印加：81058版本后，失去供给', 'nerf'), ('buildings', '12', 8, '西班牙：81058版本后，获得每研究一个科技获得20金的加成', 'buff'),
            ('buildings', '12', 4, '埃塞俄比亚：不再免费升级到长戟兵', 'nerf'), ('buildings', '12', 3, '埃塞俄比亚：免费升级到长戟兵', 'other'),
            ('buildings', '12', 4, '马来：引入强制征兵，消除了民兵线的黄金成本', 'other'), ('buildings', '12', 5, '保加利亚：民兵系升级免费', 'other'),
            ('buildings', '12', 8, '81058版本后，引入软甲科技', 'other'),
            ('civs', 'Gurjaras', 12, '151401版本更新后，骆驼斥候训练时间从48秒下调到22秒，到达封建时代时攻击力从4上调到5', 'buff'),
            ('units', '骆驼斥候', 12, '151401版本更新后，骆驼斥候训练时间从48秒下调到22秒，到达封建时代时攻击力从4上调到5', 'buff'),
            ('civs', 'Bohemians', 10, '99311版本后，胡斯派战车生命值从180下调到160，主弹伤害从11下调到10，训练时间从21秒上调到26秒', 'nerf'),
            ('units', '胡斯派战车', 10, '99311版本后，胡斯派战车生命值从180下调到160，主弹伤害从11下调到10，训练时间从21秒上调到26秒', 'nerf'),
            ('civs', 'Aztecs', 12, '141935版本更新后，豹勇士/精锐豹勇士攻击力从10/12上调到15/19，对步兵额外伤害从10/11下调到5/6，获得晋升功能，击败军事单位+1攻击力，最大4', 'rework'),
            ('units', '豹勇士', 12, '141935版本更新后，豹勇士/精锐豹勇士攻击力从10/12上调到15/19，对步兵额外伤害从10/11下调到5/6，获得晋升功能，击败军事单位+1攻击力，最大4', 'rework'),
            ('civs', 'Jurchens', 12, '147949版本后，铁浮屠格挡冷却时间从60/50秒下调到40/30秒', 'buff'),
            ('units', '铁浮屠', 12, '147949版本后，铁浮屠格挡冷却时间从60/50秒下调到40/30秒', 'buff'),
            ('civs', 'Burmese', 8, '曼尼普尔马更名为曼尼普尔骑兵，成本从650食物400黄金下调到400食物400黄金', 'buff'),
            ('civs', 'Vikings', 14, '185872版本补丁后，龙头战舰从维京独特部队修改为北欧区域单位，名字从龙头战舰(Longboat)更变为维京长船(Longship)', 'rework'),
            ('units', '维京长船', 14, '185872版本补丁后，龙头战舰从维京独特部队修改为北欧区域单位，名字从龙头战舰(Longboat)更变为维京长船(Longship)', 'rework'),
            ('units', '战舰', 13, '169123版本更新后，战舰、大型战舰升级更名为中型战舰、重型战舰升级，影响并取代战舰、喷火船和趸船系的全部升级，不再影响爆破船系升级，中型战舰成本从230肉100金调整为150木100金，重型战舰成本从315肉400木调整为400木315金', 'rework'),
            ('civs', 'Bulgarians', 8, '81058版本后，独特部队“龙骑兵”更名为“保加利亚骑兵”', 'other'),
            ('units', '保加利亚骑兵', 8, '81058版本后，独特部队“龙骑兵”更名为“保加利亚骑兵”', 'other'),
            ('civs', 'Byzantines', 5, '建筑风格由中东修改为地中海', 'other'),
            ('civs', 'Hindustanis', 5, '42848版本后，修复了苏丹王获得黄金速度比预期更高的bug', 'other'),
            ('buildings', '70', 5, '修复了房屋在特定场合下可以攻击的bug', 'other'),
            ('buildings', '70', 5, '蒙古：修复了游牧的bug，在房屋建造完成之前删除不会提供5人口了', 'other'),
            ('civs', 'Magyars', 4, '5.5版本后，锻冶、铸铁、鼓风炉科技免费，而且不再需要铁匠铺', 'buff'),
            ('civs', 'Vietnamese', 5, '35584版本后，研发经济科技不再需要木头', 'buff'),
            ('buildings', '50', 5, '越南：35584版本后磨坊科技不再需要木材消耗', 'buff'),
            ('buildings', '50', 5, '高棉：34699版本后农民不再需要把收成的食物递交给磨坊了', 'buff'),
            ('units', '村民', 5, '高棉：34699版本后，农民不再需要交递食物，而是直接增加玩家库存，这个奖励适用于完全科技游戏，35584版本后，不再适用于完全科技游戏，36906版本后，农民工作效率-3%，42848版本后，农民工作效率-5%', 'rework'),
            ('civs', 'Chinese', 6, '44725更新之前，中国人的额外村民适用于每个城镇中心，更新后变为仅适用于一个城镇中心', 'nerf'),
            ('civs', 'Incas', 6, '44725更新之前，印加人的额外羊驼适用于每个城镇中心，更新后变为仅适用于一个城镇中心', 'nerf'),
            ('civs', 'Mayans', 6, '44725更新之前，玛雅人的额外村民适用于每个城镇中心，更新后变为仅适用于一个城镇中心', 'nerf'),
            ('civs', 'Vietnamese', 14, '185872版本补丁后，“靶场部队和火矛兵的生命值+20%”加成现在只适用于步弓手和掷矛手', 'nerf'),
            ('civs', 'Berbers', 3, '土堡不仅可以增加25%队友的城堡工作效率，自身也会增加25%效率(总计56.25%)，4.8版本后只会生效一次', 'nerf'),
            ('civs', 'Celts', 2, '凯尔特狂暴现在只增加攻城武器40%的HP', 'other'),
            ('civs', 'Ethiopians', 8, '61321版本后，从封建时代之后的时代开始游戏不会获得文明加成的额外资源', 'nerf'),
            ('units', '掷矛手', 3, '埃塞俄比亚：射击速度+15%，4.8版本后这个加成不再生效', 'nerf'),
            ('units', '精锐掷矛手', 3, '埃塞俄比亚：射击速度+15%，4.8版本后这个加成不再生效', 'nerf'),
            ('units', '村民', 5, '印度斯坦：36906版本后，渔夫工作效率+10%，不再携带额外15食物', 'rework'),
            ('civs', 'Burgundians', 7, '54480版本后，勃艮第葡萄园不再将一半食物转化为黄金，农民从耕作中获得黄金的机能保留', 'nerf'),
            ('buildings', '45', 5, '波斯：黑暗时代船坞工作效率+5%，36906版本后恢复正常', 'nerf'),
            ('civs', 'Chinese', 9, '87863版本后，科技减价效率从-10%/-15%/-20%下调到-5%/-10%/-15%', 'nerf'),
            ('buildings', '209', 13, '169123版本更新后，干船坞科技效果从+15%船只移动速度更变为船只+1远程护甲', 'rework'),
            ('civs', 'Burgundians', 8, '81058版本后，弗拉芒革命的价格从1200肉650金调整为200肉+村民数*10肉+150金+村民数*5金', 'rework'),
            ('civs', 'Koreans', 9, '87863版本后，文明奖励的“除攻城器外所有军事部队便宜20%木”修改为“射手和步兵木材费用-50%，战舰木材费用-20%”', 'rework'),
            ('civs', 'Celts', 12, '141935版本更新后，文明加成“封建时代开始，步兵移动快15%”修改为“步兵移动速度在各时代+5%/+10%/+15%/+20%”', 'rework'),
            ('civs', 'Wei', 12, '151401版本后，“每完成一项磨坊、伐木营地、采矿营地科技，获得1个村民”加成更变为“每完成一项经济科技，获得1个村民”', 'rework'),
            ('civs', 'Cumans', 5, '钦察骑射手有1.8攻击间隔时间，34055版本后他们拥有2.2攻击间隔时间', 'nerf'),
            ('units', '保加利亚骑兵', 5, '下马龙骑兵拥有1.9攻击间隔时间，34055版本后拥有2.4攻击间隔时间', 'nerf'),
            ('civs', 'Bulgarians', 5, '下马龙骑兵有1.9攻击间隔，34055版本上调到了2.4', 'nerf'),
            ('civs', 'Byzantines', 14, '185872版本补丁后，配音从中世纪拉丁语更改为中世纪希腊语', 'other'),
            ('civs', 'Burmese', 4, '曼尼普尔马提供6点对建筑的伤害，5.3版本后这个加成会分摊到建筑属性和标准建筑属性上，也就是说建筑学提供的建筑护甲不能很好地抵消这个额外伤害', 'rework'),
            ('units', '渔船', 3, '意大利：4.8补丁后，渔船不再+2视野，而是造价便宜33%', 'rework'),
            ('units', '传教士', 1, '传教士恢复速度是僧侣一半', 'other'), ('units', '僧侣', 1, '拜占庭：僧侣恢复速度+50%', 'other'),
            ('civs', 'Saracens', 10, '95810版本后，文明加成的骆驼部队生命值加成从+10上调到+25%', 'buff'),
            ('civs', 'Tatars', 5, '42848版本后，丝甲增加1近战护甲和1远程护甲，此前只增加1远程护甲', 'buff'),
            ('civs', 'Huns', 14, '185872版本补丁后，无神论现在只对敌方、中立玩家生效，效果现在可以叠加，圣物减少效果也适用于中立玩家', 'buff'),
            ('units', '炮舰', 6, '47820版本后，炮舰不再需要研发专属的科技才可以建造，只需要研发了化学就可以建造炮舰', 'buff'),
        ]
        self.assertEqual(len(samples), 71)
        for kind, key, rel, text, exp in samples:
            with self.subTest(kind=kind, key=key, rel=rel, text=text[:24]):
                entry = self.entry_index.get((kind, key, rel, text))
                self.assertIsNotNone(entry)
                self.assertEqual(entry['impact'], exp)

        r0 = [e for _, _, rel, e in self.all_entries if rel == 0]
        trk = [e for _, _, rel, e in self.all_entries if rel > 0 and re.search(r'(?:追踪|跟踪)', e['text'])]
        self.assertEqual((len(r0), all(e['impact'] == 'other' for e in r0)), (259, True))
        self.assertEqual((len(trk), all(e['impact'] == 'rework' for e in trk)), (25, True))
        self.assertEqual(Counter(e['impact'] for k, key, _, e in self.all_entries if k == 'buildings' and key == '12'),
                         Counter({'buff': 12, 'nerf': 4, 'rework': 4, 'other': 14}))

    def test_override_fallback_and_cross_entity_guards(self) -> None:
        civs_data = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        debut = builder.build_civ_zh_debut_map(civs_data, len(builder.TIMELINE_RELEASES))
        ov_idx = builder.build_impact_override_index(builder.IMPACT_OVERRIDES, release_count=len(builder.TIMELINE_RELEASES))
        hits = [0] * len(builder.IMPACT_OVERRIDES)
        call = lambda et, rk, url, rel, ver, txt: builder.classify_timeline_entry(
            entity_type=et, record_key=rk, source_url=url, release=rel, versions=ver, text=txt,
            civ_zh_debut=debut, override_index=ov_idx, override_hits=hits)
        self.assertEqual(call('buildings', '12', f'{SEICING}/buildings/兵营.html', 12, ['141935'], '141935版本更新后，供给科技删除'), ('rework', 'override', 'override_1'))
        self.assertEqual(call('buildings', '12', f'{SEICING}/buildings/兵营.html', 12, ['141935'], '罗马：141935版本更新后，失去纵火')[:2], ('nerf', 'rule'))
        self.assertNotEqual(call('buildings', '87', f'{SEICING}/buildings/靶场.html', 12, ['141935'], '141935版本更新后，供给科技删除')[1], 'override')
        self.assertNotEqual(call('buildings', '12', f'{SEICING}/buildings/兵营.html', 13, ['141935'], '141935版本更新后，供给科技删除')[1], 'override')
        self.assertEqual(hits[0], 1)

        for bad_h, pat in [([0] * len(builder.IMPACT_OVERRIDES), 'exactly once'),
                           ([2, *([1] * (len(builder.IMPACT_OVERRIDES) - 1))], 'exactly once'), ([1], 'length mismatch')]:
            with self.assertRaisesRegex(ValueError, pat):
                builder.verify_impact_overrides(bad_h)
        builder.verify_impact_overrides([1] * len(builder.IMPACT_OVERRIDES))

        base_r = {'sourceUrl': f'{SEICING}/2/中国.html', 'release': 5, 'text': '测试条目', 'impact': 'rework', 'reason': '测试理由'}
        for bad_rules, pat in [((base_r, base_r), 'Duplicate override key'), (({**base_r, 'impact': 'invalid'},), 'invalid impact'),
                               (({**base_r, 'reason': '   '},), 'non-empty reason'), (({**base_r, 'release': 99},), 'release out of range')]:
            with self.assertRaisesRegex(ValueError, pat):
                builder.build_impact_override_index(bad_rules)
        with self.assertRaisesRegex(ValueError, 'mismatch'):
            builder.build_civ_zh_debut_map(civs_data[:-1], len(builder.TIMELINE_RELEASES))

        for txt, exp in [
            ('199999版本更新后，未知新单位的机制调整为动态触发', ('rework', 'fallback_rework', 'fallback_change_verb')),
            ('199999版本更新后，某兵种行为同步到新框架', ('rework', 'fallback_rework', 'fallback_change_verb')),
            ('199999版本更新后，未知新单位的基础参数为42', ('other', 'fallback_other', 'fallback_static_statement')),
            ('未知新单位在常规对局中保持既定定位', ('other', 'fallback_other', 'fallback_static_statement')),
        ]:
            res = call('units', '未知单位', f'{SEICING}/unit/未知单位.html', 14, ['199999'], txt)
            self.assertEqual(res, exp)
            self.assertNotIn(res[0], ('buff', 'nerf'))

        self.assertEqual(self.report['semanticClassification']['crossEntityConsistency'], {
            'duplicateReleaseTextGroups': 517, 'duplicateEntriesCovered': 1568,
            'crossShardGroups': 230, 'crossShardEntriesCovered': 594, 'declaredDivergentOverrides': 0, 'undeclaredConflicts': 0,
        })
        conflict = [
            {'entityType': 'civs', 'recordKey': 'Chinese', 'sourceUrl': f'{SEICING}/2/中国.html', 'release': 10, 'text': '95810版本后，合成冲突条目', 'impact': 'buff'},
            {'entityType': 'units', 'recordKey': '诸葛弩', 'sourceUrl': f'{SEICING}/unit/诸葛弩.html', 'release': 10, 'text': '95810版本后，合成冲突条目', 'impact': 'nerf'},
        ]
        with self.assertRaisesRegex(ValueError, 'Cross-entity'):
            builder.verify_cross_entity_impact_consistency(conflict, {}, ())
        decl = (
            {'sourceUrl': f'{SEICING}/2/中国.html', 'release': 10, 'text': '95810版本后，合成冲突条目', 'impact': 'buff', 'reason': '视角甲', 'allowCrossEntityDivergence': True},
            {'sourceUrl': f'{SEICING}/unit/诸葛弩.html', 'release': 10, 'text': '95810版本后，合成冲突条目', 'impact': 'nerf', 'reason': '视角乙', 'allowCrossEntityDivergence': True},
        )
        dres = builder.verify_cross_entity_impact_consistency(conflict, builder.build_impact_override_index(decl), decl)
        self.assertEqual((dres['declaredDivergentOverrides'], dres['undeclaredConflicts']), (1, 0))

    def test_determinism_fidelity_gzip_checksums_and_cli_tamper(self) -> None:
        outputs2, _ = builder.build_artifacts(ROOT)
        self.assertEqual(self.outputs, outputs2)
        self.assertEqual(len(self.all_entries), 3473)
        for _, _, _, e in self.all_entries:
            self.assertEqual(set(e), {'versions', 'text', 'impact'})
            self.assertIn(e['impact'], builder.VALID_IMPACTS)

        manifest = json.loads((ROOT / 'data/sources/entity_timelines/manifest.json').read_text(encoding='utf-8'))
        patch_build = json.loads((ROOT / 'data/sources/data_sources.json').read_text(encoding='utf-8'))['patch']['build']
        cal_idx = {(r['sourceUrl'], r['matchText']): i for i, r in enumerate(builder.ENTRY_VERSION_CALIBRATIONS)}
        cal_hits = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS)
        dummy = {'filteredEntries': [], 'emptiedGroupsRemoved': [], 'noLogConverged': [], 'calibrations': []}
        for kind in ('civs', 'units', 'buildings'):
            snap = json.loads((ROOT / f'data/sources/entity_timelines/{kind}.json').read_text(encoding='utf-8'))
            shard = json.loads(self.outputs[f'data/content/timelines/{kind}.json'].decode('utf-8'))
            for key, rec in (shard['pages'] if kind == 'units' else shard['entities']).items():
                p = builder.parse_change_section(snap['pages'][key]['sectionHtml'], snap['pages'][key]['sourceUrl'], manifest['ayanamiSnippets'])['record']
                p = builder.apply_release_publication_rules(p, entity_type=kind, record_key=key, patch_build=patch_build, audit=dummy)
                p = builder.apply_entry_version_calibrations(p, entity_type=kind, record_key=key, calibration_index=cal_idx, calibration_hits=cal_hits, audit=dummy)
                stripped = {'sourceUrl': rec['sourceUrl'], 'status': rec['status'],
                            'groups': [{'release': g['release'], 'label': g['label'], 'entries': [{'versions': e['versions'], 'text': e['text']} for e in g['entries']]} for g in rec['groups']]}
                self.assertEqual(stripped, p, f'{kind}/{key}')

        sizes = self.report['shardSizes']
        total_gz = sum(len(gzip.compress(self.outputs[f'data/content/timelines/{k}.json'], compresslevel=9, mtime=0)) for k in ('civs', 'units', 'buildings'))
        self.assertEqual((sizes['totalGzipBytes'], sizes['maxTotalGzipBytes']), (total_gz, builder.MAX_TOTAL_GZIP_BYTES))
        self.assertLessEqual(total_gz, builder.MAX_TOTAL_GZIP_BYTES)

        sc = self.report['semanticClassification']
        dist = sc['distribution']
        self.assertEqual(sc['impacts'], list(builder.VALID_IMPACTS))
        self.assertEqual(dist, {
            'civs': {'total': 1105, 'buff': 335, 'nerf': 260, 'rework': 166, 'other': 344},
            'units': {'total': 1888, 'buff': 564, 'nerf': 235, 'rework': 257, 'other': 832},
            'buildings': {'total': 480, 'buff': 89, 'nerf': 77, 'rework': 54, 'other': 260},
            'total': {'total': 3473, 'buff': 988, 'nerf': 572, 'rework': 477, 'other': 1436},
        })
        self.assertEqual(sum(sc['sourceBreakdown'][k]['count'] for k in ('override', 'rule', 'fallback_rework', 'fallback_other')), 3473)
        self.assertEqual((len(sc['overridesApplied']), sum(i['count'] for i in sc['ruleTrace'])), (len(builder.IMPACT_OVERRIDES), 3473))

        cmd = [sys.executable, str(ROOT / 'scripts/entity_timelines_build.py'), '--check']
        self.assertEqual(subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True).returncode, 0)

        def copy_repo(dest: Path) -> None:
            for rel in ('data/game/civs.json', 'data/game/units.json', 'data/game/buildings.json',
                        'data/sources/catalog_introductions.json', 'data/sources/data_sources.json', 'data/reports/entity-timelines-report.json'):
                dst = dest / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / rel, dst)
            shutil.copytree(ROOT / 'data/sources/entity_timelines', dest / 'data/sources/entity_timelines')
            shutil.copytree(ROOT / 'data/content/timelines', dest / 'data/content/timelines')

        def tamper_shard(r: Path) -> None:
            p = r / 'data/content/timelines/civs.json'
            p.write_bytes(p.read_bytes() + b' ')

        def tamper_json(r: Path, rel: str, fn) -> None:
            p = r / rel
            d = json.loads(p.read_text(encoding='utf-8'))
            fn(d)
            p.write_text(json.dumps(d, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')

        for label, mut in [
            ('shard', tamper_shard),
            ('manifest', lambda r: tamper_json(r, 'data/sources/entity_timelines/manifest.json', lambda d: d['pages']['civs'][0].__setitem__('sectionHtmlSha256', '0' * 64))),
            ('report', lambda r: tamper_json(r, 'data/reports/entity-timelines-report.json', lambda d: d['summary']['civs'].__setitem__('catalogCount', 55))),
        ]:
            with self.subTest(tamper=label), tempfile.TemporaryDirectory() as tmp:
                tr = Path(tmp)
                copy_repo(tr)
                mut(tr)
                self.assertNotEqual(subprocess.run([*cmd, '--root', str(tr)], capture_output=True, text=True).returncode, 0)


if __name__ == '__main__':
    unittest.main()
