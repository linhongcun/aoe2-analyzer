#!/usr/bin/env python3
"""数据更新覆盖清单。只读源码和清单，不跑生成器，不下载 .dat，不改 pin。

用法：python3 scripts/data_update_coverage.py
npm run data:update / data:status 会在接触网络和生成器之前调用 check()。
清单：data/sources/data_update_coverage.json。说明：docs/DATA-UPDATE.md。
"""
from __future__ import annotations

import ast
import json
import re
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
MANIFEST_PATH = 'data/sources/data_update_coverage.json'
RUNNERS = {'node', 'npx', 'vite-node'}
ALIASES_ID = 'aliases'
ALIASES_PATH = 'src/data/aliases.ts'
ALIASES_EVIDENCE_FILE = 'docs/DATA-UPDATE.md'
ALIASES_GUIDE_SECTION = '## 人工可以改什么'
ALIASES_GUIDE_TABLE_HEADER = ('项', '文件', '主人')
ALIASES_GUIDE_LABEL = '搜索别名'
ALIASES_OWNER_REQUIRED_MARKERS = ('Reid 整理、Steve 审', '#3', 'Issue / PR')
ALIASES_REQUIRED_SOURCE_SCOPES: dict[str, tuple[str, ...]] = {
    'unit': ('#44', 'issuecomment-6106741314'),
    'tech': ('#18', '#36'),
}


def read_text(root: Path, rel: str, sources: dict[str, str] | None) -> str:
    if sources is not None and rel in sources:
        return sources[rel]
    return (root / rel).read_text(encoding='utf-8')


def try_read_text(root: Path, rel: str, sources: dict[str, str] | None) -> tuple[str | None, str | None]:
    if sources is not None and rel in sources:
        return sources[rel], None
    try:
        return (root / rel).read_text(encoding='utf-8'), None
    except (OSError, UnicodeError) as exc:
        return None, str(exc)


def _non_empty_str(value: object) -> str | None:
    return value if isinstance(value, str) and value.strip() else None


def _describe_invalid_str(value: object, *, missing: bool) -> str:
    if missing:
        return '缺键'
    if value is None:
        return '为 null'
    if not isinstance(value, str):
        return f'不是字符串（实际类型 {type(value).__name__}）'
    if value == '':
        return '为空串'
    return '为纯空白'


def _parse_md_table_row(line: str) -> tuple[str, str, str] | None:
    if not (line.startswith('|') and line.endswith('|')):
        return None
    cells = [cell.strip() for cell in line[1:-1].split('|')]
    if len(cells) != 3:
        return None
    return cells[0], cells[1], cells[2]


def markdown_table_owner_cells(doc: str, section_heading: str, target_path: str) -> list[tuple[str, str]]:
    """提取指定二级标题下真实 3 列分工表（表头「项 | 文件 | 主人」+ 分隔行后连续表体）中，文件列精确等于 target_path 的 (项, 主人) 列表。"""
    in_section = False
    fence_char: str | None = None
    fence_len = 0
    in_comment = False
    table_state = 'none'
    matches: list[tuple[str, str]] = []
    target_cell = f'`{target_path}`'
    for raw_line in doc.splitlines():
        line = raw_line.strip()
        if fence_char is not None:
            if re.match(rf'^{re.escape(fence_char)}{{{fence_len},}}\s*$', line):
                fence_char = None
                fence_len = 0
            table_state = 'none'
            continue
        if in_comment:
            if '-->' in line:
                in_comment = False
            table_state = 'none'
            continue
        fence_match = re.match(r'^(`{3,}|~{3,})', line)
        if fence_match:
            fence_char = fence_match.group(1)[0]
            fence_len = len(fence_match.group(1))
            table_state = 'none'
            continue
        if '<!--' in line:
            table_state = 'none'
            if '-->' not in line.split('<!--', 1)[1]:
                in_comment = True
            continue
        if re.match(r'^#{1,6}\s', line):
            in_section = line == section_heading
            table_state = 'none'
            continue
        if not in_section:
            continue
        cells = _parse_md_table_row(line)
        if cells is None:
            table_state = 'none'
            continue
        if table_state == 'none':
            if cells == ALIASES_GUIDE_TABLE_HEADER:
                table_state = 'expect_sep'
            continue
        if table_state == 'expect_sep':
            if all(re.fullmatch(r':?-{2,}:?', cell) for cell in cells):
                table_state = 'in_body'
            else:
                table_state = 'expect_sep' if cells == ALIASES_GUIDE_TABLE_HEADER else 'none'
            continue
        if all(re.fullmatch(r':?-{2,}:?', cell) for cell in cells):
            table_state = 'none'
            continue
        if cells[1] == target_cell:
            matches.append((cells[0], cells[2]))
    return matches


