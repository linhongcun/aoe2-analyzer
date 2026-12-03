"""issue 1776: single-source contrast parser and guard-matrix tests."""
import importlib.util
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent.parent
SCRIPT = ROOT / 'scripts' / 'contrast.py'
spec = importlib.util.spec_from_file_location('contrast1776', SCRIPT)
contrast = importlib.util.module_from_spec(spec)
assert spec.loader is not None
spec.loader.exec_module(contrast)

BASE = '''/* comment with fake braces { :root { --color-bg: #000000; } } */
:root {
  --color-bg: #f7f7f2;
  --color-surface: #fcfcf8;
  --color-surface-2: #f1f2eb;
  --color-control: #e9ebe2;
  --color-tag: #eff1e8;
  --color-text: #242b23;
  --color-text-2: #424d40;
  --color-muted: #586355;
  --color-accent: #755a1f;
  --color-accent-hover: #604918;
  --color-on-accent: #fcfcf8;
  --color-accent-soft: #755a1f1a;
  --color-accent-border: #9d7f42;
  --color-accent-graphic: #9d7f42;
  --color-focus: #755a1f;
  --color-link: #1b5d7a;
  --color-link-soft: #e5eff3;
  --color-good: #25693a;
  --color-good-soft: #e6f1e8;
  --color-bad: #b03025;
  --color-bad-soft: #f9e9e6;
  --color-on-bad: #fcfcf8;
  --color-warn: #8a5208;
  --color-warn-soft: #f8eedc;
  --color-on-warn: #fcfcf8;
  --color-selected: #2b392d;
  --color-on-selected: #fcfcf8;
  --color-route-current: #efe8d5;
  --color-on-route-current: #242b23;
  --color-decorative: #828a7d;
  --color-tree-unit-uq: #783268;
  --color-tree-unit-uq-bg: #f5ebf2;
  --color-tree-unit-rg: #35499e;
  --color-tree-unit-rg-bg: #eaedf8;
  --color-tree-tech-rg: #0b7285;
  --color-timeline-villager: #3c483b;
  --color-on-timeline-villager: #fcfcf8;
  --color-timeline-ageup: #755a1f;
  --color-on-timeline-ageup: #fcfcf8;
  --color-timeline-band: #efe8d5;
  --color-timeline-bad: #b03025;
  --color-on-timeline-bad: #fcfcf8;
  --res-food: #e08a4a;
  --res-wood: #7a5a30;
  --res-gold: #d4a72c;
  --color-on-resource-light: #000000;
  --color-on-resource-dark: #ffffff;
  --color-hero-surface: #f7f7f2;
  --color-hero-scrim-strong: #f7f7f2f5;
  --color-hero-scrim-mid: #f7f7f2d6;
  --color-hero-scrim-edge: #f7f7f229;
  --color-home-hero-surface: #0f1712;
  --color-home-hero-scrim-strong: #0f1712f2;
  --color-home-hero-scrim-mid: #0f1712d4;
  --color-home-hero-scrim-edge: #0f171238;
  --color-home-hero-stats-bg: #0f1712e6;
  --color-home-hero-line: #334539;
  --color-home-hero-text: #f1efe6;
  --color-home-hero-text-2: #d4dad0;
  --color-home-hero-muted: #b2bfb0;
  --color-home-hero-accent: #e0c37f;
  --color-home-hero-accent-hover: #ecd396;
  --color-home-hero-on-accent: #121b15;
  --color-home-hero-btn-bg: #17231ceb;
  --color-home-hero-btn-bg-hover: #213228f5;
  --color-home-hero-btn-border: #6a806f;
  --color-home-hero-focus: #ecd396;
  --c-gold: var(--color-accent);
}
:root[data-theme='dark'] {
  --color-bg: #101713;
}
@media (max-width: 900px) {
  :root {
    --color-bg: #000001;
  }
}
'''


