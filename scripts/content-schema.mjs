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
const MAP_STRATEGIES_FILE = 'data/content/map-strategies.json';
const FUN_DEFENSE_BUILDING_IDS = new Set([79, 234, 235, 82, 109, 236, 1665, 1251, 1806]);
const FUN_RELIC_ID = 285;
const FUN_FORTIFIED_CHURCH_ID = 1806;
const FUN_NON_CANONICAL_GARRISON_IDS = new Set([1255]);

const MAP_TOPIC_SLUGS = {
  arena: ['relics', 'castle-drop', 'fast-imperial', 'anti-fast-imperial', 'flank-anti-ram'],
  arabia: ['hill-control', 'feudal-pressure', 'flank-archer', 'pocket-cavalry'],
  'black-forest': ['chokepoint', 'tree-cut'],
  nomad: ['dock-boom', 'close-neighbor'],
};

function collectAuditedEffectIds(relicIncome) {
  const ids = new Set();
  if (!relicIncome) return ids;
  for (const mod of Object.values(relicIncome.modifiers ?? {})) {
    if (typeof mod?.effectId === 'number') ids.add(mod.effectId);
  }
  for (const t of relicIncome.lithuanians?.thresholds ?? []) {
    if (typeof t?.effect?.id === 'number') ids.add(t.effect.id);
  }
  for (const e of relicIncome.armenianChain?.effects ?? []) {
    if (typeof e?.id === 'number') ids.add(e.id);
  }
  for (const row of relicIncome.carryingSpeedEffectAudit ?? []) {
    if (typeof row?.effectId === 'number') ids.add(row.effectId);
  }
  for (const row of relicIncome.audit?.resourceCommands ?? []) {
    if (typeof row?.effectId === 'number') ids.add(row.effectId);
  }
  return ids;
}

