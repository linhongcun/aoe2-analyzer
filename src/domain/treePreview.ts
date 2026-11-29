/** 文明科技树就地预览的目录取数与文案生成；不计算文明折扣或科技影响后的实付值。 */
import { RES_ZH } from './ratings';
import { treeNodeIdentity } from './treeIdentity';
import type { Building, Cost, Tech, Unit } from './types';

export type TreeEntityKind = 'u' | 't' | 'b';
export type TreePreviewTriggerKind = 'cell' | 'header' | 'offcolumn';
export type TreePreviewEntity = Unit | Tech | Building;

export type TreePreviewTrigger = { trigger: 'cell'; mainAvail: boolean; cmpAvail: boolean | null } | { trigger: 'header' } | { trigger: 'offcolumn' };

export interface TreePreviewCostPart {
  res: 'Food' | 'Wood' | 'Gold' | 'Stone';
  label: string;
  value: number;
}

export interface TreePreviewTime {
  label: '训练时间' | '研究时间' | '建造时间';
  seconds: number;
}

export interface TreePreviewModel {
  kind: TreeEntityKind;
  id: number;
  zh: string;
  en: string;
  pic: number | string;
  typeLabel: string;
  summary: string;
  statusLines: string[];
  costLabel: '训练费' | '研究费' | '造价';
  costParts: TreePreviewCostPart[];
  time: TreePreviewTime | null;
  detailTo: string;
}

const RESOURCE_ORDER = ['Food', 'Wood', 'Gold', 'Stone'] as const;
const BASE_TYPE_LABEL: Record<TreeEntityKind, '单位' | '科技' | '建筑'> = { u: '单位', t: '科技', b: '建筑' };
const COST_LABEL: Record<TreeEntityKind, TreePreviewModel['costLabel']> = { u: '训练费', t: '研究费', b: '造价' };
const DETAIL_ROUTE: Record<TreeEntityKind, string> = { u: 'unit', t: 'tech', b: 'building' };

const META_UPGRADE_RE = /(?:^|\s)升级[:：]/u;
const SENTENCE_RE = /[^。！？]+[。！？]?/gu;
const ABILITY_RE = /(?:^|[^功性])能/u;
const BUILDING_CONTINUATION_RE = /^(?:与|需要|无法|不能|但|且)/u;
const FUNCTION_SIGNALS = [
  '用于',
  '适于',
  '不适于',
  '尤其',
  '特别',
  '反骑兵',
  '反制',
  '反建筑',
  '可',
  '提供',
  '无法',
  '不能',
  '需要',
  '攻击',
  '防御',
  '训练',
  '存放',
  '研究',
  '产生',
  '采集',
  '恢复',
  '治疗',
  '侦察',
  '突袭',
  '抵抗',
  '招降',
  '建造',
  '驻扎',
  '视野',
  '人口',
  '资源',
  '费用',
  '生命',
  '护甲',
  '速度',
  '射程',
  '移动',
  '自动',
  '发射',
  '消耗',
  '减少',
  '增加',
  '替换',
  '转变',
  '造成',
  '升级',
] as const;

function hasFunctionSignal(sentence: string): boolean {
  return ABILITY_RE.test(sentence) || FUNCTION_SIGNALS.some((signal) => sentence.includes(signal));
}

function balancedBrackets(text: string): boolean {
  return text.split('(').length === text.split(')').length && text.split('（').length === text.split('）').length;
}

function reliableSummary(text: string): string {
  if (!text) return '';
  if (!/[。！？]$/u.test(text)) return '';
  if (!balancedBrackets(text)) return '';
  return text;
}

/**
 * 从非结构化目录说明中抽取预览正文。
 * 「升级：…」之后是固定元信息列表；正文里无冒号的「升级 X」（如中型战船）是效果本身，不能截掉。
 * 输出必须仍以中文句末标点收尾且括号配对；语料中残缺、截断的说明返回空串，由组装层降级为「暂无说明」。
 */
