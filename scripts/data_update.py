#!/usr/bin/env python3
"""补丁数据更新：npm run data:update [-- --check | --force]

1. 检查上游：auto-mods 的 dat 最新提交、aoe2techtree data/ 最新提交、halfon 最新提交；从提交信息识别补丁号。
2. 若有更新：下载新 .dat 并计算 sha256、记录特征标记 → 更新 data/sources/data_sources.json；
   重新生成全部 JSON（npm run data 等价流程）、effects.json、效果审计（data/reports/effects-audit.json 及其排版），运行基础数值对账；
   把差异写入 data/patch-notes/<patch>.json，排版写入 docs/patch-notes/<patch>.md 并打印。
3. 永不自动提交：请自行检查 git diff 后提交。
开始前先跑覆盖清单（scripts/data_update_coverage.py）。清单失败则退出，不查询上游，不跑生成器，不改 pin。
审阅后冻结来源：重复传入 --source-ref dat=<完整SHA>、aoe2techtree=<完整SHA>、halfon=<完整SHA>，三项必须齐全。
--check：只报告是否有更新（有更新时退出码 10）。--force：即使无更新也重跑生成流程。
环境变量 GITHUB_TOKEN（可选）：提高 GitHub API 速率限制。"""
import argparse, datetime, hashlib, json, os, re, shutil, subprocess, sys, urllib.request
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
from data_diff import detect_patch, diff, load_dir  # noqa: E402
import patch_notes  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent
SRC = ROOT / 'data/sources/data_sources.json'
CACHE = ROOT / 'scripts' / '.cache'
PATHS = {'dat': 'dat/empires2_x2_p1.dat', 'aoe2techtree': 'data/data.json', 'halfon': 'data/units_buildings_techs.de.json'}


def gh(path):
    req = urllib.request.Request('https://api.github.com/' + path, headers={'Accept': 'application/vnd.github+json'})
    if os.environ.get('GITHUB_TOKEN'): req.add_header('Authorization', 'Bearer ' + os.environ['GITHUB_TOKEN'])
    return json.load(urllib.request.urlopen(req))


def beijing_date(ts: str) -> str:
    """GitHub 提交时间（ISO 8601，如 2026-09-22T19:21:29Z）换算成北京时间（UTC+8）的日期 YYYY-MM-DD（#335：站内日期一律按北京时间）。"""
    t = datetime.datetime.fromisoformat(ts.replace('Z', '+00:00'))
    return t.astimezone(datetime.timezone(datetime.timedelta(hours=8))).date().isoformat()


def beijing_today(now=None) -> str:
    """北京时间（UTC+8）的当天日期 YYYY-MM-DD，与机器时区无关；now 可注入（带时区的 datetime 或 ISO 时间戳），默认当前时刻。"""
    if now is None:
        now = datetime.datetime.now(datetime.timezone.utc)
    if isinstance(now, str):
        return beijing_date(now)
    if now.tzinfo is None:
        raise ValueError('beijing_today(now) 需要带时区的时间')
    return beijing_date(now.isoformat())


def latest(repo, path):
    c = gh('repos/%s/commits?path=%s&per_page=1' % (repo, path))[0]
    return {'commit': c['sha'], 'date': beijing_date(c['commit']['committer']['date']), 'message': c['commit']['message'].splitlines()[0]}


def parse_args(argv):
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    parser.add_argument('--force', action='store_true')
    parser.add_argument('--source-ref', action='append', default=[], metavar='SOURCE=SHA')
    args = parser.parse_args(argv)
    refs = {}
    for item in args.source_ref:
        key, sep, ref = item.partition('=')
        if not sep or key not in PATHS or key in refs or not re.fullmatch(r'[0-9a-f]{40}', ref):
            parser.error('--source-ref 必须为不重复的 dat/aoe2techtree/halfon=<40位小写SHA>')
        refs[key] = ref
    if refs and set(refs) != set(PATHS):
        parser.error('冻结来源必须同时提供 dat、aoe2techtree、halfon，不能混用已审阅提交和最新分支')
    args.source_refs = refs
    return args


def frozen(repo, ref):
    c = gh('repos/%s/commits/%s' % (repo, ref))
    if c['sha'] != ref:
        raise SystemExit('✗ 固定来源返回的提交与已审阅 SHA 不符')
    return {'commit': c['sha'], 'date': beijing_date(c['commit']['committer']['date']), 'message': c['commit']['message'].splitlines()[0]}


def run(*cmd):
    """失败即停：任一生成器非零退出就中断后续步骤。"""
    print('$', ' '.join(cmd)); subprocess.run(cmd, cwd=ROOT, check=True)