def _check_source_evidence(
    item: dict,
    item_id: str,
    source_path: str,
    source_text: str | None,
    required_scopes: dict[str, tuple[str, ...]],
    errors: list[str],
) -> None:
    if 'sourceEvidence' not in item:
        if required_scopes:
            errors.append(f'漏登记：{item_id}（{source_path}）缺少 sourceEvidence 源码来源证据')
        return
    raw_entries = item.get('sourceEvidence')
    if not isinstance(raw_entries, list):
        reason = '为 null' if raw_entries is None else f'不是数组（实际类型 {type(raw_entries).__name__}）'
        errors.append(f'漏登记：{item_id}（{source_path}）的 sourceEvidence 无效（{reason}）')
        return
    if not raw_entries:
        errors.append(f'漏登记：{item_id}（{source_path}）的 sourceEvidence 为空数组')
        return
    seen_scopes: set[str] = set()
    for idx, entry in enumerate(raw_entries):
        if not isinstance(entry, dict):
            errors.append(
                f'漏登记：{item_id}（{source_path}）的 sourceEvidence[{idx}] 必须是对象（实际类型 {type(entry).__name__}）'
            )
            continue
        scope_missing = 'scope' not in entry
        scope = _non_empty_str(entry.get('scope'))
        if scope is None:
            reason = _describe_invalid_str(entry.get('scope'), missing=scope_missing)
            errors.append(f'漏登记：{item_id}（{source_path}）的 sourceEvidence[{idx}].scope 无效（{reason}）')
        elif scope in seen_scopes:
            errors.append(f'漏登记：{item_id}（{source_path}）的 sourceEvidence 重复登记 scope={scope}')
        else:
            seen_scopes.add(scope)

        scope_label = scope or f'sourceEvidence[{idx}]'
        snippet_missing = 'snippet' not in entry
        snippet = _non_empty_str(entry.get('snippet'))
        if snippet is None:
            reason = _describe_invalid_str(entry.get('snippet'), missing=snippet_missing)
            errors.append(
                f'漏登记：{item_id}（{source_path}）的 sourceEvidence {scope_label} snippet 无效（{reason}）'
            )
            continue
        if scope in required_scopes:
            missing_markers = [marker for marker in required_scopes[scope] if marker not in snippet]
            if missing_markers:
                errors.append(
                    f'漏登记：{item_id}（{source_path}）的 sourceEvidence {scope} 缺少必需来源标识（{" / ".join(missing_markers)}）'
                )
        if source_text is not None and snippet not in source_text:
            errors.append(f'漏登记：{item_id} 的 {scope_label} 来源证据不在 {source_path}：{snippet}')

    for req_scope in required_scopes:
        if req_scope not in seen_scopes:
            errors.append(f'漏登记：{item_id}（{source_path}）的 sourceEvidence 缺少必需的 {req_scope} 来源登记')


def load_manifest(root: Path, manifest: dict | None, sources: dict[str, str] | None) -> dict:
    if manifest is not None:
        return manifest
    return json.loads(read_text(root, MANIFEST_PATH, sources))


def assigned_value(source: str, name: str):
    tree = ast.parse(source)
    for node in tree.body:
        if isinstance(node, ast.Assign):
            for target in node.targets:
                if isinstance(target, ast.Name) and target.id == name:
                    return ast.literal_eval(node.value)
    raise ValueError(f'找不到赋值 {name}')


def is_run_call(node: ast.AST) -> bool:
    return isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'run'


def function_named(tree: ast.AST, name: str) -> ast.FunctionDef:
    for node in getattr(tree, 'body', []):
        if isinstance(node, ast.FunctionDef) and node.name == name:
            return node
    raise ValueError(f'找不到函数 {name}')


def run_step(call: ast.Call) -> dict:
    strings: list[str] = []
    template = None
    for arg in call.args:
        if isinstance(arg, ast.Constant) and isinstance(arg.value, str):
            strings.append(arg.value)
        elif isinstance(arg, ast.BinOp) and isinstance(arg.op, ast.Mod):
            template = arg
        elif isinstance(arg, ast.Attribute):
            continue
        else:
            raise ValueError(f'无法识别的 run 参数：{ast.unparse(arg)}')
    if template is not None:
        raise ValueError('run 的路径模板必须位于 for 循环内')
    script = None
    args: list[str] = []
    for value in strings:
        if value.startswith('scripts/'):
            if script:
                raise ValueError(f'一条 run 有两个脚本：{script} 与 {value}')
            script = value
        elif value in RUNNERS:
            continue
        else:
            args.append(value)
    if not script:
        raise ValueError(f'run 没有 scripts/ 路径：{ast.unparse(call)}')
    return {'script': script, 'args': args}


def expand_for(stmt: ast.For, when: str) -> list[dict]:
    if not isinstance(stmt.iter, (ast.Tuple, ast.List)):
        raise ValueError('生成器 for 的名单必须是字面量')
    names = []
    for elt in stmt.iter.elts:
        if not isinstance(elt, ast.Constant) or not isinstance(elt.value, str):
            raise ValueError('生成器 for 的名单必须是字符串')
        names.append(elt.value)
    runs = [node for node in ast.walk(stmt) if is_run_call(node)]
    if len(runs) != 1:
        raise ValueError('生成器 for 必须恰好有一条 run')
    call = runs[0]
    templates = [arg for arg in call.args if isinstance(arg, ast.BinOp) and isinstance(arg.op, ast.Mod)]
    if len(templates) != 1:
        raise ValueError('生成器 for 的 run 必须使用一条 % 路径模板')
    left = templates[0].left
    if not isinstance(left, ast.Constant) or left.value != 'scripts/%s_build.py':
        raise ValueError('生成器 for 的路径模板必须是 scripts/%s_build.py')
    return [{'script': f'scripts/{name}_build.py', 'args': [], 'when': when} for name in names]


