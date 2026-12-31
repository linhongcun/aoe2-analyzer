/**
 * 竞技场第 5 专题「边路远程输出与前中期防冲车」8 组固定 2D 战例链真源（issue 2725）。
 * 严禁导入 sim2d 执行引擎或 React；全部 15 条混编链经 safeMixHref 零误差校验并 fail-closed。
 * 数值已基于合入主干的校准后多弹丸连射周期引擎（issue 2726）实跑锁定。
 */
import dataSources from '../../data/sources/data_sources.json';
import { MIXED_RULE } from './mixedFight';
import { buildStrategyMixedDuelHref } from './strategyMixLink';

type MixSideInput = Parameters<typeof buildStrategyMixedDuelHref>[0]['a'];

export interface FlankAntiRamCaseHrefSpec {
  readonly key: string;
  readonly groupId: 'R1' | 'R2' | 'R3' | 'R4' | 'R5' | 'R6' | 'R7' | 'R8';
  readonly schemeKey: 'single' | 'primary' | 'alt';
  readonly a: MixSideInput;
  readonly b: MixSideInput;
  readonly href: () => string | null;
}

function safeMixHref(a: MixSideInput, b: MixSideInput): string | null {
  try {
    return buildStrategyMixedDuelHref({ rule: MIXED_RULE, a, b }, dataSources);
  } catch {
    return null;
  }
}

const B_CASTLE_PUSH: MixSideInput = {
  civ: 'Saracens',
  age: '3',
  techs: ['93', '199', '200', '211', '212', '437'],
  rows: [{ uid: '1258', qty: '3' }, { uid: '24', qty: '14' }],
};

const B_GARRISON_RAMS: MixSideInput = {
  civ: 'Saracens',
  age: '3',
  techs: ['67', '68', '74', '76', '215', '602'],
  rows: [{ uid: '1258', qty: '3', garrison: { uid: '358', qty: '4' } }],
};

const B_IMP_SIEGE_ARB: MixSideInput = {
  civ: 'Saracens',
  age: '4',
  techs: ['47', '93', '199', '200', '201', '211', '212', '219', '377', '437'],
  rows: [{ uid: '548', qty: '5' }, { uid: '492', qty: '25' }],
};

const B_IMP_SIEGE_PAL: MixSideInput = {
  civ: 'Huns',
  age: '4',
  techs: ['39', '67', '68', '75', '80', '81', '82', '435'],
  rows: [{ uid: '548', qty: '5' }, { uid: '569', qty: '20' }],
};

const B_IMP_HALB: MixSideInput = {
  civ: 'Chinese',
  age: '4',
  techs: ['67', '68', '74', '75', '76', '77', '215', '602'],
  rows: [{ uid: '359', qty: '40' }],
};

const B_IMP_ARB_34: MixSideInput = {
  civ: 'Saracens',
  age: '4',
  techs: ['47', '93', '199', '200', '201', '211', '212', '219', '437'],
  rows: [{ uid: '492', qty: '34' }],
};

const BENG_CASTLE_MELEE_TECHS = ['39', '67', '68', '199', '200', '211', '212', '435', '833'];
const BENG_IMP_MELEE_TECHS = ['39', '67', '68', '75', '199', '200', '201', '211', '212', '219', '435', '833'];
const BENG_IMP_RANGED_TECHS = ['39', '47', '93', '199', '200', '201', '211', '212', '219', '435', '833'];
const MONG_CASTLE_TECHS = ['39', '93', '199', '200', '211', '212', '435', '437'];
const MONG_IMP_TECHS = ['39', '47', '93', '199', '200', '201', '211', '212', '435', '436', '437'];
const CHIN_CASTLE_TECHS = ['93', '199', '200', '211', '212', '437'];

function makeSpec(
  key: string,
  groupId: FlankAntiRamCaseHrefSpec['groupId'],
  schemeKey: FlankAntiRamCaseHrefSpec['schemeKey'],
  a: MixSideInput,
  b: MixSideInput,
): FlankAntiRamCaseHrefSpec {
  return { key, groupId, schemeKey, a, b, href: () => safeMixHref(a, b) };
}

