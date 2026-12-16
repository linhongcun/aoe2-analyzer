import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { constructionReferenceProblems } from '../src/content/schema/policy.mjs';
import { LEGACY_SOURCE_BASELINE } from './content-baseline.mjs';
import { schemaFileFor } from './content-schema-catalog.mjs';
import { createSchemaCompiler, SCHEMA_DIRECTORY, SCHEMA_ID_BASE } from './schema-compiler.mjs';

export { createSchemaCompiler, LEGACY_SOURCE_BASELINE, SCHEMA_DIRECTORY, SCHEMA_ID_BASE, schemaFileFor };

let compiler;
const fingerprint = (value) =>
  createHash('sha256')
    .update(JSON.stringify(value) ?? 'undefined')
    .digest('hex');
const pathValue = (data, path) =>
  path
    .split('/')
    .slice(1)
    .reduce((value, key) => value?.[key.replaceAll('~1', '/').replaceAll('~0', '~')], data);
const problem = (file, code, message, path = '') => ({ file, path, code, keyword: code, message });

export function validateDocument(file, data) {
  const schemaFile = schemaFileFor(file);
  if (!schemaFile) return { valid: false, problems: [problem(file, 'coverage', 'JSON 未登记对应 schema')] };
  compiler ??= createSchemaCompiler();
  const validate = compiler.getSchema(SCHEMA_ID_BASE + schemaFile);
  if (!validate) throw new Error(`Schema not registered: ${schemaFile}`);
  const valid = validate(data);
  const problems = valid
    ? []
    : (validate.errors ?? []).map((error) => ({
        file,
        path: error.instancePath,
        code: 'schema',
        keyword: error.keyword,
        schemaPath: error.schemaPath,
        params: { ...error.params },
        message: error.message ?? 'JSON 结构无效',
        ...(error.keyword === 'format' && error.params.format === 'source-text' ? { valueSha256: fingerprint(pathValue(data, error.instancePath)) } : {}),
      }));
  if (valid && file === 'data/game/construction.json')
    problems.push(...constructionReferenceProblems(data).map((entry) => problem(file, 'reference', entry.message, entry.path)));
  return { valid: problems.length === 0, problems };
}

const FORMATIONS_FILE = 'data/content/civ-formations.json';
const FORMATION_PLAYBOOKS_FILE = 'data/content/civ-formation-playbooks.json';
const FORMATION_COUNTERS_FILE = 'data/content/civ-formation-counters.json';
const FORBIDDEN_COUNTER_TEXT_RE = /(?:团战|团队加成|海战|必胜|胜率榜|综合评分|最优比例)/u;

function treeHasLitNode(blocks, kind, id) {
  return (blocks ?? []).some((block) => (block[3] ?? []).some((cell) => cell[2] === kind && cell[3] === id && cell[4] === 1));
}

function formationUnitIds(route) {
  return [...route.units.core, ...(route.units.choices ?? []).flat()];
}