export function previewSummary(kind: TreeEntityKind, desc: string): string {
  const metaAt = META_UPGRADE_RE.exec(desc);
  const beforeMeta = metaAt ? desc.slice(0, metaAt.index) : desc;
  const normalized = beforeMeta.replace(/\s+/gu, ' ').trim();
  if (!normalized) return '';
  const sentences = (normalized.match(SENTENCE_RE) ?? []).map((sentence) => sentence.trim()).filter(Boolean);
  if (!sentences.length) return '';
  const firstFunctional = sentences.findIndex(hasFunctionSignal);
  if (firstFunctional < 0) return reliableSummary(sentences[0]!);
  if (kind === 't') return reliableSummary(sentences.slice(firstFunctional).join(''));
  if (kind === 'u') return reliableSummary(sentences.slice(firstFunctional, firstFunctional + 4).join(''));
  let out = sentences[firstFunctional]!;
  const next = sentences[firstFunctional + 1];
  if (next && BUILDING_CONTINUATION_RE.test(next)) out += next;
  return reliableSummary(out);
}

/** 固定 Food/Wood/Gold/Stone 顺序；缺失、非有限值与非正值都不展示。 */
export function previewCostParts(cost: Cost | null | undefined): TreePreviewCostPart[] {
  if (!cost) return [];
  return RESOURCE_ORDER.flatMap((res) => {
    const value: unknown = cost[res];
    return typeof value === 'number' && Number.isFinite(value) && value > 0 ? [{ res, label: RES_ZH[res] ?? res, value }] : [];
  });
}

export function previewCostLabel(kind: TreeEntityKind): TreePreviewModel['costLabel'] {
  return COST_LABEL[kind];
}

/** 三类目录的基础耗时字段分别是 tt/rt/bt；缺失或语义不明时省略，不推断成 0 秒。 */
export function previewTime(kind: TreeEntityKind, entity: TreePreviewEntity): TreePreviewTime | null {
  const seconds = kind === 'u' && 'tt' in entity ? entity.tt : kind === 't' && 'rt' in entity ? entity.rt : kind === 'b' && 'bt' in entity ? entity.bt : NaN;
  if (!Number.isFinite(seconds) || seconds <= 0) return null;
  const label = kind === 'u' ? '训练时间' : kind === 't' ? '研究时间' : '建造时间';
  return { label, seconds };
}

export function previewStatusLines(input: TreePreviewTrigger, mainCivZh: string, cmpCivZh?: string | null): string[] {
  if (input.trigger === 'header') return ['建筑列头'];
  if (input.trigger === 'offcolumn') return [`${mainCivZh} · 列外建筑`];
  const main = `${mainCivZh} · ${input.mainAvail ? '树中可用' : '树中不可用'}`;
  if (!cmpCivZh || input.cmpAvail === null) return [main];
  return [main, `${cmpCivZh} · ${input.cmpAvail ? '树中可用' : '树中不可用'}`];
}

export function buildTreePreviewModel({
  kind,
  id,
  entity,
  trigger,
  mainCiv,
  cmpCiv,
}: {
  kind: TreeEntityKind;
  id: number;
  entity: TreePreviewEntity;
  trigger: TreePreviewTrigger;
  mainCiv: { en: string; zh: string };
  cmpCiv?: { en: string; zh: string } | null;
}): TreePreviewModel {
  const identity = treeNodeIdentity(kind, id, kind === 'b' ? null : entity.type);
  return {
    kind,
    id,
    zh: entity.zh,
    en: entity.en,
    pic: entity.pic,
    typeLabel: identity?.label ?? BASE_TYPE_LABEL[kind],
    summary: previewSummary(kind, entity.desc) || '暂无说明',
    statusLines: previewStatusLines(trigger, mainCiv.zh, cmpCiv?.zh ?? null),
    costLabel: previewCostLabel(kind),
    costParts: previewCostParts(entity.cost),
    time: previewTime(kind, entity),
    detailTo: `/${DETAIL_ROUTE[kind]}/${id}?civ=${mainCiv.en}`,
  };
}