def orchestration_steps(source: str) -> list[dict]:
    tree = ast.parse(source)
    main = function_named(tree, 'main')
    steps: list[dict] = []

    def walk(stmts: list[ast.stmt], when: str) -> None:
        for stmt in stmts:
            if isinstance(stmt, ast.Try) or any(isinstance(node, ast.Try) for node in ast.walk(stmt)):
                if any(is_run_call(node) for node in ast.walk(stmt)):
                    raise ValueError('run 被 try 包住，生成失败不能继续')
            if isinstance(stmt, ast.If):
                cond = ast.unparse(stmt.test)
                body_has_run = any(is_run_call(node) for node in ast.walk(ast.Module(body=stmt.body, type_ignores=[])))
                walk(stmt.body, cond if body_has_run else when)
                if stmt.orelse:
                    walk(stmt.orelse, cond)
                continue
            if isinstance(stmt, ast.For):
                if any(is_run_call(node) for node in ast.walk(stmt)):
                    steps.extend(expand_for(stmt, when))
                continue
            if isinstance(stmt, ast.Expr) and is_run_call(stmt.value):
                step = run_step(stmt.value)
                step['when'] = when
                steps.append(step)
                continue
            if any(is_run_call(node) for node in ast.walk(stmt)):
                raise ValueError(f'无法归类的 run：{ast.unparse(stmt)[:180]}')

    walk(main.body, 'always')
    return steps


def is_subprocess_run(node: ast.AST) -> bool:
    return (
        isinstance(node, ast.Call)
        and isinstance(node.func, ast.Attribute)
        and node.func.attr == 'run'
        and isinstance(node.func.value, ast.Name)
        and node.func.value.id == 'subprocess'
    )


def require_check(call: ast.Call) -> None:
    checked = any(kw.arg == 'check' and isinstance(kw.value, ast.Constant) and kw.value.value is True for kw in call.keywords)
    if not checked:
        raise ValueError('build_data.py 的 subprocess.run 缺少 check=True')


def script_from_subprocess(call: ast.Call) -> str:
    if not call.args or not isinstance(call.args[0], ast.List):
        raise ValueError(f'无法识别 build_data.py 的 subprocess.run：{ast.unparse(call)}')
    scripts = [arg.value for arg in call.args[0].elts if isinstance(arg, ast.Constant) and isinstance(arg.value, str) and arg.value.startswith('scripts/')]
    if len(scripts) != 1:
        raise ValueError(f'无法识别 build_data.py 的 subprocess.run：{ast.unparse(call)}')
    return scripts[0]


def nested_scripts(source: str) -> list[str]:
    tree = ast.parse(source)
    found: list[str] = []
    seen: list[ast.Call] = []
    loop_runs = 0
    for node in tree.body:
        if isinstance(node, ast.For) and isinstance(node.iter, ast.List):
            calls = [child for child in ast.walk(node) if is_subprocess_run(child)]
            if not calls:
                continue
            if len(calls) != 1:
                raise ValueError('build_data.py 的生成器 for 必须恰好一条 subprocess.run')
            require_check(calls[0])
            seen.append(calls[0])
            loop_runs += 1
            for elt in node.iter.elts:
                if not isinstance(elt, ast.Constant) or not isinstance(elt.value, str):
                    raise ValueError('build_data.py 的生成器名单必须是字符串')
                found.append('scripts/' + elt.value)
        elif isinstance(node, ast.Expr) and is_subprocess_run(node.value):
            require_check(node.value)
            seen.append(node.value)
            found.append(script_from_subprocess(node.value))
    all_runs = [node for node in ast.walk(tree) if is_subprocess_run(node)]
    if len(all_runs) != len(seen):
        raise ValueError('build_data.py 有无法归类的 subprocess.run')
    if loop_runs != 1:
        raise ValueError('build_data.py 必须用恰好一个 for 调用成批生成器')
    return found


def context_prefixes(source: str) -> list[str]:
    tree = ast.parse(source)
    found = []
    for node in tree.body:
        targets = node.targets if isinstance(node, ast.Assign) else []
        for target in targets:
            if isinstance(target, ast.Name) and target.id.endswith('_CONTEXT_TECHS'):
                found.append(target.id[: -len('_CONTEXT_TECHS')])
    return found