/** 全 8 组共 15 条 2D 混编复跑链真源（R1 单链 + R2–R8 各双链）。 */
export const FLANK_ANTI_RAM_DUEL_SPECS: readonly FlankAntiRamCaseHrefSpec[] = [
  makeSpec('r1-xbow-baseline', 'R1', 'single',
    { civ: 'Chinese', age: '3', techs: CHIN_CASTLE_TECHS, rows: [{ uid: '24', qty: '24' }] },
    B_CASTLE_PUSH,
  ),
  makeSpec('r2-ratha-melee', 'R2', 'primary',
    { civ: 'Bengalis', age: '3', techs: BENG_CASTLE_MELEE_TECHS, rows: [{ uid: '1738', qty: '14' }] },
    B_CASTLE_PUSH,
  ),
  makeSpec('r2-chukonu', 'R2', 'alt',
    { civ: 'Chinese', age: '3', techs: CHIN_CASTLE_TECHS, rows: [{ uid: '73', qty: '22' }] },
    B_CASTLE_PUSH,
  ),
  makeSpec('r3-mangudai-kite', 'R3', 'primary',
    { civ: 'Mongols', age: '3', techs: MONG_CASTLE_TECHS, rows: [{ uid: '11', qty: '14' }], kite: true },
    B_CASTLE_PUSH,
  ),
  makeSpec('r3-mangudai-stand', 'R3', 'alt',
    { civ: 'Mongols', age: '3', techs: MONG_CASTLE_TECHS, rows: [{ uid: '11', qty: '14' }] },
    B_CASTLE_PUSH,
  ),
  makeSpec('r4-ratha-gar', 'R4', 'primary',
    { civ: 'Bengalis', age: '3', techs: BENG_CASTLE_MELEE_TECHS, rows: [{ uid: '1738', qty: '10' }] },
    B_GARRISON_RAMS,
  ),
  makeSpec('r4-mangudai-gar', 'R4', 'alt',
    { civ: 'Mongols', age: '3', techs: MONG_CASTLE_TECHS, rows: [{ uid: '11', qty: '10' }], kite: true },
    B_GARRISON_RAMS,
  ),
  makeSpec('r5-elite-ratha-arb', 'R5', 'primary',
    { civ: 'Bengalis', age: '4', techs: BENG_IMP_MELEE_TECHS, rows: [{ uid: '1740', qty: '25' }] },
    B_IMP_SIEGE_ARB,
  ),
  makeSpec('r5-elite-mangudai-arb', 'R5', 'alt',
    { civ: 'Mongols', age: '4', techs: MONG_IMP_TECHS, rows: [{ uid: '561', qty: '25' }], kite: true },
    B_IMP_SIEGE_ARB,
  ),
  makeSpec('r6-elite-ratha-pal', 'R6', 'primary',
    { civ: 'Bengalis', age: '4', techs: BENG_IMP_MELEE_TECHS, rows: [{ uid: '1740', qty: '32' }] },
    B_IMP_SIEGE_PAL,
  ),
  makeSpec('r6-elite-mangudai-pal', 'R6', 'alt',
    { civ: 'Mongols', age: '4', techs: MONG_IMP_TECHS, rows: [{ uid: '561', qty: '32' }], kite: true },
    B_IMP_SIEGE_PAL,
  ),
  makeSpec('r7-ratha-ranged-kite', 'R7', 'primary',
    { civ: 'Bengalis', age: '4', techs: BENG_IMP_RANGED_TECHS, rows: [{ uid: '1761', qty: '20' }], kite: true },
    B_IMP_HALB,
  ),
  makeSpec('r7-ratha-melee-halb', 'R7', 'alt',
    { civ: 'Bengalis', age: '4', techs: BENG_IMP_MELEE_TECHS, rows: [{ uid: '1740', qty: '20' }] },
    B_IMP_HALB,
  ),
  makeSpec('r8-mangudai-arb-kite', 'R8', 'primary',
    { civ: 'Mongols', age: '4', techs: MONG_IMP_TECHS, rows: [{ uid: '561', qty: '20' }], kite: true },
    B_IMP_ARB_34,
  ),
  makeSpec('r8-mangudai-arb-stand', 'R8', 'alt',
    { civ: 'Mongols', age: '4', techs: MONG_IMP_TECHS, rows: [{ uid: '561', qty: '20' }] },
    B_IMP_ARB_34,
  ),
];

export function findFlankAntiRamDuelSpec(key: string): FlankAntiRamCaseHrefSpec {
  const hit = FLANK_ANTI_RAM_DUEL_SPECS.find((s) => s.key === key);
  if (!hit) throw new Error(`边路防冲车战例缺失源链接：${key}`);
  return hit;
}