/** Lightweight cross-file checks for formation routes and their shared playbook references. */
export function formationSkeletonProblems({ formations, civs, units, buildings, techs, trees, playbooks = null, armyResearch = null }) {
  const problems = [];
  const add = (code, message, path = '') => problems.push(problem(FORMATIONS_FILE, 'formation', `${code}: ${message}`, path));
  const addPlaybook = (code, message, path = '') => problems.push(problem(FORMATION_PLAYBOOKS_FILE, 'formation', `${code}: ${message}`, path));
  const expected = new Set(civs.map((civ) => civ.en));
  const actual = formations.map((entry) => entry.civ);
  if (actual.length !== expected.size || new Set(actual).size !== expected.size || actual.some((civ) => !expected.has(civ)))
    add('civ-set', '阵容文明集合必须与 data/game/civs.json 精确一致');
  const unitsById = new Map(units.map((unit) => [unit.id, unit]));
  const buildingsById = new Map(buildings.map((building) => [building.id, building]));
  const techsById = new Map(techs.map((tech) => [tech.id, tech]));
  const playbookById = new Map();
  for (const [playbookIndex, playbook] of (playbooks ?? []).entries()) {
    const basePath = `/playbooks/${playbook.id}`;
    if (playbookById.has(playbook.id)) addPlaybook('duplicate-playbook', `打法模板 id 重复：${playbook.id}`, basePath);
    playbookById.set(playbook.id, playbook);
    if (armyResearch)
      for (const tid of playbook.priorTechs ?? [])
        if (!armyResearch.nodes?.[tid]) addPlaybook('unknown-prior-tech', `打法模板转兵抵扣引用未知研究 ${tid}：${playbook.id}`, basePath);
  }
  for (const entry of formations) {
    const routeIds = new Set();
    const ageGuidance = [];
    for (const [tier, gap] of Object.entries(entry.goldTierGaps ?? {})) {
      const covered = entry.routes.some(
        (route) => route.age === 4 && route.candidate !== true && (route.goldTier === tier || (route.choiceGoldTiers ?? []).includes(tier)),
      );
      if (covered) add('gold-tier-gap-conflict', `黄金档位缺口 ${tier} 与已标定路线冲突：${gap.kind}`, `/${entry.civ}/goldTierGaps/${tier}`);
    }
    for (const route of entry.routes) {
      const basePath = `/${entry.civ}/routes/${route.id}`;
      if (routeIds.has(route.id)) add('duplicate-route', `同文明路线 id 重复：${route.id}`, basePath);
      routeIds.add(route.id);
      if (route.units.core.length + (route.units.choices?.length ?? 0) < 1) add('empty-units', `路线没有主力单位：${route.id}`, basePath);
      for (const uid of formationUnitIds(route)) {
        const unit = unitsById.get(uid);
        if (uid === 1260) add('forbidden-unit', `禁用单位 1260：${route.id}`, basePath);
        if (!unit) add('unknown-unit', `未知单位 ${uid}：${route.id}`, basePath);
        else if (!unit.civs.includes(entry.civ)) add('wrong-civ-unit', `单位 ${uid} 不属于 ${entry.civ}：${route.id}`, basePath);
        else if (!treeHasLitNode(trees?.t?.[entry.civ], 'u', uid)) add('unlit-unit', `单位 ${uid} 未在 ${entry.civ} 科技树点亮：${route.id}`, basePath);
      }
      for (const bid of route.buildings ?? []) {
        const building = buildingsById.get(bid);
        if (!building) add('unknown-building', `未知建筑 ${bid}：${route.id}`, basePath);
        else if (!building.civs.includes(entry.civ)) add('wrong-civ-building', `建筑 ${bid} 不属于 ${entry.civ}：${route.id}`, basePath);
      }
      for (const tid of route.techs ?? []) {
        const tech = techsById.get(tid);
        if (!tech) add('unknown-tech', `未知科技 ${tid}：${route.id}`, basePath);
        else if (!tech.civs.includes(entry.civ)) add('wrong-civ-tech', `科技 ${tid} 不属于 ${entry.civ}：${route.id}`, basePath);
        else if (!treeHasLitNode(trees?.t?.[entry.civ], 't', tid)) add('unlit-tech', `科技 ${tid} 未在 ${entry.civ} 科技树点亮：${route.id}`, basePath);
      }
      if (armyResearch)
        for (const tid of route.priorTechs ?? []) {
          if (!armyResearch.nodes?.[tid]) add('unknown-prior-tech', `转兵抵扣引用未知研究 ${tid}：${route.id}`, basePath);
        }
      const formalImperial = route.age === 4 && route.candidate !== true;
      if (formalImperial && !route.goldTier) add('missing-gold-tier', `帝王正式路线缺少黄金档位标定：${route.id}`, basePath);
      if (!formalImperial && (route.goldTier !== undefined || route.choiceGoldTiers !== undefined))
        add('forbidden-gold-tier', `非帝王正式路线禁止标注黄金档位：${route.id}`, basePath);
      if (route.choiceGoldTiers !== undefined) {
        const choiceCount = route.units.choices?.length ?? 0;
        if (choiceCount < 2 || route.choiceGoldTiers.length !== choiceCount)
          add('choice-gold-tier-length', `跨档组合标定必须与 choices 等长：${route.id}`, basePath);
        else if (route.goldTier !== undefined && route.choiceGoldTiers[0] !== route.goldTier)
          add('choice-gold-tier-default', `跨档组合首项必须等于路线默认黄金档位：${route.id}`, basePath);
        else if (new Set(route.choiceGoldTiers).size < 2) add('choice-gold-tier-not-cross', `仅真正跨档路线允许填写 choiceGoldTiers：${route.id}`, basePath);
      }
      for (const [uidText, role] of Object.entries(route.batchRoleOverrides ?? {})) {
        const uid = Number(uidText);
        if (!Number.isSafeInteger(uid) || uid <= 0 || !formationUnitIds(route).includes(uid))
          add('unknown-batch-role-override-unit', `配兵职责覆盖引用非路线单位 ${uidText}（${role}）：${route.id}`, basePath);
      }
      const playbook = route.playbook === undefined ? undefined : playbookById.get(route.playbook);
      if (route.playbook !== undefined && playbooks !== null && !playbook) add('unknown-playbook', `未知打法模板 ${route.playbook}：${route.id}`, basePath);
      if (playbook && playbook.age !== route.age)
        add('playbook-age', `打法模板 ${route.playbook} 时代 ${playbook.age} 与路线时代 ${route.age} 不一致：${route.id}`, basePath);
      if (playbooks !== null) {
        const guidance = [route.when ?? playbook?.when, route.keepOrStop ?? playbook?.keepOrStop, route.next ?? playbook?.next];
        if (guidance.some((text) => !text)) add('missing-guidance', `阵容缺少可解析的三段引导：${route.id}`, basePath);
        else {
          const key = guidance.join('\u0001');
          for (const [otherAge, otherKey, otherId] of ageGuidance)
            if (otherAge !== route.age && otherKey === key) add('duplicate-age-guidance', `跨时代阵容引导完全相同：${otherId} / ${route.id}`, basePath);
          ageGuidance.push([route.age, key, route.id]);
        }
      }
    }
  }
  return problems;
}