def mechanism_keys(source: str) -> list[str]:
    match = re.search(r'^export const CIV_MECHANISMS\b[^=]*=\s*\{', source, re.M)
    if not match:
        raise ValueError('找不到 CIV_MECHANISMS')
    keys: list[str] = []
    i, n = match.end(), len(source)
    depth = 1
    expect_key = True
    while i < n and depth > 0:
        ch = source[i]
        nxt = source[i + 1] if i + 1 < n else ''
        if ch == '/' and nxt == '/':
            end = source.find('\n', i + 2)
            i = n if end < 0 else end + 1
            continue
        if ch == '/' and nxt == '*':
            end = source.find('*/', i + 2)
            if end < 0:
                raise ValueError('找不到 CIV_MECHANISMS')
            i = end + 2
            continue
        if ch in ("'", '"', '`'):
            quote = ch
            i += 1
            while i < n:
                if source[i] == '\\':
                    i += 2
                    continue
                if source[i] == quote:
                    i += 1
                    break
                i += 1
            else:
                raise ValueError('找不到 CIV_MECHANISMS')
            continue
        if ch == '{':
            depth += 1
            expect_key = False
            i += 1
            continue
        if ch == '}':
            depth -= 1
            i += 1
            continue
        if depth == 1:
            if ch == ',':
                expect_key = True
                i += 1
                continue
            if expect_key and (ch.isalpha() or ch == '_'):
                start = i
                while i < n and (source[i].isalnum() or source[i] == '_'):
                    i += 1
                ident = source[start:i]
                j = i
                while j < n and source[j] in ' \t\r\n':
                    j += 1
                if j < n and source[j] == ':' and ident[0].isupper():
                    keys.append(ident)
                expect_key = False
                continue
        i += 1
    if depth != 0 or not keys:
        raise ValueError('找不到 CIV_MECHANISMS')
    return keys


def economy_imports(source: str) -> list[str]:
    return re.findall(r"""from ['\"]\./([A-Za-z0-9]+Economy)['\"]""", source)


def run_fails_closed(source: str) -> bool:
    tree = ast.parse(source)
    fn = function_named(tree, 'run')
    if any(isinstance(node, ast.Try) for node in ast.walk(tree)):
        return False
    for node in ast.walk(fn):
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Attribute) and node.func.attr == 'run':
            if any(kw.arg == 'check' and isinstance(kw.value, ast.Constant) and kw.value.value is True for kw in node.keywords):
                return True
    return False


def coverage_wired(source: str, stop_message: str) -> bool:
    tree = ast.parse(source)
    main = function_named(tree, 'main')
    imported = False
    called = False
    for node in ast.walk(main):
        if isinstance(node, ast.ImportFrom) and node.module == 'data_update_coverage':
            imported = any(alias.name == 'check' for alias in node.names)
        if isinstance(node, ast.Call) and isinstance(node.func, ast.Name) and node.func.id == 'check':
            called = True
    return imported and called and stop_message in source


def compare_steps(actual: list[dict], manifest: dict) -> list[str]:
    errors = []
    conditions = manifest['conditions']
    expected = []
    for step in manifest['orchestrated']:
        when = step['when']
        if when == 'always':
            expression = 'always'
        elif when not in conditions:
            errors.append(f'漏登记：编排条件 {when} 没有写在 conditions')
            expression = when
        else:
            expression = conditions[when]
        expected.append((step['script'], tuple(step.get('args') or []), expression))
    got = [(step['script'], tuple(step['args']), step['when']) for step in actual]
    if got != expected:
        errors.append('编排漂移：data_update.py 的运行顺序与覆盖清单不一致')
        errors.append('实际：' + ' | '.join(f'{script}{list(args)}@{when}' for script, args, when in got))
        errors.append('清单：' + ' | '.join(f'{script}{list(args)}@{when}' for script, args, when in expected))
    return errors


def classify_builds(build_names: list[str], manifest: dict) -> list[str]:
    classified = set()
    for step in manifest['orchestrated']:
        name = Path(step['script']).name
        if name.endswith('_build.py'):
            classified.add(name)
    for step in manifest['nestedInBuildData']:
        name = Path(step['script']).name
        if name.endswith('_build.py'):
            classified.add(name)
    for step in manifest['intentionalSkips']:
        name = Path(step['script']).name
        if name.endswith('_build.py'):
            classified.add(name)
    errors = []
    for name in build_names:
        if name not in classified:
            errors.append(f'漏登记：scripts/{name} 未列入编排、嵌套或故意不跑')
    known = {Path(step['script']).name for step in manifest['orchestrated'] + manifest['nestedInBuildData'] + manifest['intentionalSkips']}
    for name in sorted(classified):
        if name not in build_names and name in known:
            errors.append(f'编排漂移：清单登记了 scripts/{name}，仓库里没有这个文件')
    return errors