/** Cross-file invariants for map strategies content (issue 2644). */
export function mapStrategiesSkeletonProblems({ strategies, mapCatalog, mapModels, civs, units, buildings, techs, trees, effects, relicIncome }) {
  const problems = [];
  const add = (code, message, path = '') => problems.push(problem(MAP_STRATEGIES_FILE, 'strategy', `${code}: ${message}`, path));
  const civSet = new Set(civs.map((c) => c.en));
  const catalogIds = new Set((mapCatalog?.maps ?? []).map((m) => m.id));
  const modelKeySet = new Set((mapModels?.maps ?? []).map((m) => `${m.mapId}:${m.matchSize}`));
  const unitsById = new Map(units.map((u) => [u.id, u]));
  const buildingsById = new Map(buildings.map((b) => [b.id, b]));
  const techsById = new Map(techs.map((t) => [t.id, t]));
  const auditedEffects = collectAuditedEffectIds(relicIncome);
  if (effects?.techs) {
    for (const entry of Object.values(effects.techs)) {
      if (typeof entry?.id === 'number') auditedEffects.add(entry.id);
    }
  }
  const checkText = (path, text) => {
    if (typeof text !== 'string' || !text.trim()) {
      add('blank-text', '说明文本不能为空白', path);
      return;
    }
    const bare = findBareIdToken(text);
    if (bare) add('bare-entity-id', `说明文本禁止包含裸编号「${bare}」`, path);
  };
  const seenMaps = new Set();
  for (const [mi, mapEntry] of (strategies?.maps ?? []).entries()) {
    const mp = `/maps/${mi}`;
    if (seenMaps.has(mapEntry.mapId)) add('duplicate-map', `地图重复登记：${mapEntry.mapId}`, `${mp}/mapId`);
    seenMaps.add(mapEntry.mapId);
    if (!catalogIds.has(mapEntry.mapId)) add('unknown-map', `mapCatalog 中不存在地图：${mapEntry.mapId}`, `${mp}/mapId`);
    if (!modelKeySet.has(`${mapEntry.mapId}:${mapEntry.defaultSize}`)) {
      add('missing-physical-slice', `mapModels 中不存在物理切片：${mapEntry.mapId}:${mapEntry.defaultSize}`, `${mp}/defaultSize`);
    }
    checkText(`${mp}/title`, mapEntry.title);
    checkText(`${mp}/cardSummary`, mapEntry.cardSummary);
    const expectedTopics = MAP_TOPIC_SLUGS[mapEntry.mapId];
    if (!expectedTopics) {
      add('invalid-map-pair', `未登记地图-专题集合表：${mapEntry.mapId}`, `${mp}/mapId`);
    }
    const topicSlugs = (mapEntry.topics ?? []).map((t) => t.slug);
    if (new Set(topicSlugs).size !== topicSlugs.length) add('duplicate-topic', `同地图专题重复：${mapEntry.mapId}`, `${mp}/topics`);
    if (expectedTopics && (topicSlugs.length !== expectedTopics.length || expectedTopics.some((slug) => !topicSlugs.includes(slug)))) {
      add('topic-pair-mismatch', `${mapEntry.mapId} 专题集合须为 ${expectedTopics.join('/')}`, `${mp}/topics`);
    }
    if (!topicSlugs.includes(mapEntry.defaultTopic)) add('default-topic-missing', `defaultTopic 不在 topics 中：${mapEntry.defaultTopic}`, `${mp}/defaultTopic`);

    for (const [ti, topic] of (mapEntry.topics ?? []).entries()) {
      const tp = `${mp}/topics/${ti}`;
      for (const k of ['title', 'shortTitle', 'question', 'searchTitle', 'searchSub']) checkText(`${tp}/${k}`, topic[k]);
      if (!civSet.has(topic.defaultCiv)) add('unknown-civ', `defaultCiv 不存在：${topic.defaultCiv}`, `${tp}/defaultCiv`);
      if (topic.defaultSize !== undefined && !modelKeySet.has(`${mapEntry.mapId}:${topic.defaultSize}`)) {
        add('missing-physical-slice', `mapModels 中不存在专题默认物理切片：${mapEntry.mapId}:${topic.defaultSize}`, `${tp}/defaultSize`);
      }
      if (Object.prototype.hasOwnProperty.call(topic, 'defaultOpp')) {
        add('retired-default-opp', '全站战略均为纯单方，禁止填写已退役的 defaultOpp', `${tp}/defaultOpp`);
      }
      if (Object.prototype.hasOwnProperty.call(topic, 'civMode')) {
        add('retired-civ-mode', '全站战略均为纯单方，禁止填写已退役的 civMode', `${tp}/civMode`);
      }
      if (!topic.supportedAges.includes(topic.defaultAge)) add('default-age-missing', `defaultAge 不在 supportedAges 中：${topic.defaultAge}`, `${tp}/defaultAge`);
      const colKeys = topic.columns.map((c) => c.key);
      if (colKeys.join(',') !== 'A,B,C') add('column-order', `columns 键序必须为 A,B,C，实际 ${colKeys.join(',')}`, `${tp}/columns`);
      const byCol = { A: new Set(), B: new Set(), C: new Set() };
      const seenPair = new Set();
      for (const [hi, h] of topic.highlights.entries()) {
        const hp = `${tp}/highlights/${hi}`;
        if (!civSet.has(h.civ)) add('unknown-civ', `文明不存在：${h.civ}`, `${hp}/civ`);
        const pair = `${h.civ}:${h.column}`;
        if (seenPair.has(pair)) add('duplicate-highlight', `同专题文明栏位重复：${pair}`, hp);
        seenPair.add(pair);
        byCol[h.column]?.add(h.civ);
        checkText(`${hp}/summary`, h.summary);
        checkText(`${hp}/condition`, h.condition);
        checkText(`${hp}/evidenceRef/sourceLabel`, h.evidenceRef.sourceLabel);
        if (h.uncalculatedReason !== undefined) checkText(`${hp}/uncalculatedReason`, h.uncalculatedReason);
        for (const uid of h.evidenceRef.unitIds ?? []) {
          const u = unitsById.get(uid);
          if (!u) add('unknown-unit', `未知单位 ${uid}`, `${hp}/evidenceRef/unitIds`);
          else if (!u.civs.includes(h.civ)) add('wrong-civ-unit', `单位 ${uid} 不属于 ${h.civ}`, `${hp}/evidenceRef/unitIds`);
          else if (!treeHasLitNode(trees?.t?.[h.civ], 'u', uid)) add('unlit-unit', `单位 ${uid} 未在 ${h.civ} 科技树点亮`, `${hp}/evidenceRef/unitIds`);
        }
        for (const bid of h.evidenceRef.buildingIds ?? []) {
          const b = buildingsById.get(bid);
          if (!b) add('unknown-building', `未知建筑 ${bid}`, `${hp}/evidenceRef/buildingIds`);
          else if (!b.civs.includes(h.civ)) add('wrong-civ-building', `建筑 ${bid} 不属于 ${h.civ}`, `${hp}/evidenceRef/buildingIds`);
        }
        for (const tid of h.evidenceRef.techIds ?? []) {
          const t = techsById.get(tid);
          if (!t) add('unknown-tech', `未知科技 ${tid}`, `${hp}/evidenceRef/techIds`);
          else if (!t.civs.includes(h.civ)) add('wrong-civ-tech', `科技 ${tid} 不属于 ${h.civ}`, `${hp}/evidenceRef/techIds`);
          else if (!treeHasLitNode(trees?.t?.[h.civ], 't', tid)) add('unlit-tech', `科技 ${tid} 未在 ${h.civ} 科技树点亮`, `${hp}/evidenceRef/techIds`);
        }
        for (const eid of h.evidenceRef.effectIds ?? []) {
          if (!auditedEffects.has(eid)) add('unknown-effect', `未审计效果 ID ${eid}`, `${hp}/evidenceRef/effectIds`);
        }
      }
      for (const [ci, col] of topic.columns.entries()) {
        const cp = `${tp}/columns/${ci}`;
        checkText(`${cp}/title`, col.title);
        checkText(`${cp}/subtitle`, col.subtitle);
        for (const rep of col.representativeCivs) {
          if (!civSet.has(rep)) add('unknown-rep-civ', `代表文明不存在：${rep}`, `${cp}/representativeCivs`);
          else if (!byCol[col.key]?.has(rep)) add('missing-rep-highlight', `代表文明 ${rep} 缺失 ${col.key} 栏 highlight`, `${cp}/representativeCivs`);
        }
        if (col.exactCivSet) {
          const expectedSet = new Set(col.exactCivSet);
          const actualSet = byCol[col.key] ?? new Set();
          const missing = [...expectedSet].filter((c) => !actualSet.has(c));
          const extra = [...actualSet].filter((c) => !expectedSet.has(c));
          if (missing.length || extra.length) {
            add('exact-civ-set-mismatch', `${col.key} 栏文明集合不匹配（缺：${missing.join(',') || '无'}；多：${extra.join(',') || '无'}）`, `${cp}/exactCivSet`);
          }
        }
      }
      topic.boundaries.forEach((txt, bi) => checkText(`${tp}/boundaries/${bi}`, txt));
      (topic.methodologyNotes ?? []).forEach((txt, ni) => checkText(`${tp}/methodologyNotes/${ni}`, txt));
      topic.toolLinks.forEach((lnk, li) => {
        checkText(`${tp}/toolLinks/${li}/label`, lnk.label);
        if (lnk.note !== undefined) checkText(`${tp}/toolLinks/${li}/note`, lnk.note);
      });
    }
  }
  return problems;
}

