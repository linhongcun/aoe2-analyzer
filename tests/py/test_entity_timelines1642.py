"""Offline tests for entity timelines build, parsing, zero-silent gates, and CLI check (Issue 1642)."""

from __future__ import annotations

import ast
import importlib.util
import json
import shutil
import subprocess
import sys
import tempfile
import unittest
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

    def test_zero_legacy_history_reference_across_scripts_and_manifest(self) -> None:
        targets = [
            ROOT / 'scripts/entity_timelines_build.py',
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