/** Pure Node 20 cross-file checks for formation counters (no duplicated EARLY_UNIT_AGES; full age legality is checked in Vitest via unitAvailable). */
export function formationCountersProblems({ counters, formations, civs, units, techs, trees, armyResearch = null }) {
  const problems = [];
  const add = (code, message, path = '') => problems.push(problem(FORMATION_COUNTERS_FILE, 'formation-counter', `${code}: ${message}`, path));
  const civSet = new Set(civs.map((civ) => civ.en));
  const unitsById = new Map(units.map((unit) => [unit.id, unit]));
  const techsById = new Map(techs.map((tech) => [tech.id, tech]));
  const routesByCiv = new Map((formations ?? []).map((entry) => [entry.civ, new Map(entry.routes.map((route) => [route.id, route]))]));
  const checkUnitForCiv = (civ, uid, path) => {
    if (uid === 1260) {
      add('forbidden-unit', `禁用单位 1260`, path);
      return;
    }
    const unit = unitsById.get(uid);
    if (!unit) add('unknown-unit', `未知单位 ${uid}`, path);
    else if (civ) {
      if (!unit.civs.includes(civ)) add('wrong-civ-unit', `单位 ${uid} 不属于 ${civ}`, path);
      else if (!treeHasLitNode(trees?.t?.[civ], 'u', uid)) add('unlit-unit', `单位 ${uid} 未在 ${civ} 科技树点亮`, path);
    }
  };
  const checkTechForCiv = (civ, tid, path) => {
    const tech = techsById.get(tid);
    if (!tech) add('unknown-tech', `未知科技 ${tid}`, path);
    else if (civ) {
      if (!tech.civs.includes(civ)) add('wrong-civ-tech', `科技 ${tid} 不属于 ${civ}`, path);
      else if (!treeHasLitNode(trees?.t?.[civ], 't', tid)) add('unlit-tech', `科技 ${tid} 未在 ${civ} 科技树点亮`, path);
    }
  };
  const checkText = (text, path) => {
    if (typeof text === 'string' && FORBIDDEN_COUNTER_TEXT_RE.test(text)) add('forbidden-term', `包含禁用词：${text}`, path);
  };

  for (const [kind, tpl] of Object.entries(counters.threatTemplates ?? {})) {
    checkText(tpl.label, `/threatTemplates/${kind}/label`);
    checkText(tpl.actionGuide, `/threatTemplates/${kind}/actionGuide`);
    checkText(tpl.pivotWhen, `/threatTemplates/${kind}/pivotWhen`);
    for (const [ageKey, ex] of Object.entries(tpl.examples ?? {})) {
      const p = `/threatTemplates/${kind}/examples/${ageKey}`;
      if (!civSet.has(ex.civ)) add('unknown-civ', `未知示例文明 ${ex.civ}`, p);
      else checkUnitForCiv(ex.civ, ex.unitId, p);
    }
  }

  for (const [idx, tag] of (counters.specialUnitTags ?? []).entries()) {
    const p = `/specialUnitTags/${idx}`;
    checkText(tag.explain, `${p}/explain`);
    for (const uid of tag.unitIds) checkUnitForCiv(null, uid, p);
  }

  const ruleIds = new Set();
  for (const rule of counters.specificMatchups ?? []) {
    const p = `/specificMatchups/${rule.id}`;
    if (ruleIds.has(rule.id)) add('duplicate-rule', `规则 id 重复：${rule.id}`, p);
    ruleIds.add(rule.id);
    if (!civSet.has(rule.ourCiv)) add('unknown-civ', `未知我方文明 ${rule.ourCiv}`, p);
    const civRoutes = routesByCiv.get(rule.ourCiv);
    for (const routeId of rule.ourRouteIds ?? []) {
      const r = civRoutes?.get(routeId);
      if (!r) add('unknown-route', `未知路线 ${routeId}`, p);
      else if (r.age !== rule.ourAge) add('route-age-mismatch', `路线 ${routeId} 时代 ${r.age} 与规则时代 ${rule.ourAge} 不一致`, p);
    }
    for (const uid of rule.ourMustInclude ?? []) checkUnitForCiv(rule.ourCiv, uid, p);
    for (const ec of rule.enemyMatch?.civs ?? []) if (!civSet.has(ec)) add('unknown-civ', `未知敌方文明 ${ec}`, p);
    const singleEnemyCiv = rule.enemyMatch?.civs?.length === 1 ? rule.enemyMatch.civs[0] : null;
    for (const uid of [...(rule.enemyMatch?.mainUnitIds ?? []), ...(rule.enemyMatch?.partnerUnitIds ?? []), ...(rule.enemyMatch?.excludeEnemyUnitIds ?? [])]) {
      checkUnitForCiv(singleEnemyCiv, uid, p);
    }
    checkText(rule.headline, `${p}/headline`);
    checkText(rule.reason, `${p}/reason`);
    checkText(rule.invalidWhen, `${p}/invalidWhen`);
    checkText(rule.alternative?.condition, `${p}/alternative/condition`);
    checkText(rule.alternative?.advice, `${p}/alternative/advice`);
    checkText(rule.evidenceNote, `${p}/evidenceNote`);
    if (rule.proposal) {
      for (const uid of [
        ...rule.proposal.proposedUnits,
        ...(rule.proposal.addedIds ?? []),
        ...(rule.proposal.pausedIds ?? []),
        ...(rule.proposal.mapsToChoiceGroup ?? []),
      ]) {
        checkUnitForCiv(rule.ourCiv, uid, `${p}/proposal`);
      }
      if (rule.proposal.optionalFieldDrop) {
        checkUnitForCiv(rule.ourCiv, rule.proposal.optionalFieldDrop.unitId, `${p}/proposal/optionalFieldDrop`);
        checkText(rule.proposal.optionalFieldDrop.note, `${p}/proposal/optionalFieldDrop/note`);
      }
      if (rule.proposal.declaredTechException) {
        checkTechForCiv(rule.ourCiv, rule.proposal.declaredTechException.techId, `${p}/proposal/declaredTechException`);
        checkUnitForCiv(rule.ourCiv, rule.proposal.declaredTechException.requiredUnitId, `${p}/proposal/declaredTechException`);
        checkText(rule.proposal.declaredTechException.scopeNote, `${p}/proposal/declaredTechException/scopeNote`);
      }
      if (armyResearch) {
        for (const tid of rule.proposal.assumedCompletedTechs ?? []) {
          if (!armyResearch.nodes?.[tid]) add('unknown-assumed-tech', `引用未知研究 ${tid}`, `${p}/proposal`);
        }
      }
      checkText(rule.proposal.tightFallback?.headline, `${p}/proposal/tightFallback/headline`);
      checkText(rule.proposal.tightFallback?.reason, `${p}/proposal/tightFallback/reason`);
    }
  }

  for (const [idx, ov] of (counters.singleThreatOverrides ?? []).entries()) {
    const p = `/singleThreatOverrides/${idx}`;
    if (!civSet.has(ov.civ)) add('unknown-civ', `未知文明 ${ov.civ}`, p);
    if (ov.routeId) {
      const r = routesByCiv.get(ov.civ)?.get(ov.routeId);
      if (!r) add('unknown-route', `未知路线 ${ov.routeId}`, p);
      else if (r.age !== ov.age) add('route-age-mismatch', `路线 ${ov.routeId} 时代 ${r.age} 与特例时代 ${ov.age} 不一致`, p);
    }
    for (const uid of [...(ov.ourMustInclude ?? []), ...(ov.pauseUnitIds ?? [])]) checkUnitForCiv(ov.civ, uid, p);
    if (ov.targetUnitId !== undefined) checkUnitForCiv(ov.civ, ov.targetUnitId, p);
    if (ov.replaceUnitId !== undefined) checkUnitForCiv(ov.civ, ov.replaceUnitId, p);
    checkText(ov.note, `${p}/note`);
  }

  return problems;
}