def main():
    args = parse_args(sys.argv[1:])
    from data_update_coverage import check
    errors = check()
    if errors:
        for error in errors:
            print('✗ ' + error)
        raise SystemExit('数据更新覆盖清单未通过，已停止，未运行生成器')
    pins = json.load(open(SRC)); S = pins['sources']
    up = {k: frozen(S[k]['repo'], args.source_refs[k]) if args.source_refs else latest(S[k]['repo'], PATHS[k]) for k in PATHS}
    builds = {detect_patch([row['message']]) for row in up.values()} - {None}
    if args.source_refs and len(builds) > 1:
        raise SystemExit('✗ 固定来源标示的补丁号不一致，先核实来源后再更新')
    patch = detect_patch([up['halfon']['message'], up['aoe2techtree']['message'], up['dat']['message']]) or pins['patch']['build']
    changed = [k for k in up if up[k]['commit'] != S[k]['commit']]
    print('当前固定：DE %s；上游识别补丁：%s' % (pins['patch']['build'], patch))
    for k in up:
        print('  %-13s 固定 %s（%s） / 上游 %s（%s）%s' % (k, S[k]['commit'][:7], S[k]['date'], up[k]['commit'][:7], up[k]['date'], '  ← 有更新' if k in changed else ''))
    if args.check:
        sys.exit(10 if changed else 0)
    if not changed and not args.force:
        print('✓ 已是最新，无需更新。'); return
    if 'dat' in changed and patch == pins['patch']['build']:
        print('⚠ .dat 有新提交但未识别到新补丁号（可能是热修复）；仍按新文件更新，补丁号沿用 %s。' % patch)
    # 快照旧数据
    prev = CACHE / 'prev-data'; shutil.rmtree(prev, ignore_errors=True); prev.mkdir(parents=True)
    for p in (ROOT / 'data/game').glob('*.json'): shutil.copy(p, prev / p.name)
    old_patch = pins['patch']['build']
    # 更新固定版本
    for k in changed:
        S[k].update(commit=up[k]['commit'], date=up[k]['date'])
    if 'dat' in changed or args.force:
        from dat_source import fetch_dat, parse, markers_of, check_markers
        pin = dict(S['dat'], sha256=None)
        p = fetch_dat(pin)
        S['dat']['sha256'] = hashlib.sha256(p.read_bytes()).hexdigest()
        d = parse(p)
        bad = check_markers(d, None)
        if bad: raise SystemExit('✗ 新 .dat 未通过常识检查：' + '；'.join(bad))
        S['dat']['markers'] = markers_of(d)
    if patch != old_patch:
        pins['patch'] = {'build': patch, 'date': up['halfon']['date'] if detect_patch([up['halfon']['message']]) == patch else up['aoe2techtree']['date'],
                         'name': 'DE Update %d' % patch, 'detectedFrom': '%s@%s: %s' % (S['halfon']['repo'], up['halfon']['commit'][:7], up['halfon']['message'])}
    pins['updated'] = beijing_today()
    SRC.write_text(json.dumps(pins, ensure_ascii=False, indent=2) + '\n')
    # 重新生成
    # 核心生成也读取 .dat（时代前置、双射程）；只变 .dat 时同样需要重新生成。
    if set(changed) & {'dat', 'aoe2techtree'} or args.force:
        run(sys.executable, 'scripts/build_data.py')
        run('node', 'scripts/pinyin_build.mjs')
    run(sys.executable, 'scripts/dat_source.py', '--check')
    # 顺序保留依赖：garrison_healing 读取 general/hosts；各导出器保留自身来源门禁。
    for name in ('effects', 'eco', 'market', 'garrison', 'garrison_general', 'trade_income',
                 'construction', 'team_bonuses', 'garrison_healing', 'relic_income', 'generate_resource', 'charge_attack', 'army_research'):
        run(sys.executable, 'scripts/%s_build.py' % name)
    run('npx', 'vite-node', 'scripts/army_cost_usage_build.ts')
    run('npx', 'vite-node', 'scripts/sim_research_prices_build.ts')
    run('npx', 'vite-node', 'scripts/civ_evaluation_build.ts')
    run('npx', 'vite-node', 'scripts/build_orders_check.ts')
    run('npx', 'vite-node', 'scripts/effects_audit.ts')
    run(sys.executable, 'scripts/stats_crosscheck.py')
    # 差异记录（data/patch-notes）与排版（docs/patch-notes）
    note = patch_notes.record(patch, old_patch, S, diff(load_dir(prev), load_dir(ROOT / 'data/game')))
    out = patch_notes.write(note, ROOT)
    print(patch_notes.view(note))
    print('\n✓ 已写入 %s。请检查 git diff 后自行提交（本脚本不会提交）。' % out.relative_to(ROOT))


if __name__ == '__main__':
    main()
