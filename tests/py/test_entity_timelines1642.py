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


def load_module(name: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / 'scripts' / f'{name}.py')
    assert spec is not None and spec.loader is not None
    mod = importlib.util.module_from_spec(spec)
    spec.loader.exec_module(mod)
    return mod


builder = load_module('entity_timelines_build')


class TestOfflineIsolation(unittest.TestCase):
    def test_build_script_has_zero_network_imports_and_allows_urllib_parse(self) -> None:
        source = (ROOT / 'scripts/entity_timelines_build.py').read_text(encoding='utf-8')
        tree = ast.parse(source)
        forbidden_exact = {'urllib', 'urllib.request', 'urllib.error', 'http', 'socket', 'ssl', 'requests', 'httpx'}
        forbidden_prefixes = ('urllib.request.', 'urllib.error.', 'http.', 'socket.', 'ssl.', 'requests.', 'httpx.')

        imported_modules: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imported_modules.add(alias.name)
            elif isinstance(node, ast.ImportFrom):
                mod = node.module or ''
                imported_modules.add(mod)
                for alias in node.names:
                    imported_modules.add(f'{mod}.{alias.name}' if mod else alias.name)

        self.assertIn('urllib.parse', imported_modules)
        for mod in imported_modules:
            self.assertNotIn(mod, forbidden_exact, f'Forbidden network import in build script: {mod}')
            for prefix in forbidden_prefixes:
                self.assertFalse(mod.startswith(prefix), f'Forbidden network import in build script: {mod}')

    def test_classifier_script_has_zero_network_imports(self) -> None:
        source = (ROOT / 'scripts/entity_timelines_classifier.py').read_text(encoding='utf-8')
        tree = ast.parse(source)
        forbidden_exact = {'urllib', 'urllib.parse', 'urllib.request', 'urllib.error', 'http', 'socket', 'ssl', 'requests', 'httpx'}
        forbidden_prefixes = ('urllib.', 'http.', 'socket.', 'ssl.', 'requests.', 'httpx.')

        imported_modules: set[str] = set()
        for node in ast.walk(tree):
            if isinstance(node, ast.Import):
                for alias in node.names:
                    imported_modules.add(alias.name)
            elif isinstance(node, ast.ImportFrom):
                mod = node.module or ''
                imported_modules.add(mod)
                for alias in node.names:
                    imported_modules.add(f'{mod}.{alias.name}' if mod else alias.name)

        for mod in imported_modules:
            self.assertNotIn(mod, forbidden_exact, f'Forbidden network import in classifier: {mod}')
            for prefix in forbidden_prefixes:
                self.assertFalse(mod.startswith(prefix), f'Forbidden network import in classifier: {mod}')

    def test_zero_legacy_history_reference_across_scripts_and_manifest(self) -> None:
        targets = [
            ROOT / 'scripts/entity_timelines_build.py',
            ROOT / 'scripts/entity_timelines_classifier.py',
            ROOT / 'scripts/entity_timelines_sync.py',
            ROOT / 'data/sources/entity_timelines/manifest.json',
        ]
        for path in targets:
            text = path.read_text(encoding='utf-8')
            self.assertNotIn(LEGACY_TOKEN, text, f'Unexpected legacy path reference in {path}')


class TestAyanamiAndIcons(unittest.TestCase):
    def test_parse_ayanami_dict_handles_no_semicolon_comments_multiline_and_duplicates(self) -> None:
        sample_js = """
        // header comment
        let ayanami = {
            "维京便宜战船": /*html*/`维京<br>Vikings<br>战船在封建/城堡/帝王时代便宜10%/15%/20%`,
            "重复同值": /*html*/`名称<br>说明内容`,
            "重复同值": /*html*/`名称<br>说明内容`,
            "箭船": /*html*/`箭船<br>旧版描述`,
            "箭船": /*html*/`箭船<br>全能型战船，有不俗的攻击射程`,
            "多行": /*html*/`标题
<br>含<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/木.png'>90和<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/金.png'>30`
        }
        let other = 1;
        """
        parsed = builder.parse_ayanami_dict(sample_js)
        self.assertEqual(len(parsed), 4)
        self.assertEqual(
            builder.ayanami_injected_html(parsed['维京便宜战船']),
            '战船在封建/城堡/帝王时代便宜10%/15%/20%',
        )
        self.assertEqual(builder.ayanami_injected_html(parsed['箭船']), '全能型战船，有不俗的攻击射程')
        self.assertIn('木.png', builder.ayanami_injected_html(parsed['多行']))

    def test_parse_ayanami_dict_rejects_unlisted_conflicting_duplicate(self) -> None:
        bad_js = """
        let ayanami = {
            "冲突键": /*html*/`甲<br>版本A`,
            "冲突键": /*html*/`甲<br>版本B`
        }
        """
        with self.assertRaisesRegex(ValueError, 'Conflicting duplicate ayanami key'):
            builder.parse_ayanami_dict(bad_js)

    def test_ayanami_injection_resource_icons_civ_icon_and_span_wrapping_img(self) -> None:
        section_html = """
        <div>
          <H1><a id="change"></a><b><span>更新日志</span></b></H1>
          <hr class="hrsty">
          <b>国王时代</b>
          <ul>
            <li><img src="https://data.seicing.com/seicingdepot/3fatcatpool/aoe2/CivIcon-Vikings.png" width="25px">维京：<span class="维京便宜战船"></span></li>
            <li><span><img src="https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/肉.png">100</span>与<span class="含资源图"></span></li>
          </ul>
        </div>
        """
        snippets = {
            '维京便宜战船': '战船在封建/城堡/帝王时代便宜10%/15%/20%',
            '含资源图': (
                "<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/木.png'>50 "
                "<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/金.png'>40 "
                "<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/石.png'>30 "
                "<img src='https://data.seicing.com/seicingdepot/3fatcatpool/aoe4/tech/时间.png'>25"
            ),
        }
        res = builder.parse_change_section(section_html, 'https://seicing.com/html/aoe2/unit/战舰.html', snippets)
        rec = res['record']
        self.assertEqual(rec['status'], 'ok')
        entries = rec['groups'][0]['entries']
        self.assertEqual(entries[0]['text'], '维京：战船在封建/城堡/帝王时代便宜10%/15%/20%')
        self.assertEqual(entries[1]['text'], '食物100与木材50 黄金40 石头30 时间25')
        self.assertEqual(res['metrics']['ayanamiHits'], 2)
        self.assertEqual(res['metrics']['civIconStripped'], 1)
        self.assertEqual(
            res['metrics']['resourceIconHits'],
            {'food': 1, 'wood': 1, 'gold': 1, 'stone': 1, 'time': 1, 'total': 5},
        )


