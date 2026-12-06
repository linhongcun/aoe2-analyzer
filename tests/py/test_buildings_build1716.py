import json
import os
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
SCRIPT = ROOT / 'scripts' / 'buildings_build.py'


def db_building():
    return {
        'AccuracyPercent': 0,
        'Armours': [],
        'Attack': 0,
        'Cost': {},
        'GarrisonCapacity': 0,
        'HP': 480,
        'ID': 0,
        'LanguageNameId': 0,
        'LineOfSight': 1,
        'MeleeArmor': 0,
        'MinRange': 0,
        'PierceArmor': 0,
        'Range': 0,
        'ReloadTime': 0,
        'TrainTime': 15,
        'internal_name': 'BUILDING',
    }


def tree_node(node_id, host_id, status, name, link_id=-1):
    return {
        'age_id': 1,
        'building_id': host_id,
        'building_in_new_column': False,
        'building_upgraded_from_id': -1,
        'grid': [[None]],
        'help_string_id': 79000 + node_id,
        'id': 'Building_%d_%d' % (node_id, host_id),
        'link_id': link_id,
        'link_node_type': 'BuildingTech' if link_id >= 0 else '',
        'name': name,
        'name_string_id': 14000 + node_id,
        'node_id': node_id,
        'node_status': status,
        'node_type': 'BuildingNonTech',
        'picture_index': 35,
        'row': 0,
        'use_type': 'Building',
    }


def write_fixture(root, alter_canonical=None):
    cache = root / 'cache'
    (cache / 'trees').mkdir(parents=True)
    (root / 'data/game').mkdir(parents=True)
    image_dir = root / 'public/img/buildings'
    image_dir.mkdir(parents=True)
    (image_dir / '35.webp').write_bytes(b'fixture')

    buildings = {str(bid): db_building() | {'ID': bid} for bid in (50, 68, 1734, 1889, 2556)}
    civs = {
        'Franks': {'internal_name': 'Franks', 'Building': [50, 68], 'Tech': [], 'Unit': []},
        'Incas': {'internal_name': 'Incas', 'Building': [50, 2556], 'Tech': [], 'Unit': []},
        'Poles': {'internal_name': 'Poles', 'Building': [50, 1734], 'Tech': [], 'Unit': []},
        'Khitans': {'internal_name': 'Khitans', 'Building': [68, 1889], 'Tech': [], 'Unit': []},
    }
    if alter_canonical:
        alter_canonical(civs)
    (cache / 'data.json').write_text(json.dumps({'civs': civs, 'data': {'Building': buildings}}), encoding='utf-8')
    (cache / 'en.json').write_text('{}', encoding='utf-8')
    (cache / 'zh.json').write_text('{}', encoding='utf-8')

    trees = {
        'FRANKS': [tree_node(68, 68, 'ResearchedCompleted', 'Mill'), tree_node(50, 68, 'ResearchedCompleted', 'Farm', 68)],
        'INCAS': [
            tree_node(2556, 2556, 'ResearchedCompleted', 'Settlement'),
            tree_node(68, 68, 'NotAvailable', 'Mill'),
            tree_node(50, 50, 'ResearchedCompleted', 'Farm', 2556),
        ],
        'POLES': [
            tree_node(1734, 1734, 'ResearchedCompleted', 'Folwark'),
            tree_node(68, 68, 'NotAvailable', 'Mill'),
            tree_node(50, 1734, 'ResearchedCompleted', 'Farm', 1734),
        ],
        'KHITANS': [
            tree_node(68, 68, 'ResearchedCompleted', 'Mill'),
            tree_node(1889, 1889, 'ResearchedCompleted', 'Pasture'),
            tree_node(50, 50, 'NotAvailable', 'Farm', 1889),
        ],
    }
    for filename, nodes in trees.items():
        (cache / 'trees' / (filename + '.json')).write_text(json.dumps({'buildings': nodes, 'units_techs': []}), encoding='utf-8')
    return cache


def run_fixture(root, cache):
    env = os.environ.copy()
    env['AOE_CACHE'] = str(cache)
    return subprocess.run([sys.executable, str(SCRIPT)], cwd=root, env=env, text=True, capture_output=True, check=False)


def set_armours(cache, building_id, rows):
    path = cache / 'data.json'
    source = json.loads(path.read_text(encoding='utf-8'))
    building = source['data']['Building'][str(building_id)]
    if rows is None:
        building.pop('Armours', None)
    else:
        building['Armours'] = rows
    path.write_text(json.dumps(source), encoding='utf-8')