class Contrast1776Test(unittest.TestCase):
    def write_tmp(self, text: str) -> Path:
        tmp = tempfile.NamedTemporaryFile('w', suffix='.css', delete=False)
        with tmp:
            tmp.write(text)
        return Path(tmp.name)

    def test_real_tokens_parse_and_matrix_has_256_checks(self):
        themes = contrast.parse_blocks((ROOT / 'src/shared/styles/tokens.css').read_text())
        self.assertEqual(themes['light']['bg'], '#f7f7f2')
        self.assertEqual(themes['dark']['bg'], '#101713')
        self.assertEqual(len(contrast.checks_for_theme(themes['light'])), 128)
        self.assertEqual(len(contrast.checks_for_theme(themes['dark'])), 128)
        self.assertIn('font-serif', themes['light'])
        self.assertIn('res-food', themes['dark'])

    def test_nested_media_root_does_not_pollute_top_level(self):
        parsed = contrast.parse_blocks(BASE)
        self.assertEqual(parsed['light']['bg'], '#f7f7f2')
        self.assertEqual(parsed['dark']['bg'], '#101713')

    def test_missing_dark_block_is_structural_error(self):
        broken = BASE[:BASE.index(":root[data-theme='dark']")]
        with self.assertRaisesRegex(ValueError, 'dark'):
            contrast.parse_blocks(broken)

    def test_var_resolution_and_cycle_detection(self):
        parsed = contrast.parse_blocks(BASE)
        scope = parsed['light']
        self.assertEqual(contrast.resolve_var(scope['c-gold'], scope), '#755a1f')
        cyclic = {'a': 'var(--b)', 'b': 'var(--a)'}
        with self.assertRaisesRegex(ValueError, 'cyclic'):
            contrast.resolve_var(cyclic['a'], cyclic)

    def test_hex8_and_rgba_alpha_composite(self):
        fg = contrast.parse_color('#755a1f1a')
        bg = contrast.parse_color('#f7f7f2')
        self.assertEqual(fg[3], 26 / 255)
        self.assertEqual(contrast.composite(fg, bg), (234, 231, 220))
        rgba = contrast.parse_color('rgba(117, 90, 31, 10.2%)')
        self.assertEqual(rgba[:3], (117, 90, 31))
        self.assertAlmostEqual(rgba[3], 0.102)

    def test_cli_is_cwd_independent(self):
        result = subprocess.run([sys.executable, str(SCRIPT)], cwd='/tmp', text=True, capture_output=True)
        self.assertEqual(result.returncode, 0, result.stderr + result.stdout[-1000:])
        self.assertIn('全部 256 组达标', result.stdout)

    def test_timeline_resource_violation_fails(self):
        bad = BASE.replace('--color-on-resource-light: #000000;', '--color-on-resource-light: #edece2;', 1)
        path = self.write_tmp(bad)
        result = subprocess.run([sys.executable, str(SCRIPT), '--tokens', str(path)], text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('on-resource-light', result.stdout)
        self.assertIn('FAIL', result.stdout)

    def test_cli_tokens_violation_fails_nonzero(self):
        bad = BASE.replace('--color-text: #242b23;', '--color-text: #f7f7f2;', 1)
        path = self.write_tmp(bad)
        result = subprocess.run([sys.executable, str(SCRIPT), '--tokens', str(path)], text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('FAIL', result.stdout)

    def test_missing_required_token_fails(self):
        broken = BASE.replace('  --color-bg: #f7f7f2;\n', '', 1)
        path = self.write_tmp(broken)
        result = subprocess.run([sys.executable, str(SCRIPT), '--tokens', str(path)], text=True, capture_output=True)
        self.assertNotEqual(result.returncode, 0)
        self.assertIn('missing token', result.stderr)

    def test_matrix_keeps_legacy_guard_names(self):
        themes = contrast.parse_blocks((ROOT / 'src/shared/styles/tokens.css').read_text())
        rows = contrast.checks_for_theme(themes['light'])
        pairs = {(fg, bg) for fg, bg, *_ in rows}
        for fg, bgs in {
            'text': {'bg', 'surface', 'surface-2', 'control', 'tag', 'bad-soft', 'good-soft', 'warn-soft', 'link-soft'},
            'muted': {'bg', 'surface', 'surface-2', 'control', 'tag'},
            'link': {'bg', 'surface', 'surface-2', 'tag'},
            'good': {'bg', 'surface', 'surface-2', 'tag'},
            'bad': {'bg', 'surface', 'surface-2'},
            'warn': {'bg', 'surface', 'surface-2'},
            'tree-tech-rg': {'bg', 'surface', 'surface-2', 'control'},
            'home-hero-text': {'home-hero-surface', 'home-hero-scrim-strong/white', 'home-hero-stats-bg/white', 'home-hero-btn-bg/white'},
            'home-hero-on-accent': {'home-hero-accent', 'home-hero-accent-hover'},
            'home-hero-btn-border': {'home-hero-surface'},
            'home-hero-focus': {'home-hero-surface', 'home-hero-stats-bg/white'},
        }.items():
            for bg in bgs:
                self.assertIn((fg, bg), pairs)


if __name__ == '__main__':
    unittest.main()