class TestZeroSilentErrorGates(unittest.TestCase):
    def test_change_anchor_outside_div_and_duplicate_change_anchor(self) -> None:
        with self.assertRaisesRegex(ValueError, 'outside any <div>'):
            builder.extract_change_section_html('<html><body><a id="change"></a><div>暂无</div></body></html>')
        dup_html = '<div><h1><a id="change"></a></h1>暂无</div><div><h1><a id="change"></a></h1>暂无</div>'
        with self.assertRaisesRegex(ValueError, 'Duplicate id="change"'):
            builder.extract_change_section_html(dup_html)

    def test_orphan_list_before_release_heading(self) -> None:
        html_str = '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><ul><li>无归属条目</li></ul></div>'
        with self.assertRaisesRegex(ValueError, 'Orphan <ul>'):
            builder.parse_change_section(html_str, 'https://seicing.com/html/aoe2/2/中国.html', {})

    def test_unmatched_ayanami_empty_span(self) -> None:
        html_str = '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>国王时代</b><ul><li>维京：<span class="未知加成"></span></li></ul></div>'
        with self.assertRaisesRegex(ValueError, 'Unmatched empty <span'):
            builder.parse_change_section(html_str, 'https://seicing.com/html/aoe2/unit/战舰.html', {})

    def test_truncated_colon_ending_empty_li_and_civ_icon_colon_prefix(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/战舰.html'
        for bad_li, pattern in [
            ('<li>维京：</li>', 'Truncated colon-ending'),
            ('<li>日本:</li>', 'Truncated colon-ending'),
            ('<li>   </li>', 'Empty <li>'),
            (
                '<li><img src="https://data.seicing.com/seicingdepot/3fatcatpool/aoe2/CivIcon-Vikings.png">：便宜20%</li>',
                'Missing civ name after CivIcon',
            ),
        ]:
            section = f'<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>国王时代</b><ul>{bad_li}</ul></div>'
            with self.subTest(bad_li=bad_li), self.assertRaisesRegex(ValueError, pattern):
                builder.parse_change_section(section, url, {})

    def test_unregistered_img_direct_and_inside_ayanami(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/战舰.html'
        direct = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>国王时代</b><ul>'
            '<li>测试<img src="https://data.seicing.com/seicingdepot/3fatcatpool/aoe2/unknown.png"></li>'
            '</ul></div>'
        )
        with self.assertRaisesRegex(ValueError, 'Unregistered <img>'):
            builder.parse_change_section(direct, url, {})

        nested = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>国王时代</b><ul>'
            '<li>测试<span class="badImg"></span></li></ul></div>'
        )
        with self.assertRaisesRegex(ValueError, 'Unregistered <img>'):
            builder.parse_change_section(
                nested,
                url,
                {'badImg': '<img src="https://data.seicing.com/seicingdepot/3fatcatpool/aoe2/chrono/fortified_outpost.webp">说明'},
            )

    def test_unknown_release_and_non_ascending_or_duplicate_release(self) -> None:
        url = 'https://seicing.com/html/aoe2/2/中国.html'
        unknown = '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>未知资料片</b><ul><li>改动</li></ul></div>'
        with self.assertRaisesRegex(ValueError, 'Unknown release heading'):
            builder.parse_change_section(unknown, url, {})

        reordered = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>征服者</b><ul><li>甲</li></ul>'
            '<b>国王时代</b><ul><li>乙</li></ul></div>'
        )
        with self.assertRaisesRegex(ValueError, 'Non-ascending or duplicate release heading'):
            builder.parse_change_section(reordered, url, {})

        duplicated = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>国王时代</b><ul><li>甲</li></ul>'
            '<b>国王时代</b><ul><li>乙</li></ul></div>'
        )
        with self.assertRaisesRegex(ValueError, 'Non-ascending or duplicate release heading'):
            builder.parse_change_section(duplicated, url, {})

    def test_no_log_penetrating_oth_anchor_or_stray_text(self) -> None:
        penetrated = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>暂无'
            '<h1><a id="oth"></a><b>杂项</b></h1><ul><li>杂项文字</li></ul></div>'
        )
        with self.assertRaisesRegex(ValueError, 'forbidden anchor'):
            builder.parse_change_section(penetrated, 'https://seicing.com/html/aoe2/2/丹麦.html', {})

        bad_text = '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>杂项文本意外混入</div>'
        with self.assertRaisesRegex(ValueError, 'Unexpected no-group'):
            builder.parse_change_section(bad_text, 'https://seicing.com/html/aoe2/2/丹麦.html', {})

    def test_index_identity_rejects_unexpected_unlisted_or_missing_page(self) -> None:
        mapped = {'https://seicing.com/html/aoe2/unit/步弓手.html'}
        with self.assertRaisesRegex(ValueError, 'unexpected unlisted page'):
            builder.validate_index_identity(
                'units',
                mapped | {'https://seicing.com/html/aoe2/unit/新未知单位.html'},
                mapped,
            )
        with self.assertRaisesRegex(ValueError, 'missing from seicing index'):
            builder.validate_index_identity('units', set(), mapped)


class TestNoLogAndBoundarySlicing(unittest.TestCase):
    def test_slicer_stops_at_change_div_and_parses_no_log_with_uppercase_h1(self) -> None:
        full_html = """
        <html><body>
          <div><H1><a id="change"></a><b><span>更新日志</span></b></H1><hr class="hrsty">暂无</div>
          <br><br>
          <div><h1><a id="oth"></a><b><span>杂项</span></b></h1><hr><ul><li>不应穿透</li></ul></div>
        </body></html>
        """
        section = builder.extract_change_section_html(full_html)
        self.assertNotIn('id="oth"', section)
        self.assertNotIn('不应穿透', section)
        parsed = builder.parse_change_section(section, 'https://seicing.com/html/aoe2/2/丹麦.html', {})
        self.assertEqual(parsed['record'], {'sourceUrl': 'https://seicing.com/html/aoe2/2/丹麦.html', 'status': 'no-log', 'groups': []})

    def test_audited_long_tail_rules_stay_page_scoped_and_exact(self) -> None:
        # 1. Audited no-log variant on Winged Hussar
        no_log_html = '<div><H1><a id="change"></a><b><span>更新日志</span></b></H1><hr>暂时还没有任何更新</div>'
        parsed_hussar = builder.parse_change_section(no_log_html, 'https://seicing.com/html/aoe2/unit/波兰翼骑兵.html', {})
        self.assertEqual(parsed_hussar['record']['status'], 'no-log')
        self.assertEqual(parsed_hussar['record']['groups'], [])

        # 2. Audited single-page typo override on Trade Cart is NOT allowed on other pages
        cart_html = '<div><h1><a id="change"></a><b>更新日志</b></h1><hr><b>公爵崛起</b><ul><li>56005版本后调整</li></ul></div>'
        parsed_cart = builder.parse_change_section(cart_html, 'https://seicing.com/html/aoe2/unit/贸易马车.html', {})
        self.assertEqual(parsed_cart['record']['groups'][0]['label'], '公爵的崛起')
        self.assertEqual(parsed_cart['record']['groups'][0]['release'], 7)
        with self.assertRaisesRegex(ValueError, 'Unknown release heading'):
            builder.parse_change_section(cart_html, 'https://seicing.com/html/aoe2/unit/步弓手.html', {})

        # 3. Audited 2nd heading override on Wonder is NOT allowed on other pages
        wonder_html = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>蛮王崛起</b><ul><li>甲</li></ul>'
            '<b>最后的可汗</b><ul><li>乙</li></ul>'
            '<b>蛮王崛起</b><ul><li>丙</li></ul></div>'
        )
        parsed_wonder = builder.parse_change_section(wonder_html, 'https://seicing.com/html/aoe2/buildings/世界奇观.html', {})
        self.assertEqual([g['label'] for g in parsed_wonder['record']['groups']], ['蛮王崛起', '最后的可汗', '印度王朝'])
        with self.assertRaisesRegex(ValueError, 'Non-ascending or duplicate release heading'):
            builder.parse_change_section(wonder_html, 'https://seicing.com/html/aoe2/buildings/城堡.html', {})

        # 4. Inline <br> inside <li> (House pattern) normalizes to clean single spaces
        house_html = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>公爵的崛起</b><ul><li>56005版本后，护甲从 0(黑暗)<br>\n            1(封建)<br>下调</li></ul></div>'
        )
        parsed_house = builder.parse_change_section(house_html, 'https://seicing.com/html/aoe2/buildings/房屋.html', {})
        self.assertEqual(parsed_house['record']['groups'][0]['entries'][0]['text'], '56005版本后，护甲从 0(黑暗) 1(封建) 下调')