def grid_cell(use_type, node_id, host_id, name, status='ResearchedCompleted'):
    prefix = use_type if use_type is not None else 'Unknown'
    cell = {
        'age_id': 1,
        'building_id': host_id,
        'building_in_new_column': False,
        'building_upgraded_from_id': -1,
        'grid': [[None]],
        'help_string_id': 79000 + node_id,
        'id': '%s_%d_%d' % (prefix, node_id, host_id),
        'link_id': -1,
        'link_node_type': '',
        'name': name,
        'name_string_id': 14000 + node_id,
        'node_id': node_id,
        'node_status': status,
        'node_type': 'BuildingNonTech' if use_type == 'Building' else 'Research',
        'picture_index': 35,
        'row': 0,
    }
    if use_type is not None:
        cell['use_type'] = use_type
    return cell


def add_dock_collision_fixture(cache):
    data_path = cache / 'data.json'
    source = json.loads(data_path.read_text(encoding='utf-8'))
    for bid in (45, 103, 199, 1189):
        source['data']['Building'][str(bid)] = db_building() | {'ID': bid}
    source['civs']['Franks']['Building'].extend([45, 103, 199])
    source['civs']['Malay'] = {'internal_name': 'Malay', 'Building': [45, 199, 1189], 'Tech': [], 'Unit': []}
    data_path.write_text(json.dumps(source), encoding='utf-8')

    franks_path = cache / 'trees' / 'FRANKS.json'
    franks = json.loads(franks_path.read_text(encoding='utf-8'))
    franks_dock = tree_node(45, 45, 'ResearchedCompleted', 'Dock')
    franks_dock['grid'] = [['Unit_21_45', 'Tech_34_45', 'Tech_906_45'], ['Building_199_45', None, None]]
    franks_smith = tree_node(103, 103, 'ResearchedCompleted', 'Blacksmith')
    franks_smith['grid'] = [['Tech_199_103']]
    franks['buildings'].extend([franks_dock, franks_smith])
    franks['units_techs'].extend([
        grid_cell('Unit', 21, 45, 'War Galley'),
        grid_cell('Tech', 34, 45, 'Medium Warship'),
        grid_cell('Tech', 906, 45, 'Fishing Lines'),
        grid_cell('Building', 199, 45, 'Fish Trap'),
        grid_cell('Tech', 199, 103, 'Fletching'),
    ])
    franks_path.write_text(json.dumps(franks), encoding='utf-8')

    malay_dock = tree_node(45, 45, 'ResearchedCompleted', 'Dock')
    malay_dock['grid'] = [['Unit_21_45', 'Tech_65_45'], ['Building_199_45', 'Building_1189_45']]
    malay = {
        'buildings': [malay_dock],
        'units_techs': [
            grid_cell('Unit', 21, 45, 'War Galley'),
            grid_cell('Tech', 65, 45, 'Gillnets'),
            grid_cell('Building', 199, 45, 'Fish Trap'),
            grid_cell('Building', 1189, 45, 'Harbor'),
        ],
    }
    (cache / 'trees' / 'MALAY.json').write_text(json.dumps(malay), encoding='utf-8')