def check(
    root: Path | None = None,
    *,
    manifest: dict | None = None,
    sources: dict[str, str] | None = None,
    extra_build_scripts: list[str] | None = None,
    extra_economy: list[str] | None = None,
) -> list[str]:
    root = root or ROOT
    errors: list[str] = []
    try:
        data = load_manifest(root, manifest, sources)
    except (OSError, json.JSONDecodeError, UnicodeError) as exc:
        return [f'漏登记：无法读取覆盖清单：{exc}']
    if data.get('schemaVersion') != 1:
        errors.append('漏登记：覆盖清单 schemaVersion 必须为 1')

    def text(rel: str) -> str:
        try:
            return read_text(root, rel, sources)
        except OSError as exc:
            errors.append(f'漏登记：找不到 {rel}：{exc}')
            return ''

    data_update = text('scripts/data_update.py')
    build_data = text('scripts/build_data.py')
    try:
        actual = orchestration_steps(data_update) if data_update else []
        errors.extend(compare_steps(actual, data))
    except (SyntaxError, ValueError) as exc:
        errors.append(f'编排漂移：无法解析 data_update.py 的运行步骤：{exc}')
    try:
        nested = nested_scripts(build_data) if build_data else []
        expected_nested = [step['script'] for step in data['nestedInBuildData']]
        if nested != expected_nested:
            errors.append('编排漂移：build_data.py 的嵌套生成器与覆盖清单不一致')
            errors.append('实际：' + ' | '.join(nested))
            errors.append('清单：' + ' | '.join(expected_nested))
    except (SyntaxError, ValueError) as exc:
        errors.append(f'编排漂移：无法解析 build_data.py：{exc}')

    builds = sorted(path.name for path in (root / 'scripts').glob('*_build.py'))
    builds.extend(extra_build_scripts or [])
    errors.extend(classify_builds(builds, data))
    skip_scripts = {step['script'] for step in data['intentionalSkips']}
    direct_scripts = {step['script'] for step in data['orchestrated']}
    nested_set = {step['script'] for step in data['nestedInBuildData']}
    for script in sorted(skip_scripts & (direct_scripts | nested_set)):
        errors.append(f'编排漂移：{script} 不能同时列入故意不跑和实际运行')
    for required in ('scripts/map_previews.py', 'scripts/map_catalog_build.py'):
        if required not in skip_scripts:
            errors.append(f'漏登记：{required} 必须列入故意不跑')
    for basename in ('map_previews.py', 'map_catalog_build.py'):
        if basename in data_update:
            errors.append(f'补丁历史：data_update.py 不得写入或调用 {basename}')
    if 'patch_notes.write(' not in data_update:
        errors.append('编排漂移：data_update.py 不再经 patch_notes.write 写补丁说明记录和排版')
    stop_message = data.get('failFast', {}).get('stopMessage', '')
    try:
        if not run_fails_closed(data_update):
            errors.append('失败即停：data_update.run 必须使用 subprocess.run(..., check=True)，且不能用 try 吞掉失败')
        if not stop_message or not coverage_wired(data_update, stop_message):
            errors.append('失败即停：data_update.main 必须在生成前调用覆盖检查，失败则停止且不运行生成器')
    except (SyntaxError, ValueError) as exc:
        errors.append(f'失败即停：无法解析 data_update.py 的失败即停结构：{exc}')

    civs = text('scripts/civs_build.py')
    try:
        if civs and any(isinstance(node, ast.Try) for node in ast.walk(ast.parse(civs))):
            errors.append('失败即停：civs_build.py 用 try 包住了校正逻辑，不能静默跳过')
    except SyntaxError as exc:
        errors.append(f'失败即停：无法解析 civs_build.py：{exc}')
    for message in data.get('failFast', {}).get('civTextMessages', []):
        if message not in civs:
            errors.append(f'失败即停：civs_build.py 缺少校正失败即停的语句：{message}')

    raw_human_items = data.get('humanItems')
    if not isinstance(raw_human_items, list):
        errors.append(f'漏登记：覆盖清单（{MANIFEST_PATH}）缺少有效的 humanItems 列表，未登记 {ALIASES_ID}')
    else:
        seen_ids: set[str] = set()
        alias_count = 0
        for idx, item in enumerate(raw_human_items):
            if not isinstance(item, dict):
                errors.append(
                    f'漏登记：humanItems[{idx}]（{MANIFEST_PATH}）必须是对象（实际类型 {type(item).__name__}）'
                )
                continue
            id_missing = 'id' not in item
            item_id = _non_empty_str(item.get('id'))
            label = item_id or f'humanItems[{idx}]'
            if item_id is None:
                reason = _describe_invalid_str(item.get('id'), missing=id_missing)
                errors.append(f'漏登记：humanItems[{idx}]（{MANIFEST_PATH}）的 id 无效（{reason}）')
            elif item_id in seen_ids:
                errors.append(f'漏登记：humanItems（{MANIFEST_PATH}）重复登记 {item_id}')
            else:
                seen_ids.add(item_id)

            is_aliases = item_id == ALIASES_ID

            path_missing = 'path' not in item
            path = _non_empty_str(item.get('path'))
            if path is None:
                reason = _describe_invalid_str(item.get('path'), missing=path_missing)
                if is_aliases:
                    errors.append(
                        f'漏登记：{label}（{MANIFEST_PATH}，期望 {ALIASES_PATH}）的 path 无效（{reason}）'
                    )
                else:
                    errors.append(f'漏登记：{label}（{MANIFEST_PATH}）的 path 无效（{reason}）')

            has_evidence_file = 'evidenceFile' in item
            if has_evidence_file:
                evidence_rel = _non_empty_str(item.get('evidenceFile'))
                if evidence_rel is None:
                    reason = _describe_invalid_str(item.get('evidenceFile'), missing=False)
                    if is_aliases:
                        errors.append(
                            f'漏登记：{label}（{MANIFEST_PATH}，期望 {ALIASES_EVIDENCE_FILE}）的 evidenceFile 无效（{reason}）'
                        )
                    else:
                        errors.append(f'漏登记：{label}（{MANIFEST_PATH}）的 evidenceFile 无效（{reason}）')
            else:
                evidence_rel = None if is_aliases else path

            owner_ctx = (evidence_rel or ALIASES_EVIDENCE_FILE) if is_aliases else (evidence_rel or path or MANIFEST_PATH)
            owner_missing = 'owner' not in item
            owner = _non_empty_str(item.get('owner'))
            if owner is None:
                reason = _describe_invalid_str(item.get('owner'), missing=owner_missing)
                errors.append(f'漏登记：{label}（{owner_ctx}）的 owner 无效（{reason}）')

            oe_missing = 'ownerEvidence' not in item
            owner_evidence = _non_empty_str(item.get('ownerEvidence'))
            if owner_evidence is None:
                reason = _describe_invalid_str(item.get('ownerEvidence'), missing=oe_missing)
                errors.append(f'漏登记：{label}（{owner_ctx}）的 ownerEvidence 无效（{reason}）')

            evidence_text: str | None = None
            if evidence_rel is not None:
                evidence_text, ev_err = try_read_text(root, evidence_rel, sources)
                if ev_err is not None:
                    errors.append(f'漏登记：{label} 找不到证据文件 {evidence_rel}：{ev_err}')
                elif not is_aliases and owner_evidence is not None and owner_evidence not in evidence_text:
                    errors.append(f'漏登记：{label} 的主人证据不在 {evidence_rel}')

            if is_aliases:
                alias_count += 1
                if path is not None and path != ALIASES_PATH:
                    errors.append(f'漏登记：aliases 的 path 错配（期望 {ALIASES_PATH}，实际 {path}）')
                if not has_evidence_file:
                    errors.append(
                        f'漏登记：aliases（{MANIFEST_PATH}）必须显式指定 evidenceFile 为 {ALIASES_EVIDENCE_FILE}'
                    )
                elif evidence_rel is not None and evidence_rel != ALIASES_EVIDENCE_FILE:
                    errors.append(
                        f'漏登记：aliases 的 evidenceFile 错配（期望 {ALIASES_EVIDENCE_FILE}，实际 {evidence_rel}）'
                    )
                if owner is not None:
                    for marker in ALIASES_OWNER_REQUIRED_MARKERS:
                        if marker not in owner:
                            errors.append(
                                f'漏登记：aliases（{owner_ctx}）的 owner 缺少既有分工范围声明（{marker}）'
                            )
                if owner_evidence is not None:
                    for marker in ALIASES_OWNER_REQUIRED_MARKERS:
                        if marker not in owner_evidence:
                            errors.append(
                                f'漏登记：aliases（{owner_ctx}）的 ownerEvidence 缺少既有分工范围声明（{marker}）'
                            )
                if evidence_text is not None and evidence_rel == ALIASES_EVIDENCE_FILE:
                    bound_rows = markdown_table_owner_cells(evidence_text, ALIASES_GUIDE_SECTION, ALIASES_PATH)
                    if not bound_rows:
                        errors.append(
                            f'漏登记：aliases 在 {evidence_rel} 的「{ALIASES_GUIDE_SECTION}」表格中找不到 {ALIASES_PATH} 对应分工行'
                        )
                    elif len(bound_rows) > 1:
                        errors.append(
                            f'漏登记：aliases 在 {evidence_rel} 的「{ALIASES_GUIDE_SECTION}」表格中重复登记了 {ALIASES_PATH} 分工行'
                        )
                    else:
                        row_label, owner_cell = bound_rows[0]
                        if row_label != ALIASES_GUIDE_LABEL:
                            errors.append(
                                f'漏登记：aliases 在 {evidence_rel} 中 {ALIASES_PATH} 对应分工行的项名应为「{ALIASES_GUIDE_LABEL}」，当前为「{row_label}」'
                            )
                        if owner is not None and owner not in owner_cell:
                            errors.append(
                                f'漏登记：aliases 的 owner 与 {evidence_rel} 中 {ALIASES_PATH} 对应分工行不匹配'
                            )
                        if owner_evidence is not None and owner_evidence not in owner_cell:
                            errors.append(
                                f'漏登记：aliases 的 ownerEvidence 与 {evidence_rel} 中 {ALIASES_PATH} 对应分工行不匹配'
                            )

                source_rel = path or ALIASES_PATH
                source_text: str | None = None
                if path is not None:
                    source_text, src_err = try_read_text(root, path, sources)
                    if src_err is not None:
                        errors.append(f'漏登记：aliases 找不到别名源码文件 {path}：{src_err}')
                _check_source_evidence(item, ALIASES_ID, source_rel, source_text, ALIASES_REQUIRED_SOURCE_SCOPES, errors)
            elif path is not None:
                if item_id == 'build-orders':
                    directory = root / path
                    files = sorted(directory.glob('*.json')) if directory.is_dir() else []
                    if not files:
                        errors.append(f'漏登记：{path} 没有开局 JSON')
                    for file in files:
                        try:
                            row = json.loads(file.read_text(encoding='utf-8'))
                        except json.JSONDecodeError:
                            errors.append(f'漏登记：{file.relative_to(root)} 不是 JSON')
                            continue
                        authors = [source.get('author', '') for source in row.get('sources') or [] if isinstance(source, dict)]
                        reviewer = (row.get('review') or {}).get('by', '') if isinstance(row.get('review'), dict) else ''
                        if not any(isinstance(author, str) and author.strip() for author in authors) or not isinstance(reviewer, str) or not reviewer.strip():
                            errors.append(f'漏登记：{file.relative_to(root)} 缺少 sources[].author 或 review.by')
                elif item_id == 'stats-allowlist':
                    allow_text, allow_err = try_read_text(root, path, sources)
                    if allow_err is not None:
                        errors.append(f'漏登记：找不到 {path}：{allow_err}')
                    else:
                        try:
                            parsed = json.loads(allow_text)
                        except json.JSONDecodeError:
                            errors.append(f'漏登记：{path} 不是 JSON')
                            parsed = None
                        if not isinstance(parsed, list):
                            errors.append(f'漏登记：{path} 必须是数组')
                elif item_id == 'map-editorial':
                    map_text, map_err = try_read_text(root, path, sources)
                    if map_err is not None:
                        errors.append(f'漏登记：找不到 {path}：{map_err}')
                    elif '"source": "editorial"' not in map_text:
                        errors.append(f'漏登记：{path} 没有 editorial 编辑文案')
                elif not (root / path).is_file() and not (sources and path in sources):
                    errors.append(f'漏登记：{label} 找不到人工项 {path}')
                if 'sourceEvidence' in item:
                    other_src_text, other_src_err = try_read_text(root, path, sources)
                    if other_src_err is not None:
                        errors.append(f'漏登记：{label} 找不到源码文件 {path}：{other_src_err}')
                    _check_source_evidence(item, label, path, other_src_text, {}, errors)

        if alias_count == 0:
            errors.append(
                f'漏登记：humanItems（{MANIFEST_PATH}）缺少 {ALIASES_ID}（{ALIASES_PATH} / {ALIASES_EVIDENCE_FILE}）登记'
            )

    for item in data['prohibitedManualOverrides']:
        if item['ownerEvidence'] not in text(item['path']):
            errors.append(f'漏登记：{item["path"]} 的回退说明变了')
    guard = data['runtimeGuard']
    guard_text = text(guard['file'])
    if guard_text.count(guard['snippet']) < guard['minimum']:
        errors.append(f'编排漂移：{guard["file"]} 不再在 .dat 已有战斗规则时跳过手工表')

    mechanisms = data['civMechanisms']
    mechanism_file = next(item['file'] for item in mechanisms['registries'] if item['symbol'] == 'CIV_MECHANISMS')
    mechanism_text = text(mechanism_file)
    try:
        keys = mechanism_keys(mechanism_text) if mechanism_text else []
    except ValueError as exc:
        keys = []
        errors.append(f'漏登记：{exc}')
    key_set = set(keys)
    eco = text(mechanisms['contextTechFile'])
    try:
        prefixes = context_prefixes(eco) if eco else []
    except SyntaxError as exc:
        prefixes = []
        errors.append(f'漏登记：无法解析 eco_build.py：{exc}')
    aliases = mechanisms['contextTechAliases']
    for prefix in prefixes:
        civ = aliases.get(prefix)
        if not civ:
            errors.append(f'漏登记：eco_build.py 的 {prefix}_CONTEXT_TECHS 没有文明别名，不能静默忽略')
        elif civ not in key_set:
            errors.append(f'漏登记：{prefix}_CONTEXT_TECHS 对应 {civ}，但 CIV_MECHANISMS 没有这个文明')
    for prefix, civ in aliases.items():
        if prefix not in prefixes:
            errors.append(f'编排漂移：上下文科技别名 {prefix} 在 eco_build.py 中已经不存在')
        if civ not in key_set:
            errors.append(f'漏登记：上下文科技别名 {civ} 不在 CIV_MECHANISMS')
    for registry in mechanisms['registries']:
        body = text(registry['file'])
        if registry['symbol'] not in body:
            errors.append(f'漏登记：{registry["file"]} 缺少 {registry["symbol"]}')
    for rel in mechanisms['existingChecks']:
        body = text(rel)
        if 'CIV_MECHANISMS' not in body and 'checkRegistries' not in body:
            errors.append(f'漏登记：已有机制检查 {rel} 不再检查注册表')
    imported = set(economy_imports(mechanism_text))
    economy_files = [path.name for path in (root / 'src/domain').glob('*Economy.ts')]
    economy_files.extend(extra_economy or [])
    for name in economy_files:
        stem = name.removesuffix('.ts')
        if stem not in imported:
            errors.append(f'漏登记：src/domain/{name} 没有被 buildSimMechanisms.ts import')
    for stem in sorted(imported):
        if not (root / 'src/domain' / f'{stem}.ts').is_file():
            errors.append(f'漏登记：buildSimMechanisms.ts import 了不存在的 {stem}.ts')

    cost = data['costBonuses']
    if cost.get('status') != 'unified-cost-policy' or cost.get('issue') != 864:
        errors.append('编排漂移：费用清单必须登记现行统一策略 unified-cost-policy（#864 已合入），不能再写成双轨或待落地')
    policy = cost.get('policy') or {}
    policy_text = text(policy.get('file', ''))
    if policy.get('evidence') and policy['evidence'] not in policy_text:
        errors.append(f'漏登记：{policy.get("file")} 不再声明现行费用计入策略')
    for symbol in policy.get('symbols') or []:
        if f'export function {symbol}' not in policy_text:
            errors.append(f'编排漂移：costPolicy 缺少现行入口 {symbol}')
    for rel in cost['mustBeProducedBy']:
        if rel not in direct_scripts:
            errors.append(f'漏登记：费用类加成的生成器 {rel} 不在编排里')
    effects_text = text('scripts/effects_build.py')
    if cost['effectsEvidence'] not in effects_text:
        errors.append('编排漂移：effects_build.py 不再写 costDiscounts')
    if cost.get('effectsPolicyEvidence') and cost['effectsPolicyEvidence'] not in effects_text:
        errors.append('编排漂移：effects_build.py 不再把 costDiscounts 交给 costPolicy')
    if cost['ecoEvidence'] not in text('scripts/eco_build.py'):
        errors.append('编排漂移：eco_build.py 的费用说明变了')
    for site in cost.get('callSites') or []:
        body = text(site['file'])
        if site['evidence'] not in body:
            errors.append(f'漏登记：{site["file"]} 缺少现行费用入口 {site["symbol"]}')
        for name in site.get('mustCall') or []:
            if name not in body:
                errors.append(f'编排漂移：{site["file"]} 不再调用 {name}')
        for key in ('groupSkip', 'sharedPolicy'):
            phrase = site.get(key)
            if phrase and phrase not in body:
                errors.append(f'编排漂移：{site["file"]} 不再说明现行费用策略（{phrase}）')

    try:
        pins = json.loads(text('data/sources/data_sources.json'))
    except json.JSONDecodeError as exc:
        pins = {}
        errors.append(f'补丁历史：无法解析 data_sources.json：{exc}')
    asset_sources = pins.get('assetSources') or {}
    if 'mapPreviews' not in asset_sources:
        errors.append('漏登记：data_sources.json 缺少 assetSources.mapPreviews')

    try:
        package = json.loads(text('package.json'))
    except json.JSONDecodeError as exc:
        package = {}
        errors.append(f'编排漂移：无法解析 package.json：{exc}')
    scripts = package.get('scripts') or {}
    for name, command in data['ci']['packageScripts'].items():
        if scripts.get(name) != command:
            errors.append(f'编排漂移：package.json 的 {name} 不再是 {command}')
    workflow_dir = root / data['ci']['workflowDir']
    if workflow_dir.is_dir():
        for workflow in sorted(workflow_dir.glob('*.yml')):
            body = workflow.read_text(encoding='utf-8')
            for token in data['ci']['mustNotReference']:
                if token in body:
                    errors.append(f'编排漂移：{workflow.relative_to(root)} 引用了 {token}。默认 CI 不跑这份清单')
    else:
        errors.append(f'漏登记：找不到 {data["ci"]["workflowDir"]}')

    return errors


def main() -> None:
    errors = check()
    if errors:
        print('数据更新覆盖清单：失败')
        for error in errors:
            print('✗ ' + error)
        raise SystemExit(1)
    manifest = json.loads((ROOT / MANIFEST_PATH).read_text(encoding='utf-8'))
    conditional = sum(1 for step in manifest['orchestrated'] if step['when'] != 'always')
    print('数据更新覆盖清单：通过')
    print(f'编排 {len(manifest["orchestrated"])} 步，其中 {conditional} 步只在 dat、aoe2techtree 变更或 --force 时运行')
    print(f'嵌套 {len(manifest["nestedInBuildData"])} 步（build_data.py）')
    print(f'故意不跑 {len(manifest["intentionalSkips"])} 个')
    print(f'人工项 {len(manifest["humanItems"])} 个')
    print(f'上下文科技别名 {len(manifest["civMechanisms"]["contextTechAliases"])} 个')
    print('未运行生成器，未下载或更新 pin')


if __name__ == '__main__':
    main()