class TestVersionExtractionAndPendingFidelity(unittest.TestCase):
    def test_extract_versions_standard_multi_and_adversarial_cases(self) -> None:
        cases = [
            ('141935版本更新后，训练时间减少', ['141935']),
            ('185872版本补丁后，鲜卑掠骑兵成本上调', ['185872']),
            ('DE 185872：改动了成本', ['185872']),
            ('DE Update 185872：调整生命值', ['185872']),
            ('34055版本后削弱，36202版本后回调', ['34055', '36202']),
            ('34699、35584、36906、42848版本后持续调整', ['34699', '35584', '36906', '42848']),
            ('39284、42848版本后调整护甲', ['39284', '42848']),
            ('在（34055、36202）调整了远程护甲', ['34055', '36202']),
            ('1.0b补丁后，造船匠减少20%木材成本', ['1.0b']),
            ('补丁1.0c后，以-200食物和-50木材开始游戏', ['1.0c']),
            ('4.8补丁中，射箭孔更变', ['4.8']),
            ('4.8b版本后下调攻击', ['4.8b']),
            ('5.3版本后、5.8版本后调整', ['5.3', '5.8']),
            # Adversarial anti-false-positive matrix
            ('攻击间隔为2.0，4.8版本后改为1.93', ['4.8']),
            ('移动速度从1.25提升到1.35，5.3补丁后改为1.3', ['5.3']),
            ('补丁4.8，1.35移动速度', ['4.8']),
            ('10000，141935版本后下调', ['141935']),
            ('在版本101.101.36202.0中调整', []),
            ('1.0.5版本后调整', []),
            ('补丁1.0cd测试', []),
            ('版本4.8-1.5秒', ['4.8']),
            ('远程护甲是0，攻速是1.93，移动速度1.35，视野0.7，成本4800，生命值1000', []),
        ]
        for text, expected in cases:
            with self.subTest(text=text):
                self.assertEqual(builder.extract_versions(text), expected)

    def test_pending_original_texts_preserved_verbatim(self) -> None:
        jp_html = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>国王时代</b><ul><li>步兵在封建/城堡/帝王时代增加11%/18/33%攻击速度</li></ul></div>'
        )
        wei_html = (
            '<div><h1><a id="change"></a><b>更新日志</b></h1><hr>'
            '<b>最后的酋长</b><ul><li>177723版本更新后，虎豹骑/精锐虎豹骑生命值从115/130下调到125，训练时间从15秒上调到18秒</li></ul></div>'
        )
        jp = builder.parse_change_section(jp_html, 'https://seicing.com/html/aoe2/2/日本.html', {})
        wei = builder.parse_change_section(wei_html, 'https://seicing.com/html/aoe2/2/魏.html', {})
        self.assertEqual(jp['record']['groups'][0]['entries'][0]['text'], '步兵在封建/城堡/帝王时代增加11%/18/33%攻击速度')
        self.assertEqual(
            wei['record']['groups'][0]['entries'][0]['text'],
            '177723版本更新后，虎豹骑/精锐虎豹骑生命值从115/130下调到125，训练时间从15秒上调到18秒',
        )
        self.assertEqual(wei['record']['groups'][0]['entries'][0]['versions'], ['177723'])


class TestUnitDeduplicationAndForms(unittest.TestCase):
    def test_real_catalog_unit_counts_and_dual_parent_forms(self) -> None:
        mapping = builder.load_catalog_mappings(ROOT)
        stats = mapping['unitStats']
        self.assertEqual(stats['catalogTopLevelCount'], 248)
        self.assertEqual(stats['catalogFormCount'], 5)
        self.assertEqual(stats['idToPageCount'], 253)
        self.assertEqual(len(mapping['unitPages']), 173)
        self.assertEqual(stats['oneToOnePages'], 107)
        self.assertEqual(stats['manyToOnePages'], 66)
        id_to_page = mapping['unitIdToPage']
        for uid in ('1225', '1227', '1254', '1255', '1252', '1253'):
            self.assertEqual(id_to_page[uid], '保加利亚骑兵')
        for uid in ('1759', '1761', '1738', '1740'):
            self.assertEqual(id_to_page[uid], '战车')
        for uid in ('1962', '1980'):
            self.assertEqual(id_to_page[uid], '连弩战车')