class BuildingsBuildAvailabilityTests(unittest.TestCase):
    def test_node_id_preserves_mill_folwark_and_settlement_farms(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            cache = write_fixture(root)
            result = run_fixture(root, cache)
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = {row['id']: row for row in json.loads((root / 'data/game/buildings.json').read_text(encoding='utf-8'))}
            self.assertEqual(rows[50]['civs'], ['Franks', 'Incas', 'Poles'])
            self.assertEqual(rows[68]['civs'], ['Franks', 'Khitans'])
            self.assertEqual(rows[1734]['civs'], ['Poles'])
            self.assertEqual(rows[1889]['civs'], ['Khitans'])
            self.assertEqual(rows[2556]['civs'], ['Incas'])

    def test_canonical_mismatch_fails_closed_in_both_directions(self):
        cases = [
            (lambda civs: civs['Incas']['Building'].remove(50), "tree-only=['Incas']"),
            (lambda civs: civs['Khitans']['Building'].append(50), "source-only=['Khitans']"),
        ]
        for mutate, needle in cases:
            with self.subTest(needle=needle), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                cache = write_fixture(root, mutate)
                result = run_fixture(root, cache)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(needle, result.stderr)
                self.assertFalse((root / 'data/game/buildings.json').exists())

    def test_armours_preserve_source_order_zero_negative_unknown_and_legacy_barm(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            cache = write_fixture(root)
            set_armours(cache, 50, [
                {'Class': 3, 'Amount': 11},
                {'Class': 0, 'Amount': 0},
                {'Class': 31, 'Amount': 8},
                {'Class': 999, 'Amount': -2},
                {'Class': 26, 'Amount': 0},
                {'Class': 11, 'Amount': 16},
            ])
            set_armours(cache, 68, [])
            set_armours(cache, 1734, None)
            result = run_fixture(root, cache)
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = {row['id']: row for row in json.loads((root / 'data/game/buildings.json').read_text(encoding='utf-8'))}
            self.assertEqual(rows[50]['armours'], [
                {'classId': 3, 'amount': 11, 'label': '穿刺'},
                {'classId': 0, 'amount': 0},
                {'classId': 31, 'amount': 8, 'label': '特殊近战'},
                {'classId': 999, 'amount': -2},
                {'classId': 26, 'amount': 0, 'label': '城堡'},
                {'classId': 11, 'amount': 16, 'label': '所有建筑'},
            ])
            self.assertEqual(rows[50]['barm'], 16)
            self.assertEqual(rows[68]['armours'], [])
            self.assertNotIn('armours', rows[1734])
            self.assertEqual(rows[1734]['barm'], 0)

    def test_invalid_armour_tables_fail_closed_without_partial_data(self):
        cases = [
            ('not-array', 'building Armours must be an array'),
            ([{'Class': -1, 'Amount': 1}], 'non-negative integer'),
            ([{'Class': True, 'Amount': 1}], 'non-negative integer'),
            ([{'Class': 1.5, 'Amount': 1}], 'non-negative integer'),
            ([{'Class': 3}], 'Amount must be finite'),
            ([{'Class': 3, 'Amount': float('nan')}], 'Amount must be finite'),
            ([{'Class': 3, 'Amount': 1}, {'Class': 3, 'Amount': 2}], 'Class IDs must be unique'),
        ]
        for rows, message in cases:
            with self.subTest(message=message), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                cache = write_fixture(root)
                set_armours(cache, 50, rows)
                result = run_fixture(root, cache)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn(message, result.stderr)
                self.assertFalse((root / 'data/game/buildings.json').exists())

    def test_mixed_grid_classifies_by_use_type_and_skips_building_cells(self):
        with tempfile.TemporaryDirectory() as directory:
            root = Path(directory)
            cache = write_fixture(root)
            add_dock_collision_fixture(cache)
            result = run_fixture(root, cache)
            self.assertEqual(result.returncode, 0, result.stderr)
            rows = {row['id']: row for row in json.loads((root / 'data/game/buildings.json').read_text(encoding='utf-8'))}
            self.assertEqual(rows[45]['units'], [21])
            self.assertEqual(rows[45]['techs'], [34, 65, 906])
            self.assertNotIn(199, rows[45]['techs'])
            self.assertNotIn(1189, rows[45]['techs'])
            self.assertEqual(rows[103]['techs'], [199])
            self.assertEqual(rows[103]['units'], [])
            self.assertEqual(rows[199]['civs'], ['Franks', 'Malay'])
            self.assertEqual(rows[199]['techs'], [])
            self.assertEqual(rows[199]['units'], [])
            self.assertEqual(rows[1189]['civs'], ['Malay'])
            self.assertEqual(rows[1189]['techs'], [])
            self.assertEqual(rows[1189]['units'], [])

    def test_unknown_grid_use_type_fails_closed_without_writing_output(self):
        cases = [
            ('Mystery', 'Mystery_777_45', "'Mystery'"),
            (None, 'Unknown_777_45', 'None'),
        ]
        for use_type, cell_id, needle in cases:
            with self.subTest(use_type=use_type), tempfile.TemporaryDirectory() as directory:
                root = Path(directory)
                cache = write_fixture(root)
                add_dock_collision_fixture(cache)
                franks_path = cache / 'trees' / 'FRANKS.json'
                franks = json.loads(franks_path.read_text(encoding='utf-8'))
                dock = next(b for b in franks['buildings'] if b['node_id'] == 45)
                dock['grid'][1][1] = cell_id
                franks['units_techs'].append(grid_cell(use_type, 777, 45, 'Mystery Node'))
                franks_path.write_text(json.dumps(franks), encoding='utf-8')
                result = run_fixture(root, cache)
                self.assertNotEqual(result.returncode, 0)
                self.assertIn('ValueError', result.stderr)
                self.assertIn(cell_id, result.stderr)
                self.assertIn(needle, result.stderr)
                self.assertFalse((root / 'data/game/buildings.json').exists())


if __name__ == '__main__':
    unittest.main()