/** The filesystem, rather than the registry, determines what must be validated. */
export function checkDirectory(root = process.cwd()) {
  const files = [],
    problems = [];
  let formationContent;
  let civs;
  let units;
  let buildings;
  let techs;
  let trees;
  let formationPlaybooks;
  let formationCounters;
  let armyResearch;
  const visit = (path, file, symbolicLink = false) => {
    files.push(file);
    if (symbolicLink) {
      problems.push(problem(file, 'file', 'JSON 输入不能使用符号链接'));
      return;
    }
    let data;
    try {
      data = JSON.parse(readFileSync(path, 'utf8'));
    } catch (error) {
      problems.push(problem(file, 'syntax', `JSON 语法无效：${error.message.slice(0, 160)}`));
      return;
    }
    const validation = validateDocument(file, data);
    problems.push(...validation.problems);
    if (!validation.valid) return;
    if (file === FORMATIONS_FILE) formationContent = data;
    if (file === 'data/game/civs.json') civs = data;
    if (file === 'data/game/units.json') units = data;
    if (file === 'data/game/buildings.json') buildings = data;
    if (file === 'data/game/techs.json') techs = data;
    if (file === 'data/game/trees.json') trees = data;
    if (file === FORMATION_PLAYBOOKS_FILE) formationPlaybooks = data;
    if (file === FORMATION_COUNTERS_FILE) formationCounters = data;
    if (file === 'data/game/army_research.json') armyResearch = data;
  };
  const walk = (directory) => {
    if (!existsSync(directory)) return;
    for (const entry of readdirSync(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const file = relative(root, path).split(sep).join('/');
      if (entry.isDirectory()) walk(path);
      else if (file.endsWith('.json')) visit(path, file, entry.isSymbolicLink());
    }
  };
  for (const directory of ['data/content', 'data/game']) walk(join(root, directory));
  if (formationContent && civs && units && buildings && techs && trees) {
    problems.push(
      ...formationSkeletonProblems({ formations: formationContent, civs, units, buildings, techs, trees, playbooks: formationPlaybooks, armyResearch }),
    );
    if (formationCounters)
      problems.push(...formationCountersProblems({ counters: formationCounters, formations: formationContent, civs, units, techs, trees, armyResearch }));
  }
  if (!files.includes(FORMATIONS_FILE)) problems.push(problem(FORMATIONS_FILE, 'coverage', '缺少首批阵容发布文件'));
  if (!files.length) problems.push(problem('data/content + data/game', 'coverage', '未发现任何 JSON 输入'));
  return { files: files.sort(), problems };
}

const entryKey = (entry) => `${entry.file}\n${entry.path}\n${entry.format}\n${entry.valueSha256}`;
const frozenEntries = new Set(LEGACY_SOURCE_BASELINE.map(entryKey));

/** Migration accepts a subset of the frozen debt, never arbitrary exemptions. */
export function ratchetProblems(problems, baseline = LEGACY_SOURCE_BASELINE) {
  const warnings = [],
    errors = [],
    allowed = new Map(),
    seen = new Set();
  for (const entry of baseline) {
    const key = entryKey(entry);
    const keys = Object.keys(entry).sort().join(',');
    if (keys !== 'file,format,path,valueSha256' || entry.format !== 'source-text' || !frozenEntries.has(key) || seen.has(key)) {
      errors.push(problem('scripts/content-baseline.mjs', 'baseline', 'baseline 不得新增路径、修改指纹、使用泛匹配或重复条目'));
      continue;
    }
    seen.add(key);
    allowed.set(`${entry.file}\n${entry.path}`, { entry, matched: false });
  }
  for (const item of problems) {
    const legacy = allowed.get(`${item.file}\n${item.path}`);
    if (
      legacy &&
      item.code === 'schema' &&
      item.keyword === 'format' &&
      item.params?.format === 'source-text' &&
      item.valueSha256 === legacy.entry.valueSha256
    ) {
      legacy.matched = true;
      warnings.push(item);
    } else errors.push(item);
  }
  for (const { entry, matched } of allowed.values())
    if (!matched) errors.push(problem(entry.file, 'baseline-stale', '存量问题已不存在，必须删除对应 baseline 条目', entry.path));
  return { warnings, errors };
}