class TestReleaseBoundaryPublication(unittest.TestCase):
    def make_audit(self) -> dict:
        return {'filteredEntries': [], 'emptiedGroupsRemoved': [], 'noLogConverged': [], 'calibrations': []}

    def make_record(self, entries: list[dict], source_url: str) -> dict:
        return {
            'sourceUrl': source_url,
            'status': 'ok',
            'groups': [{'release': 14, 'label': '维京传奇', 'entries': entries}],
        }

    def apply_rules(self, record: dict, audit: dict) -> dict:
        return builder.apply_release_publication_rules(
            record,
            entity_type='units',
            record_key='测试页',
            patch_build=188329,
            audit=audit,
        )

    def test_unreleased_placeholder_entry_is_filtered_and_empty_record_converges_to_no_log(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/首领.html'
        audit = self.make_audit()
        rec = self.make_record(
            [{'versions': [], 'text': '【待补充】版本补丁后，首领的成本从75肉55金下调到70肉50金'}],
            url,
        )
        out = self.apply_rules(rec, audit)
        self.assertEqual(out, {'sourceUrl': url, 'status': 'no-log', 'groups': []})
        self.assertEqual(len(audit['filteredEntries']), 1)
        filtered = audit['filteredEntries'][0]
        self.assertEqual(filtered['sourceUrl'], url)
        self.assertEqual(filtered['release'], 14)
        self.assertEqual(filtered['releaseLabel'], '维京传奇')
        self.assertEqual(filtered['versions'], [])
        self.assertEqual(filtered['reasons'], ['unreleased-placeholder'])
        self.assertEqual(len(audit['emptiedGroupsRemoved']), 1)
        self.assertEqual(audit['emptiedGroupsRemoved'][0]['removedEntries'], 1)
        self.assertEqual(audit['noLogConverged'], [{'entityType': 'units', 'recordKey': '测试页', 'sourceUrl': url}])

    def test_future_de_patch_entry_is_filtered_without_placeholder(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/测试.html'
        audit = self.make_audit()
        rec = self.make_record([{'versions': ['188330'], 'text': '188330版本补丁后，测试单位生命值下调'}], url)
        out = self.apply_rules(rec, audit)
        self.assertEqual(out['status'], 'no-log')
        self.assertEqual(audit['filteredEntries'][0]['versions'], ['188330'])
        self.assertEqual(audit['filteredEntries'][0]['reasons'], ['future-de-patch'])

    def test_mixed_released_and_unreleased_signals_fail_fast(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/测试.html'
        mixed_cases = [
            {'versions': ['185872'], 'text': '185872版本补丁后，【待补充】测试单位攻击力上调'},
            {'versions': ['141935', '188330'], 'text': '141935、188330版本补丁后，测试单位成本调整'},
        ]
        for entry in mixed_cases:
            with self.subTest(entry=entry):
                with self.assertRaisesRegex(ValueError, 'Mixed released and unreleased'):
                    self.apply_rules(self.make_record([entry], url), self.make_audit())

    def test_dot_versions_released_versions_and_bare_resource_numbers_are_not_filtered(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/测试.html'
        entries = [
            {'versions': ['1.0b'], 'text': '1.0b补丁后，造船匠减少20%木材成本'},
            {'versions': ['4.8'], 'text': '4.8补丁中，射箭孔更变'},
            {'versions': ['188329'], 'text': '188329版本补丁后，正式改动保留'},
            {'versions': ['141935'], 'text': '141935版本更新后，正式历史保留'},
            {'versions': [], 'text': '消耗199999食物后，测试单位训练完成'},
        ]
        audit = self.make_audit()
        out = self.apply_rules(self.make_record(entries, url), audit)
        self.assertEqual(out['status'], 'ok')
        self.assertEqual(out['groups'][0]['entries'], entries)
        self.assertEqual(audit['filteredEntries'], [])
        self.assertEqual(audit['emptiedGroupsRemoved'], [])
        self.assertEqual(audit['noLogConverged'], [])

    def test_partially_emptied_group_is_removed_while_record_stays_ok(self) -> None:
        url = 'https://seicing.com/html/aoe2/unit/测试.html'
        audit = self.make_audit()
        rec = {
            'sourceUrl': url,
            'status': 'ok',
            'groups': [
                {
                    'release': 14,
                    'label': '维京传奇',
                    'entries': [{'versions': [], 'text': '【待补充】版本补丁后，测试改动'}],
                },
                {
                    'release': 13,
                    'label': '最后的酋长',
                    'entries': [{'versions': ['177723'], 'text': '177723版本更新后，正式改动保留'}],
                },
            ],
        }
        out = self.apply_rules(rec, audit)
        self.assertEqual(out['status'], 'ok')
        self.assertEqual(len(out['groups']), 1)
        self.assertEqual(out['groups'][0]['release'], 13)
        self.assertEqual(len(audit['emptiedGroupsRemoved']), 1)
        self.assertEqual(audit['noLogConverged'], [])

    def test_page_scoped_calibration_hit_miss_and_exactly_once_verification(self) -> None:
        rule = builder.ENTRY_VERSION_CALIBRATIONS[4]
        calibration_index = {(r['sourceUrl'], r['matchText']): idx for idx, r in enumerate(builder.ENTRY_VERSION_CALIBRATIONS)}
        hits = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS)
        audit = self.make_audit()
        rec = self.make_record([{'versions': ['185872'], 'text': rule['matchText']}], rule['sourceUrl'])
        out = builder.apply_entry_version_calibrations(
            rec,
            entity_type='units',
            record_key='蔷琵斥候',
            calibration_index=calibration_index,
            calibration_hits=hits,
            audit=audit,
        )
        entry = out['groups'][0]['entries'][0]
        self.assertTrue(entry['text'].startswith('188329版本补丁后，'))
        self.assertEqual(entry['versions'], ['188329'])
        self.assertEqual(hits, [0, 0, 0, 0, 1])
        self.assertEqual(len(audit['calibrations']), 1)
        self.assertEqual(audit['calibrations'][0]['fromVersion'], '185872')
        self.assertEqual(audit['calibrations'][0]['toVersion'], '188329')

        other_url = 'https://seicing.com/html/aoe2/unit/骑象射手.html'
        other_hits = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS)
        other_audit = self.make_audit()
        other = builder.apply_entry_version_calibrations(
            self.make_record([{'versions': ['185872'], 'text': rule['matchText']}], other_url),
            entity_type='units',
            record_key='骑象射手',
            calibration_index=calibration_index,
            calibration_hits=other_hits,
            audit=other_audit,
        )
        self.assertEqual(other['groups'][0]['entries'][0]['text'], rule['matchText'])
        self.assertEqual(other_hits, [0, 0, 0, 0, 0])
        self.assertEqual(other_audit['calibrations'], [])

        with self.assertRaisesRegex(ValueError, 'exactly once'):
            builder.verify_entry_version_calibrations([0] * len(builder.ENTRY_VERSION_CALIBRATIONS))
        with self.assertRaisesRegex(ValueError, 'exactly once'):
            builder.verify_entry_version_calibrations([2, 1, 1, 1, 1])
        builder.verify_entry_version_calibrations([1] * len(builder.ENTRY_VERSION_CALIBRATIONS))

    def test_real_repo_release_boundary_counts_and_no_log_outputs(self) -> None:
        outputs, report = builder.build_artifacts(ROOT)
        boundary = report['releaseBoundary']
        self.assertEqual(boundary['baselinePatchBuild'], 188329)
        self.assertEqual(len(boundary['filteredEntries']), 11)
        self.assertEqual(len(boundary['emptiedGroupsRemoved']), 8)
        self.assertEqual(len(boundary['noLogConverged']), 2)
        self.assertEqual(len(boundary['calibrations']), 5)

        civs = json.loads(outputs['data/content/timelines/civs.json'].decode('utf-8'))
        units = json.loads(outputs['data/content/timelines/units.json'].decode('utf-8'))
        self.assertEqual(civs['entities']['Varangians']['status'], 'no-log')
        self.assertEqual(civs['entities']['Varangians']['groups'], [])
        self.assertEqual(units['pages']['首领']['status'], 'no-log')
        self.assertEqual(units['pages']['首领']['groups'], [])


class TestSemanticClassification(unittest.TestCase):
    outputs: dict[str, bytes]
    report: dict
    entry_index: dict[tuple[str, str, int, str], dict]
    all_entries: list[tuple[str, str, int, dict]]

    @classmethod
    def setUpClass(cls) -> None:
        cls.outputs, cls.report = builder.build_artifacts(ROOT)
        cls.entry_index = {}
        cls.all_entries = []
        for kind in ('civs', 'units', 'buildings'):
            doc = json.loads(cls.outputs[f'data/content/timelines/{kind}.json'].decode('utf-8'))
            records = doc['pages'] if kind == 'units' else doc['entities']
            for key, rec in records.items():
                for group in rec['groups']:
                    for entry in group['entries']:
                        cls.entry_index[(kind, key, group['release'], entry['text'])] = entry
                        cls.all_entries.append((kind, key, group['release'], entry))

    def test_36_golden_samples_and_global_invariants(self) -> None:
        golden_samples = [
            ('buildings', '12', 5, '追踪技术删除，封建时代后自动获得其效果', 'rework'),
            ('buildings', '12', 12, '141935版本更新后，供给科技删除', 'rework'),
            ('buildings', '12', 12, '罗马：141935版本更新后，失去纵火', 'nerf'),
            ('buildings', '12', 8, '81058版本后，供给研发时间从35秒下调到20秒', 'buff'),
            ('buildings', '12', 7, '54480版本后，升级到长剑士的食物消耗量从200下调为150', 'buff'),
            ('buildings', '12', 5, '高丽：长枪兵系木材消耗-15%，39284版本后，木材消耗-20%', 'buff'),
            (
                'buildings',
                '12',
                5,
                '哥特：36202版本后，无法研发纵火，步兵在黑暗时代/封建时代/城堡时代/帝王时代军营单位便宜20%/25%/30%/35%，而不是封建时代之后便宜35%',
                'rework',
            ),
            ('buildings', '12', 0, '封建时代可以研发追踪', 'other'),
            ('buildings', '12', 1, '引入长戟兵', 'other'),
            ('buildings', '12', 5, '鞑靼：35584版本后可以研发长戟兵', 'buff'),
            ('buildings', '12', 8, '孟加拉：81058版本后，获得供给', 'buff'),
            ('buildings', '12', 8, '印加：81058版本后，失去供给', 'nerf'),
            ('buildings', '12', 8, '西班牙：81058版本后，获得每研究一个科技获得20金的加成', 'buff'),
            ('buildings', '12', 4, '埃塞俄比亚：不再免费升级到长戟兵', 'nerf'),
            ('buildings', '12', 3, '埃塞俄比亚：免费升级到长戟兵', 'other'),
            ('buildings', '12', 4, '马来：引入强制征兵，消除了民兵线的黄金成本', 'other'),
            ('buildings', '12', 5, '保加利亚：民兵系升级免费', 'other'),
            ('buildings', '12', 8, '81058版本后，引入软甲科技', 'other'),
            ('civs', 'Gurjaras', 12, '151401版本更新后，骆驼斥候训练时间从48秒下调到22秒，到达封建时代时攻击力从4上调到5', 'buff'),
            ('units', '骆驼斥候', 12, '151401版本更新后，骆驼斥候训练时间从48秒下调到22秒，到达封建时代时攻击力从4上调到5', 'buff'),
            ('civs', 'Bohemians', 10, '99311版本后，胡斯派战车生命值从180下调到160，主弹伤害从11下调到10，训练时间从21秒上调到26秒', 'nerf'),
            ('units', '胡斯派战车', 10, '99311版本后，胡斯派战车生命值从180下调到160，主弹伤害从11下调到10，训练时间从21秒上调到26秒', 'nerf'),
            (
                'civs',
                'Aztecs',
                12,
                '141935版本更新后，豹勇士/精锐豹勇士攻击力从10/12上调到15/19，对步兵额外伤害从10/11下调到5/6，获得晋升功能，击败军事单位+1攻击力，最大4',
                'rework',
            ),
            (
                'units',
                '豹勇士',
                12,
                '141935版本更新后，豹勇士/精锐豹勇士攻击力从10/12上调到15/19，对步兵额外伤害从10/11下调到5/6，获得晋升功能，击败军事单位+1攻击力，最大4',
                'rework',
            ),
            ('civs', 'Jurchens', 12, '147949版本后，铁浮屠格挡冷却时间从60/50秒下调到40/30秒', 'buff'),
            ('units', '铁浮屠', 12, '147949版本后，铁浮屠格挡冷却时间从60/50秒下调到40/30秒', 'buff'),
            ('civs', 'Burmese', 8, '曼尼普尔马更名为曼尼普尔骑兵，成本从650食物400黄金下调到400食物400黄金', 'buff'),
            ('civs', 'Vikings', 14, '185872版本补丁后，龙头战舰从维京独特部队修改为北欧区域单位，名字从龙头战舰(Longboat)更变为维京长船(Longship)', 'rework'),
            ('units', '维京长船', 14, '185872版本补丁后，龙头战舰从维京独特部队修改为北欧区域单位，名字从龙头战舰(Longboat)更变为维京长船(Longship)', 'rework'),
            (
                'units',
                '战舰',
                13,
                '169123版本更新后，战舰、大型战舰升级更名为中型战舰、重型战舰升级，影响并取代战舰、喷火船和趸船系的全部升级，不再影响爆破船系升级，中型战舰成本从230肉100金调整为150木100金，重型战舰成本从315肉400木调整为400木315金',
                'rework',
            ),
            ('civs', 'Bulgarians', 8, '81058版本后，独特部队“龙骑兵”更名为“保加利亚骑兵”', 'other'),
            ('units', '保加利亚骑兵', 8, '81058版本后，独特部队“龙骑兵”更名为“保加利亚骑兵”', 'other'),
            ('civs', 'Byzantines', 5, '建筑风格由中东修改为地中海', 'other'),
            ('civs', 'Hindustanis', 5, '42848版本后，修复了苏丹王获得黄金速度比预期更高的bug', 'other'),
            ('buildings', '70', 5, '修复了房屋在特定场合下可以攻击的bug', 'other'),
            ('buildings', '70', 5, '蒙古：修复了游牧的bug，在房屋建造完成之前删除不会提供5人口了', 'other'),
        ]
        self.assertEqual(len(golden_samples), 36)
        for kind, key, release, text, expected in golden_samples:
            with self.subTest(kind=kind, key=key, release=release, text=text[:30]):
                entry = self.entry_index.get((kind, key, release, text))
                self.assertIsNotNone(entry, f'Missing golden entry: {kind}/{key} r={release}')
                assert entry is not None
                self.assertEqual(entry['impact'], expected)

        r0_entries = [entry for _, _, rel, entry in self.all_entries if rel == 0]
        self.assertEqual(len(r0_entries), 259)
        self.assertTrue(all(e['impact'] == 'other' for e in r0_entries))

        tracking_entries = [
            entry for _, _, rel, entry in self.all_entries if rel > 0 and re.search(r'(?:追踪|跟踪)', entry['text'])
        ]
        self.assertEqual(len(tracking_entries), 25)
        self.assertTrue(all(e['impact'] == 'rework' for e in tracking_entries))

        barracks_counts = Counter(
            entry['impact'] for kind, key, _, entry in self.all_entries if kind == 'buildings' and key == '12'
        )
        self.assertEqual(barracks_counts, Counter({'buff': 12, 'nerf': 4, 'rework': 4, 'other': 14}))

    def test_polarity_regression_samples_and_non_regression_guards(self) -> None:
        regression_cases = [
            # 双重否定免消耗/免前置
            ('civs', 'Magyars', 4, '5.5版本后，锻冶、铸铁、鼓风炉科技免费，而且不再需要铁匠铺', 'buff'),
            ('civs', 'Vietnamese', 5, '35584版本后，研发经济科技不再需要木头', 'buff'),
            ('buildings', '50', 5, '越南：35584版本后磨坊科技不再需要木材消耗', 'buff'),
            ('buildings', '50', 5, '高棉：34699版本后农民不再需要把收成的食物递交给磨坊了', 'buff'),
            (
                'units',
                '村民',
                5,
                '高棉：34699版本后，农民不再需要交递食物，而是直接增加玩家库存，这个奖励适用于完全科技游戏，35584版本后，不再适用于完全科技游戏，36906版本后，农民工作效率-3%，42848版本后，农民工作效率-5%',
                'rework',
            ),
            # 限缩与否定削弱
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
            # 负号折扣 / 动态公式 / 跨量纲 / 引号加成改写
            ('civs', 'Chinese', 9, '87863版本后，科技减价效率从-10%/-15%/-20%下调到-5%/-10%/-15%', 'nerf'),
            ('buildings', '209', 13, '169123版本更新后，干船坞科技效果从+15%船只移动速度更变为船只+1远程护甲', 'rework'),
            ('civs', 'Burgundians', 8, '81058版本后，弗拉芒革命的价格从1200肉650金调整为200肉+村民数*10肉+150金+村民数*5金', 'rework'),
            ('civs', 'Koreans', 9, '87863版本后，文明奖励的“除攻城器外所有军事部队便宜20%木”修改为“射手和步兵木材费用-50%，战舰木材费用-20%”', 'rework'),
            ('civs', 'Celts', 12, '141935版本更新后，文明加成“封建时代开始，步兵移动快15%”修改为“步兵移动速度在各时代+5%/+10%/+15%/+20%”', 'rework'),
            ('civs', 'Wei', 12, '151401版本后，“每完成一项磨坊、伐木营地、采矿营地科技，获得1个村民”加成更变为“每完成一项经济科技，获得1个村民”', 'rework'),
            # 攻击间隔、外观配音、分摊/置换与恢复速度边界
            ('civs', 'Cumans', 5, '钦察骑射手有1.8攻击间隔时间，34055版本后他们拥有2.2攻击间隔时间', 'nerf'),
            ('units', '保加利亚骑兵', 5, '下马龙骑兵拥有1.9攻击间隔时间，34055版本后拥有2.4攻击间隔时间', 'nerf'),
            ('civs', 'Bulgarians', 5, '下马龙骑兵有1.9攻击间隔，34055版本上调到了2.4', 'nerf'),
            ('civs', 'Byzantines', 14, '185872版本补丁后，配音从中世纪拉丁语更改为中世纪希腊语', 'other'),
            (
                'civs',
                'Burmese',
                4,
                '曼尼普尔马提供6点对建筑的伤害，5.3版本后这个加成会分摊到建筑属性和标准建筑属性上，也就是说建筑学提供的建筑护甲不能很好地抵消这个额外伤害',
                'rework',
            ),
            ('units', '渔船', 3, '意大利：4.8补丁后，渔船不再+2视野，而是造价便宜33%', 'rework'),
            ('units', '传教士', 1, '传教士恢复速度是僧侣一半', 'other'),
            ('units', '僧侣', 1, '拜占庭：僧侣恢复速度+50%', 'other'),
            # 4 条关键防回归护栏
            ('civs', 'Saracens', 10, '95810版本后，文明加成的骆驼部队生命值加成从+10上调到+25%', 'buff'),
            ('civs', 'Tatars', 5, '42848版本后，丝甲增加1近战护甲和1远程护甲，此前只增加1远程护甲', 'buff'),
            ('civs', 'Huns', 14, '185872版本补丁后，无神论现在只对敌方、中立玩家生效，效果现在可以叠加，圣物减少效果也适用于中立玩家', 'buff'),
            ('units', '炮舰', 6, '47820版本后，炮舰不再需要研发专属的科技才可以建造，只需要研发了化学就可以建造炮舰', 'buff'),
        ]
        for kind, key, release, text, expected in regression_cases:
            with self.subTest(kind=kind, key=key, release=release, text=text[:30]):
                entry = self.entry_index.get((kind, key, release, text))
                self.assertIsNotNone(entry, f'Missing regression entry: {kind}/{key} r={release}')
                assert entry is not None
                self.assertEqual(entry['impact'], expected)

    def test_override_boundaries_index_validation_and_exactly_once_guards(self) -> None:
        civs_data = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        civ_zh_debut = builder.build_civ_zh_debut_map(civs_data, len(builder.TIMELINE_RELEASES))
        override_index = builder.build_impact_override_index(builder.IMPACT_OVERRIDES, release_count=len(builder.TIMELINE_RELEASES))

        # 同页命中目标条目 vs 同页异条不误命中
        hits = [0] * len(builder.IMPACT_OVERRIDES)
        hit_res = builder.classify_timeline_entry(
            entity_type='buildings',
            record_key='12',
            source_url='https://seicing.com/html/aoe2/buildings/兵营.html',
            release=12,
            versions=['141935'],
            text='141935版本更新后，供给科技删除',
            civ_zh_debut=civ_zh_debut,
            override_index=override_index,
            override_hits=hits,
        )
        self.assertEqual(hit_res, ('rework', 'override', 'override_1'))
        self.assertEqual(hits[0], 1)

        sibling_res = builder.classify_timeline_entry(
            entity_type='buildings',
            record_key='12',
            source_url='https://seicing.com/html/aoe2/buildings/兵营.html',
            release=12,
            versions=['141935'],
            text='罗马：141935版本更新后，失去纵火',
            civ_zh_debut=civ_zh_debut,
            override_index=override_index,
            override_hits=hits,
        )
        self.assertEqual(sibling_res[0], 'nerf')
        self.assertEqual(sibling_res[1], 'rule')
        self.assertEqual(hits[0], 1)

        # 错页不命中、跨资料片不命中
        wrong_page = builder.classify_timeline_entry(
            entity_type='buildings',
            record_key='87',
            source_url='https://seicing.com/html/aoe2/buildings/靶场.html',
            release=12,
            versions=['141935'],
            text='141935版本更新后，供给科技删除',
            civ_zh_debut=civ_zh_debut,
            override_index=override_index,
            override_hits=hits,
        )
        self.assertNotEqual(wrong_page[1], 'override')

        wrong_release = builder.classify_timeline_entry(
            entity_type='buildings',
            record_key='12',
            source_url='https://seicing.com/html/aoe2/buildings/兵营.html',
            release=13,
            versions=['141935'],
            text='141935版本更新后，供给科技删除',
            civ_zh_debut=civ_zh_debut,
            override_index=override_index,
            override_hits=hits,
        )
        self.assertNotEqual(wrong_release[1], 'override')
        self.assertEqual(hits[0], 1)

        # 0 命中、多命中、长度不符均阻断
        with self.assertRaisesRegex(ValueError, 'exactly once'):
            builder.verify_impact_overrides([0] * len(builder.IMPACT_OVERRIDES))
        with self.assertRaisesRegex(ValueError, 'exactly once'):
            builder.verify_impact_overrides([2, *([1] * (len(builder.IMPACT_OVERRIDES) - 1))])
        with self.assertRaisesRegex(ValueError, 'length mismatch'):
            builder.verify_impact_overrides([1])
        builder.verify_impact_overrides([1] * len(builder.IMPACT_OVERRIDES))

        # 索引初始化校验：重复主键 / 非法 impact / 空 reason / 越界 release
        base_rule = {
            'sourceUrl': 'https://seicing.com/html/aoe2/2/中国.html',
            'release': 5,
            'text': '测试条目',
            'impact': 'rework',
            'reason': '测试理由',
        }
        with self.assertRaisesRegex(ValueError, 'Duplicate override key'):
            builder.build_impact_override_index((base_rule, base_rule))
        with self.assertRaisesRegex(ValueError, 'invalid impact'):
            builder.build_impact_override_index(({**base_rule, 'impact': 'invalid'},))
        with self.assertRaisesRegex(ValueError, 'non-empty reason'):
            builder.build_impact_override_index(({**base_rule, 'reason': '   '},))
        with self.assertRaisesRegex(ValueError, 'release out of range'):
            builder.build_impact_override_index(({**base_rule, 'release': 99},))

        # 文明首发映射表与 data/game/civs.json 1:1 校验
        with self.assertRaisesRegex(ValueError, 'mismatch'):
            builder.build_civ_zh_debut_map(civs_data[:-1], len(builder.TIMELINE_RELEASES))

    def test_low_confidence_fallback_never_outputs_buff_or_nerf(self) -> None:
        civs_data = json.loads((ROOT / 'data/game/civs.json').read_text(encoding='utf-8'))
        civ_zh_debut = builder.build_civ_zh_debut_map(civs_data, len(builder.TIMELINE_RELEASES))
        override_index = builder.build_impact_override_index(builder.IMPACT_OVERRIDES, release_count=len(builder.TIMELINE_RELEASES))
        hits = [0] * len(builder.IMPACT_OVERRIDES)

        rework_samples = [
            '199999版本更新后，未知新单位的机制调整为动态触发',
            '199999版本更新后，某兵种行为同步到新框架',
        ]
        for text in rework_samples:
            impact, layer, rule_id = builder.classify_timeline_entry(
                entity_type='units',
                record_key='未知单位',
                source_url='https://seicing.com/html/aoe2/unit/未知单位.html',
                release=14,
                versions=['199999'],
                text=text,
                civ_zh_debut=civ_zh_debut,
                override_index=override_index,
                override_hits=hits,
            )
            self.assertEqual((impact, layer, rule_id), ('rework', 'fallback_rework', 'fallback_change_verb'))
            self.assertNotIn(impact, ('buff', 'nerf'))

        other_samples = [
            '199999版本更新后，未知新单位的基础参数为42',
            '未知新单位在常规对局中保持既定定位',
        ]
        for text in other_samples:
            impact, layer, rule_id = builder.classify_timeline_entry(
                entity_type='units',
                record_key='未知单位',
                source_url='https://seicing.com/html/aoe2/unit/未知单位.html',
                release=14,
                versions=['199999'],
                text=text,
                civ_zh_debut=civ_zh_debut,
                override_index=override_index,
                override_hits=hits,
            )
            self.assertEqual((impact, layer, rule_id), ('other', 'fallback_other', 'fallback_static_statement'))
            self.assertNotIn(impact, ('buff', 'nerf'))

    def test_cross_entity_consistency_and_conflict_rejection(self) -> None:
        consistency = self.report['semanticClassification']['crossEntityConsistency']
        self.assertEqual(
            consistency,
            {
                'duplicateReleaseTextGroups': 517,
                'duplicateEntriesCovered': 1568,
                'crossShardGroups': 230,
                'crossShardEntriesCovered': 594,
                'declaredDivergentOverrides': 0,
                'undeclaredConflicts': 0,
            },
        )

        # 未声明异类冲突必须阻断构建
        synthetic_conflict = [
            {
                'entityType': 'civs',
                'recordKey': 'Chinese',
                'sourceUrl': 'https://seicing.com/html/aoe2/2/中国.html',
                'release': 10,
                'text': '95810版本后，合成冲突条目',
                'impact': 'buff',
            },
            {
                'entityType': 'units',
                'recordKey': '诸葛弩',
                'sourceUrl': 'https://seicing.com/html/aoe2/unit/诸葛弩.html',
                'release': 10,
                'text': '95810版本后，合成冲突条目',
                'impact': 'nerf',
            },
        ]
        with self.assertRaisesRegex(ValueError, 'Cross-entity'):
            builder.verify_cross_entity_impact_consistency(synthetic_conflict, {}, ())

        # 显式声明 allowCrossEntityDivergence: True 时允许记录异类
        declared_overrides = (
            {
                'sourceUrl': 'https://seicing.com/html/aoe2/2/中国.html',
                'release': 10,
                'text': '95810版本后，合成冲突条目',
                'impact': 'buff',
                'reason': '视角甲',
                'allowCrossEntityDivergence': True,
            },
            {
                'sourceUrl': 'https://seicing.com/html/aoe2/unit/诸葛弩.html',
                'release': 10,
                'text': '95810版本后，合成冲突条目',
                'impact': 'nerf',
                'reason': '视角乙',
                'allowCrossEntityDivergence': True,
            },
        )
        declared_idx = builder.build_impact_override_index(declared_overrides)
        declared_res = builder.verify_cross_entity_impact_consistency(synthetic_conflict, declared_idx, declared_overrides)
        self.assertEqual(declared_res['declaredDivergentOverrides'], 1)
        self.assertEqual(declared_res['undeclaredConflicts'], 0)

    def test_determinism_fidelity_gzip_budget_and_report_checksums(self) -> None:
        outputs2, _ = builder.build_artifacts(ROOT)
        self.assertEqual(set(self.outputs.keys()), set(outputs2.keys()))
        for rel in self.outputs:
            self.assertEqual(self.outputs[rel], outputs2[rel], f'Non-deterministic output: {rel}')

        # 校验全部 3,473 条键集合与 impact 枚举合法性，并核验剥离 impact 后与源快照解析+校准结果 100% 逐字保真
        self.assertEqual(len(self.all_entries), 3473)
        for kind, key, release, entry in self.all_entries:
            self.assertEqual(set(entry.keys()), {'versions', 'text', 'impact'}, f'Bad keys at {kind}/{key} r={release}')
            self.assertIn(entry['impact'], builder.VALID_IMPACTS)

        manifest = json.loads((ROOT / 'data/sources/entity_timelines/manifest.json').read_text(encoding='utf-8'))
        data_sources = json.loads((ROOT / 'data/sources/data_sources.json').read_text(encoding='utf-8'))
        patch_build = data_sources['patch']['build']
        cal_index = {(r['sourceUrl'], r['matchText']): idx for idx, r in enumerate(builder.ENTRY_VERSION_CALIBRATIONS)}
        cal_hits = [0] * len(builder.ENTRY_VERSION_CALIBRATIONS)
        dummy_audit: dict = {'filteredEntries': [], 'emptiedGroupsRemoved': [], 'noLogConverged': [], 'calibrations': []}
        for kind in ('civs', 'units', 'buildings'):
            snap = json.loads((ROOT / f'data/sources/entity_timelines/{kind}.json').read_text(encoding='utf-8'))
            shard = json.loads(self.outputs[f'data/content/timelines/{kind}.json'].decode('utf-8'))
            records = shard['pages'] if kind == 'units' else shard['entities']
            for key, rec in records.items():
                parsed = builder.parse_change_section(
                    snap['pages'][key]['sectionHtml'],
                    snap['pages'][key]['sourceUrl'],
                    manifest['ayanamiSnippets'],
                )['record']
                parsed = builder.apply_release_publication_rules(
                    parsed, entity_type=kind, record_key=key, patch_build=patch_build, audit=dummy_audit
                )
                parsed = builder.apply_entry_version_calibrations(
                    parsed,
                    entity_type=kind,
                    record_key=key,
                    calibration_index=cal_index,
                    calibration_hits=cal_hits,
                    audit=dummy_audit,
                )
                stripped = {
                    'sourceUrl': rec['sourceUrl'],
                    'status': rec['status'],
                    'groups': [
                        {
                            'release': g['release'],
                            'label': g['label'],
                            'entries': [{'versions': e['versions'], 'text': e['text']} for e in g['entries']],
                        }
                        for g in rec['groups']
                    ],
                }
                self.assertEqual(stripped, parsed, f'Strip-impact fidelity mismatch at {kind}/{key}')

        # 校验 gzip 红线与报告 shardSizes 对齐
        sizes = self.report['shardSizes']
        total_gz = 0
        for kind in ('civs', 'units', 'buildings'):
            gz = len(gzip.compress(self.outputs[f'data/content/timelines/{kind}.json'], compresslevel=9, mtime=0))
            self.assertEqual(sizes[kind]['gzipBytes'], gz)
            total_gz += gz
        self.assertEqual(sizes['totalGzipBytes'], total_gz)
        self.assertEqual(sizes['maxTotalGzipBytes'], builder.MAX_TOTAL_GZIP_BYTES)
        self.assertLessEqual(total_gz, builder.MAX_TOTAL_GZIP_BYTES)

        # 校验报告 semanticClassification 分布、来源分层、覆盖清单与规则追踪全部校验和
        sc = self.report['semanticClassification']
        self.assertEqual(sc['impacts'], list(builder.VALID_IMPACTS))
        dist = sc['distribution']
        self.assertEqual(dist['civs'], {'total': 1105, 'buff': 335, 'nerf': 260, 'rework': 166, 'other': 344})
        self.assertEqual(dist['units'], {'total': 1888, 'buff': 564, 'nerf': 235, 'rework': 257, 'other': 832})
        self.assertEqual(dist['buildings'], {'total': 480, 'buff': 89, 'nerf': 77, 'rework': 54, 'other': 260})
        self.assertEqual(dist['total'], {'total': 3473, 'buff': 988, 'nerf': 572, 'rework': 477, 'other': 1436})
        for scope in ('civs', 'units', 'buildings', 'total'):
            row = dist[scope]
            self.assertEqual(row['total'], row['buff'] + row['nerf'] + row['rework'] + row['other'])

        sb = sc['sourceBreakdown']
        self.assertEqual(sum(sb[layer]['count'] for layer in ('override', 'rule', 'fallback_rework', 'fallback_other')), 3473)
        self.assertEqual(len(sc['overridesApplied']), len(builder.IMPACT_OVERRIDES))
        self.assertEqual(sum(item['count'] for item in sc['ruleTrace']), 3473)


class TestOfflineCheckDeterminismAndTamper(unittest.TestCase):
    def test_cli_check_passes_on_real_repo_and_detects_tampering(self) -> None:
        cmd = [sys.executable, str(ROOT / 'scripts/entity_timelines_build.py'), '--check']
        ok = subprocess.run(cmd, cwd=ROOT, capture_output=True, text=True)
        self.assertEqual(ok.returncode, 0, ok.stderr)

        def copy_minimal_repo(dest: Path) -> None:
            for rel in (
                'data/game/civs.json',
                'data/game/units.json',
                'data/game/buildings.json',
                'data/sources/catalog_introductions.json',
                'data/sources/data_sources.json',
                'data/reports/entity-timelines-report.json',
            ):
                dst = dest / rel
                dst.parent.mkdir(parents=True, exist_ok=True)
                shutil.copy2(ROOT / rel, dst)
            shutil.copytree(ROOT / 'data/sources/entity_timelines', dest / 'data/sources/entity_timelines')
            shutil.copytree(ROOT / 'data/content/timelines', dest / 'data/content/timelines')

        # 1. Tamper 1 byte in shard
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            copy_minimal_repo(tmp_root)
            shard = tmp_root / 'data/content/timelines/civs.json'
            shard.write_bytes(shard.read_bytes() + b' ')
            res = subprocess.run([*cmd, '--root', str(tmp_root)], capture_output=True, text=True)
            self.assertNotEqual(res.returncode, 0)

        # 2. Tamper manifest sectionHtmlSha256
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            copy_minimal_repo(tmp_root)
            manifest_path = tmp_root / 'data/sources/entity_timelines/manifest.json'
            doc = json.loads(manifest_path.read_text(encoding='utf-8'))
            doc['pages']['civs'][0]['sectionHtmlSha256'] = '0' * 64
            manifest_path.write_text(json.dumps(doc, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            res = subprocess.run([*cmd, '--root', str(tmp_root)], capture_output=True, text=True)
            self.assertNotEqual(res.returncode, 0)

        # 3. Tamper report JSON 1 field
        with tempfile.TemporaryDirectory() as tmp:
            tmp_root = Path(tmp)
            copy_minimal_repo(tmp_root)
            report_path = tmp_root / 'data/reports/entity-timelines-report.json'
            rep = json.loads(report_path.read_text(encoding='utf-8'))
            rep['summary']['civs']['catalogCount'] = 55
            report_path.write_text(json.dumps(rep, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')
            res = subprocess.run([*cmd, '--root', str(tmp_root)], capture_output=True, text=True)
            self.assertNotEqual(res.returncode, 0)


if __name__ == '__main__':
    unittest.main()