function treeHasLitNode(blocks, kind, id) {
  return (blocks ?? []).some((block) => (block[3] ?? []).some((cell) => cell[2] === kind && cell[3] === id && cell[4] === 1));
}

function formationUnitIds(route) {
  return [...route.units.core, ...(route.units.choices ?? []).flat()];
}

const BARE_ID_PATTERN = /(?:先研|研究|需研|科技|单位|ID|id|#)\s*\d{1,5}(?!\s*[食木金石血秒名座格点级%])/u;
const STANDALONE_ID_PATTERN = /(?<![\d.])(\d{3,4})(?![\d.])/gu;

function findBareIdToken(text) {
  const labeled = BARE_ID_PATTERN.exec(text);
  if (labeled) return labeled[0];
  for (const match of text.matchAll(STANDALONE_ID_PATTERN)) {
    const idx = match.index ?? 0;
    const before = text.slice(Math.max(0, idx - 6), idx);
    const after = text.slice(idx + match[0].length, idx + match[0].length + 4);
    if (/^\s*(?:食|木|金|石|血|秒|名|座|格|点|级|%)/u.test(after)) continue;
    if (/(?:研究费|升级费|费用|造价|成本)(?:高达|约|为|共|需|达)?\s*$/u.test(before)) continue;
    if (/(?:高达|总计|合计|约)\s*$/u.test(before)) continue;
    return match[0];
  }
  return null;
}

function checkGuidanceCopy(add, route, basePath, techsById, civ) {
  const choiceCount = route.units.choices?.length ?? 0;
  const checkText = (fieldPath, text) => {
    if (typeof text !== 'string' || !text.trim()) {
      add('blank-guidance-text', `说明文本不能为空白：${route.id}`, fieldPath);
      return;
    }
    const bare = findBareIdToken(text);
    if (bare) add('bare-entity-id', `说明文本禁止包含裸编号「${bare}」：${route.id}`, fieldPath);
  };
  for (const key of ['title', 'weakness', 'when', 'keepOrStop', 'next', 'civNote']) {
    if (route[key] !== undefined) checkText(`${basePath}/${key}`, route[key]);
  }
  if (route.choiceWeaknesses !== undefined) {
    if (choiceCount < 2 || route.choiceWeaknesses.length !== choiceCount)
      add('choice-weakness-length', `choiceWeaknesses 必须与 choices 等长：${route.id}`, `${basePath}/choiceWeaknesses`);
    else if (route.choiceWeaknesses[0] !== route.weakness)
      add('choice-weakness-default', `choiceWeaknesses 首项必须等于路线 weakness：${route.id}`, `${basePath}/choiceWeaknesses/0`);
    route.choiceWeaknesses.forEach((text, i) => checkText(`${basePath}/choiceWeaknesses/${i}`, text));
  }
  if (route.choiceWhens !== undefined) {
    if (choiceCount < 2 || route.choiceWhens.length !== choiceCount)
      add('choice-when-length', `choiceWhens 必须与 choices 等长：${route.id}`, `${basePath}/choiceWhens`);
    else if (route.choiceWhens[0] !== route.when)
      add('choice-when-default', `choiceWhens 首项必须等于路线 when：${route.id}`, `${basePath}/choiceWhens/0`);
    route.choiceWhens.forEach((text, i) => checkText(`${basePath}/choiceWhens/${i}`, text));
  }
  if (route.costTechGuidance !== undefined) {
    const { techId, states } = route.costTechGuidance;
    const tech = techsById.get(techId);
    if (!tech || !tech.civs.includes(civ))
      add('invalid-cost-tech-guidance-tech', `costTechGuidance 引用无效科技 ${techId}：${route.id}`, `${basePath}/costTechGuidance/techId`);
    const expectedStates = Math.max(1, choiceCount);
    if (states.length !== expectedStates)
      add('cost-tech-guidance-length', `costTechGuidance.states 必须等于搭配组数（${expectedStates}）：${route.id}`, `${basePath}/costTechGuidance/states`);
    else if (states[0].weaknessOff !== route.weakness || states[0].whenOff !== route.when)
      add('cost-tech-guidance-default', `costTechGuidance 首组关闭态必须等于路线默认 weakness/when：${route.id}`, `${basePath}/costTechGuidance/states/0`);
    states.forEach((st, i) => {
      for (const k of ['weaknessOff', 'weaknessOn', 'whenOff', 'whenOn']) checkText(`${basePath}/costTechGuidance/states/${i}/${k}`, st[k]);
    });
  }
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
        (route) => route.age === 4 && route.candidate !== true && route.style !== 'fun' && (route.goldTier === tier || (route.choiceGoldTiers ?? []).includes(tier)),
      );
      if (covered) add('gold-tier-gap-conflict', `黄金档位缺口 ${tier} 与已标定路线冲突：${gap.kind}`, `/${entry.civ}/goldTierGaps/${tier}`);
    }
    const routeById = new Map(entry.routes.map((r) => [r.id, r]));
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
      const isFun = route.style === 'fun';
      const formalImperial = route.age === 4 && route.candidate !== true && !isFun;
      if (formalImperial && !route.goldTier) add('missing-gold-tier', `帝王正式路线缺少黄金档位标定：${route.id}`, basePath);
      if (!formalImperial && (route.goldTier !== undefined || route.choiceGoldTiers !== undefined))
        add('forbidden-gold-tier', `非帝王正式路线禁止标注黄金档位：${route.id}`, basePath);
      if (isFun) {
        const coreIds = route.units.core;
        const fieldRows = route.funFieldRows ?? [];
        if (fieldRows.length !== coreIds.length || fieldRows.some((r, i) => r.uid !== coreIds[i]))
          add('fun-field-rows-mismatch', `funFieldRows 必须与 units.core 顺序及集合一致：${route.id}`, `${basePath}/funFieldRows`);
        for (const tid of route.techs ?? []) {
          if (tid === 47) add('fun-forbidden-tech', `趣味路线 techs 禁止写入通用科技 ${tid}：${route.id}`, `${basePath}/techs`);
        }
        let fixedEntities = 0;
        for (const slot of route.duelBuildings ?? []) {
          const bld = buildingsById.get(slot.bid);
          if (!FUN_DEFENSE_BUILDING_IDS.has(slot.bid) || !bld || !bld.civs.includes(entry.civ))
            add('fun-duel-building-invalid', `趣味路线防御建筑 ${slot.bid} 非法或不属于 ${entry.civ}：${route.id}`, `${basePath}/duelBuildings`);
          fixedEntities += 1;
          const seenGar = new Set();
          for (const g of slot.garrison ?? []) {
            if (seenGar.has(g.uid)) add('fun-garrison-invalid', `驻军重复 ${g.uid}：${route.id}`, `${basePath}/duelBuildings`);
            seenGar.add(g.uid);
            if (g.uid === FUN_RELIC_ID) {
              if (slot.bid !== FUN_FORTIFIED_CHURCH_ID || g.entry !== 'deposit')
                add('fun-garrison-invalid', `圣物 ${g.uid} 仅限强化教堂且必须标记 deposit：${route.id}`, `${basePath}/duelBuildings`);
            } else {
              if (g.entry !== undefined)
                add('fun-garrison-invalid', `非圣物驻军 ${g.uid} 禁止填写 entry：${route.id}`, `${basePath}/duelBuildings`);
              if (FUN_NON_CANONICAL_GARRISON_IDS.has(g.uid))
                add('fun-garrison-invalid', `驻军 ${g.uid} 须改用规范主 ID：${route.id}`, `${basePath}/duelBuildings`);
              const gu = unitsById.get(g.uid);
              if (!gu || !gu.civs.includes(entry.civ))
                add('fun-garrison-invalid', `驻军单位 ${g.uid} 不存在或不属于 ${entry.civ}：${route.id}`, `${basePath}/duelBuildings`);
              fixedEntities += g.qty;
            }
          }
        }
        const fieldTotal = fieldRows.reduce((sum, r) => sum + r.qty, 0);
        if (fieldTotal + fixedEntities > 120)
          add('fun-entity-over-120', `推荐编队总实体 ${fieldTotal + fixedEntities} 超过 120：${route.id}`, basePath);
        if (route.sameTopicRouteId !== undefined) {
          const target = routeById.get(route.sameTopicRouteId);
          if (!target || target.style === 'fun')
            add('fun-same-topic-invalid', `sameTopicRouteId 必须指向同文明常规路线：${route.sameTopicRouteId}`, `${basePath}/sameTopicRouteId`);
        }
      }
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
      checkGuidanceCopy(add, route, basePath, techsById, entry.civ);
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
  let armyResearch;
  let mapStrategies;
  let mapCatalog;
  let mapModels;
  let effects;
  let relicIncome;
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
    if (file === MAP_STRATEGIES_FILE) mapStrategies = data;
    if (file === 'data/game/civs.json') civs = data;
    if (file === 'data/game/units.json') units = data;
    if (file === 'data/game/buildings.json') buildings = data;
    if (file === 'data/game/techs.json') techs = data;
    if (file === 'data/game/trees.json') trees = data;
    if (file === FORMATION_PLAYBOOKS_FILE) formationPlaybooks = data;
    if (file === 'data/game/army_research.json') armyResearch = data;
    if (file === 'data/game/mapCatalog.json') mapCatalog = data;
    if (file === 'data/game/mapModels.json') mapModels = data;
    if (file === 'data/game/effects.json') effects = data;
    if (file === 'data/game/relic_income.json') relicIncome = data;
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
  }
  if (mapStrategies && mapCatalog && mapModels && civs && units && buildings && techs && trees && effects && relicIncome) {
    problems.push(
      ...mapStrategiesSkeletonProblems({ strategies: mapStrategies, mapCatalog, mapModels, civs, units, buildings, techs, trees, effects, relicIncome }),
    );
  }
  if (!files.includes(FORMATIONS_FILE)) problems.push(problem(FORMATIONS_FILE, 'coverage', '缺少首批阵容发布文件'));
  if (!files.includes(MAP_STRATEGIES_FILE)) problems.push(problem(MAP_STRATEGIES_FILE, 'coverage', '缺少地图战略发布文件'));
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
