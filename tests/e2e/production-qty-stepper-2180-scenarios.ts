export type ThemeName = 'light' | 'dark';
export type PageTestId = 'production-page' | 'army-supply-page';
export type TextTriplet = { initial: string[]; decrement: string[]; increment: string[] };

export type EntryDef = {
  key: string;
  inputId: string;
  initial: string;
  min: number;
  max: number;
  inputLabel: string;
  decrementLabel: string;
  incrementLabel: string;
  errorId: string;
  errorText: string;
  totals: { initial: string; decrement: string; increment: string };
  food: TextTriplet;
  population: TextTriplet;
  entities: TextTriplet;
  civBadge: TextTriplet;
};

export type ScenarioDef = { key: string; pageTestId: PageTestId; hash: string; waitForRelicLedger?: boolean; entries: EntryDef[] };

export const emptyTriplet: TextTriplet = { initial: [], decrement: [], increment: [] };
const outcome = (food: TextTriplet, totals: [string, string, string], extra?: Partial<Pick<EntryDef, 'population' | 'entities' | 'civBadge'>>) => ({
  totals: { initial: totals[0], decrement: totals[1], increment: totals[2] },
  food,
  population: extra?.population ?? emptyTriplet,
  entities: extra?.entities ?? emptyTriplet,
  civBadge: extra?.civBadge ?? emptyTriplet,
});

function armyCostQuery(civ: string, age: number, unit: number): string {
  return new URLSearchParams({
    mode: 'army-cost',
    acv: '1',
    acdata: '188329',
    civ,
    age: String(age),
    acunits: JSON.stringify([{ unit, qty: '10' }]),
    acdone: '[]',
    actargets: '[]',
  }).toString();
}

function armySupplyHash(civ: string, age: number, unit: number, building: number, civSpecific: Record<string, string | boolean>): string {
  const asSource = armyCostQuery(civ, age, unit);
  const asPlan = {
    stance: 'current',
    planned: [],
    walk: 3,
    farm: 1,
    rows: [{ building, count: '2', confirmed: true }],
    supply: {
      enabled: true,
      relics: '4',
      atheism: false,
      ships: '8',
      fishSource: 'deep',
      fishWalk: 3,
      fishTechs: [],
      foodTask: 'farm',
      mahayana: false,
      civSpecific,
    },
  };
  return '/production?' + new URLSearchParams({ mode: 'army-supply', asv: '2', asSource, asPlan: JSON.stringify(asPlan) }).toString();
}

function entry(
  base: Omit<EntryDef, 'totals' | 'food' | 'population' | 'entities' | 'civBadge'>,
  outcomes: Pick<EntryDef, 'totals' | 'food' | 'population' | 'entities' | 'civBadge'>,
): EntryDef {
  return { ...base, ...outcomes };
}

export const SCENARIOS: ScenarioDef[] = [
  {
    key: 'production-chinese-count',
    pageTestId: 'production-page',
    hash: '/production?civ=Chinese&age=4&rows=83:109:2',
    entries: [
      entry(
        {
          key: 'count',
          inputId: 'production-count-0',
          initial: '2',
          min: 0,
          max: 100,
          inputLabel: '需求 1 建筑数量',
          decrementLabel: '需求 1 建筑数减 1',
          incrementLabel: '需求 1 建筑数加 1',
          errorId: 'production-count-error-0',
          errorText: '建筑数量须为 0–100 的整数。',
        },
        outcome(
          {
            initial: ['开销 240 / 分钟'],
            decrement: ['开销 120 / 分钟'],
            increment: ['开销 360 / 分钟'],
          },
          ['合计 9 人', '合计 5 人', '合计 13 人'],
        ),
      ),
    ],
  },
  {
    key: 'production-burgundians-relic-ships',
    pageTestId: 'production-page',
    hash: '/production?civ=Burgundians&age=3&walk=3&farm=1&techs=&rows=38:101:2,83:109:1&sup=1&relics=4&ships=8',
    waitForRelicLedger: true,
    entries: [
      entry(
        {
          key: 'relics',
          inputId: 'production-supply-relics',
          initial: '4',
          min: 0,
          max: 20,
          inputLabel: '圣物数量',
          decrementLabel: '圣物数量减 1',
          incrementLabel: '圣物数量加 1',
          errorId: 'production-supply-relics-error',
          errorText: '圣物数量须为 0–20 的整数。',
        },
        outcome(
          {
            initial: ['圣物抵扣（4 件）', '−80 / 分钟', '净缺口 102.12 / 分钟'],
            decrement: ['圣物抵扣（3 件）', '−60 / 分钟', '净缺口 122.12 / 分钟'],
            increment: ['圣物抵扣（5 件）', '−100 / 分钟', '净缺口 82.12 / 分钟'],
          },
          ['合计 15 人', '合计 17 人', '合计 12 人'],
          {
            population: { initial: ['23 人口'], decrement: ['25 人口'], increment: ['20 人口'] },
            entities: {
              initial: ['15 名村民', '8 艘渔船', '4 件圣物'],
              decrement: ['17 名村民', '8 艘渔船', '3 件圣物'],
              increment: ['12 名村民', '8 艘渔船', '5 件圣物'],
            },
          },
        ),
      ),
      entry(
        {
          key: 'ships',
          inputId: 'production-supply-ships',
          initial: '8',
          min: 0,
          max: 100,
          inputLabel: '捕鱼船数量',
          decrementLabel: '捕鱼船数量减 1',
          incrementLabel: '捕鱼船数量加 1',
          errorId: 'production-supply-ships-error',
          errorText: '捕鱼船数量须为 0–100 的整数。',
        },
        outcome(
          {
            initial: ['渔船抵扣（8 艘）', '−177.88 / 分钟', '净缺口 102.12 / 分钟'],
            decrement: ['渔船抵扣（7 艘）', '−155.65 / 分钟', '净缺口 124.35 / 分钟'],
            increment: ['渔船抵扣（9 艘）', '−200.12 / 分钟', '净缺口 79.88 / 分钟'],
          },
          ['合计 15 人', '合计 16 人', '合计 14 人'],
          {
            population: { initial: ['23 人口'], decrement: ['23 人口'], increment: ['23 人口'] },
            entities: {
              initial: ['15 名村民', '8 艘渔船', '4 件圣物'],
              decrement: ['16 名村民', '7 艘渔船', '4 件圣物'],
              increment: ['14 名村民', '9 艘渔船', '4 件圣物'],
            },
          },
        ),
      ),
    ],
  },
  {
    key: 'production-portuguese-feitoria',
    pageTestId: 'production-page',
    hash: '/production?civ=Portuguese&age=4&walk=3&farm=1&rows=83:109:1&sup=1&feit=2',
    entries: [
      entry(
        {
          key: 'feitoria',
          inputId: 'production-supply-feitoria',
          initial: '2',
          min: 0,
          max: 10,
          inputLabel: '大商站座数',
          decrementLabel: '大商站座数减 1',
          incrementLabel: '大商站座数加 1',
          errorId: 'production-supply-feitoria-error',
          errorText: '大商站座数须为 0–10 的整数。',
        },
        outcome(
          {
            initial: ['大商站外供（2 座）', '−192 / 分钟', '稳态盈余 +72 / 分钟'],
            decrement: ['大商站外供（1 座）', '−96 / 分钟', '净缺口 24 / 分钟'],
            increment: ['大商站外供（3 座）', '−288 / 分钟', '稳态盈余 +168 / 分钟'],
          },
          ['合计 0 人', '合计 1 人', '合计 0 人'],
          {
            population: { initial: ['40 人口'], decrement: ['21 人口'], increment: ['60 人口'] },
            entities: { initial: ['0 名村民', '2 座大商站'], decrement: ['1 名村民', '1 座大商站'], increment: ['0 名村民', '3 座大商站'] },
          },
        ),
      ),
    ],
  },
  {
    key: 'production-gurjaras-mill',
    pageTestId: 'production-page',
    hash: '/production?civ=Gurjaras&age=1&walk=3&farm=1&rows=83:109:1&sup=1&msheep=2&mcow=3',
    entries: [
      entry(
        {
          key: 'sheep',
          inputId: 'production-supply-mill-sheep',
          initial: '2',
          min: 0,
          max: 30,
          inputLabel: '绵羊类数量',
          decrementLabel: '绵羊类数量减 1',
          incrementLabel: '绵羊类数量加 1',
          errorId: 'production-supply-mill-sheep-error',
          errorText: '绵羊类数量须为 0–30 的整数。',
        },
        outcome(
          {
            initial: ['磨坊牲畜外供（2 羊 + 3 牛）', '−21.7 / 分钟', '净缺口 98.3 / 分钟'],
            decrement: ['磨坊牲畜外供（1 羊 + 3 牛）', '−19.83 / 分钟', '净缺口 100.17 / 分钟'],
            increment: ['磨坊牲畜外供（3 羊 + 3 牛）', '−23.37 / 分钟', '净缺口 96.63 / 分钟'],
          },
          ['合计 4 人', '合计 4 人', '合计 4 人'],
          {
            entities: { initial: ['5 只驻扎牲畜'], decrement: ['4 只驻扎牲畜'], increment: ['6 只驻扎牲畜'] },
            civBadge: { initial: ['外供 +21.7 食/分'], decrement: ['外供 +19.83 食/分'], increment: ['外供 +23.37 食/分'] },
          },
        ),
      ),
      entry(
        {
          key: 'cows',
          inputId: 'production-supply-mill-cows',
          initial: '3',
          min: 0,
          max: 30,
          inputLabel: '牛类数量',
          decrementLabel: '牛类数量减 1',
          incrementLabel: '牛类数量加 1',
          errorId: 'production-supply-mill-cows-error',
          errorText: '牛类数量须为 0–30 的整数。',
        },
        outcome(
          {
            initial: ['磨坊牲畜外供（2 羊 + 3 牛）', '−21.7 / 分钟', '净缺口 98.3 / 分钟'],
            decrement: ['磨坊牲畜外供（2 羊 + 2 牛）', '−18.79 / 分钟', '净缺口 101.21 / 分钟'],
            increment: ['磨坊牲畜外供（2 羊 + 4 牛）', '−24.14 / 分钟', '净缺口 95.86 / 分钟'],
          },
          ['合计 4 人', '合计 4 人', '合计 4 人'],
          {
            entities: { initial: ['5 只驻扎牲畜'], decrement: ['4 只驻扎牲畜'], increment: ['6 只驻扎牲畜'] },
            civBadge: { initial: ['外供 +21.7 食/分'], decrement: ['外供 +18.79 食/分'], increment: ['外供 +24.14 食/分'] },
          },
        ),
      ),
    ],
  },
  {
    key: 'production-wei-tuntian',
    pageTestId: 'production-page',
    hash: '/production?civ=Wei&age=3&walk=3&farm=1&techs=1061&rows=83:109:1&sup=1&tunt=5',
    entries: [
      entry(
        {
          key: 'tuntian',
          inputId: 'production-supply-tuntian-soldiers',
          initial: '5',
          min: 0,
          max: 200,
          inputLabel: '场上合资格陆军存量',
          decrementLabel: '合资格陆军存量减 1',
          incrementLabel: '合资格陆军存量加 1',
          errorId: 'production-supply-tuntian-soldiers-error',
          errorText: '合资格陆军存量须为 0–200 的整数。',
        },
        outcome(
          {
            initial: ['屯田外供（5 名陆军）', '−9 / 分钟', '净缺口 111 / 分钟'],
            decrement: ['屯田外供（4 名陆军）', '−7.2 / 分钟', '净缺口 112.8 / 分钟'],
            increment: ['屯田外供（6 名陆军）', '−10.8 / 分钟', '净缺口 109.2 / 分钟'],
          },
          ['合计 4 人', '合计 5 人', '合计 4 人'],
          {
            entities: { initial: ['5 名屯田陆军'], decrement: ['4 名屯田陆军'], increment: ['6 名屯田陆军'] },
            civBadge: { initial: ['外供 +9 食/分'], decrement: ['外供 +7.2 食/分'], increment: ['外供 +10.8 食/分'] },
          },
        ),
      ),
    ],
  },
  {
    key: 'army-burgundians-relic-ships',
    pageTestId: 'army-supply-page',
    hash: armySupplyHash('Burgundians', 3, 38, 101, {}),
    waitForRelicLedger: true,
    entries: [
      entry(
        {
          key: 'relics',
          inputId: 'production-supply-relics',
          initial: '4',
          min: 0,
          max: 20,
          inputLabel: '圣物数量',
          decrementLabel: '圣物数量减 1',
          incrementLabel: '圣物数量加 1',
          errorId: 'production-supply-relics-error',
          errorText: '圣物数量须为 0–20 的整数。',
        },
        outcome(
          {
            initial: ['圣物抵扣（4 件）', '−80 / 分钟', '稳态盈余 +17.88 / 分钟'],
            decrement: ['圣物抵扣（3 件）', '−60 / 分钟', '净缺口 2.12 / 分钟'],
            increment: ['圣物抵扣（5 件）', '−100 / 分钟', '稳态盈余 +37.88 / 分钟'],
          },
          ['合计 11 人', '合计 13 人', '合计 9 人'],
          {
            population: { initial: ['19 人口'], decrement: ['21 人口'], increment: ['17 人口'] },
            entities: {
              initial: ['11 名村民', '8 艘渔船', '4 件圣物'],
              decrement: ['13 名村民', '8 艘渔船', '3 件圣物'],
              increment: ['9 名村民', '8 艘渔船', '5 件圣物'],
            },
          },
        ),
      ),
      entry(
        {
          key: 'ships',
          inputId: 'production-supply-ships',
          initial: '8',
          min: 0,
          max: 100,
          inputLabel: '捕鱼船数量',
          decrementLabel: '捕鱼船数量减 1',
          incrementLabel: '捕鱼船数量加 1',
          errorId: 'production-supply-ships-error',
          errorText: '捕鱼船数量须为 0–100 的整数。',
        },
        outcome(
          {
            initial: ['渔船抵扣（8 艘）', '−177.88 / 分钟', '稳态盈余 +17.88 / 分钟'],
            decrement: ['渔船抵扣（7 艘）', '−155.65 / 分钟', '净缺口 4.35 / 分钟'],
            increment: ['渔船抵扣（9 艘）', '−200.12 / 分钟', '稳态盈余 +40.12 / 分钟'],
          },
          ['合计 11 人', '合计 12 人', '合计 11 人'],
          {
            population: { initial: ['19 人口'], decrement: ['19 人口'], increment: ['20 人口'] },
            entities: {
              initial: ['11 名村民', '8 艘渔船', '4 件圣物'],
              decrement: ['12 名村民', '7 艘渔船', '4 件圣物'],
              increment: ['11 名村民', '9 艘渔船', '4 件圣物'],
            },
          },
        ),
      ),
    ],
  },
  {
    key: 'army-portuguese-feitoria',
    pageTestId: 'army-supply-page',
    hash: armySupplyHash('Portuguese', 4, 74, 12, { feitoria: '2' }),
    entries: [
      entry(
        {
          key: 'feitoria',
          inputId: 'production-supply-feitoria',
          initial: '2',
          min: 0,
          max: 10,
          inputLabel: '大商站座数',
          decrementLabel: '大商站座数减 1',
          incrementLabel: '大商站座数加 1',
          errorId: 'production-supply-feitoria-error',
          errorText: '大商站座数须为 0–10 的整数。',
        },
        outcome(
          {
            initial: ['大商站外供（2 座）', '−192 / 分钟', '稳态盈余 +84.17 / 分钟'],
            decrement: ['大商站外供（1 座）', '−96 / 分钟', '净缺口 11.83 / 分钟'],
            increment: ['大商站外供（3 座）', '−288 / 分钟', '稳态盈余 +180.17 / 分钟'],
          },
          ['合计 0 人', '合计 1 人', '合计 0 人'],
          {
            population: { initial: ['48 人口'], decrement: ['29 人口'], increment: ['68 人口'] },
            entities: { initial: ['0 名村民', '2 座大商站'], decrement: ['1 名村民', '1 座大商站'], increment: ['0 名村民', '3 座大商站'] },
          },
        ),
      ),
    ],
  },
  {
    key: 'army-gurjaras-mill',
    pageTestId: 'army-supply-page',
    hash: armySupplyHash('Gurjaras', 2, 74, 12, { millSheep: '2', millCows: '3' }),
    entries: [
      entry(
        {
          key: 'sheep',
          inputId: 'production-supply-mill-sheep',
          initial: '2',
          min: 0,
          max: 30,
          inputLabel: '绵羊类数量',
          decrementLabel: '绵羊类数量减 1',
          incrementLabel: '绵羊类数量加 1',
          errorId: 'production-supply-mill-sheep-error',
          errorText: '绵羊类数量须为 0–30 的整数。',
        },
        outcome(
          {
            initial: ['磨坊牲畜外供（2 羊 + 3 牛）', '−21.7 / 分钟', '净缺口 86.13 / 分钟'],
            decrement: ['磨坊牲畜外供（1 羊 + 3 牛）', '−19.83 / 分钟', '净缺口 88.01 / 分钟'],
            increment: ['磨坊牲畜外供（3 羊 + 3 牛）', '−23.37 / 分钟', '净缺口 84.46 / 分钟'],
          },
          ['合计 4 人', '合计 4 人', '合计 4 人'],
          {
            entities: { initial: ['5 只驻扎牲畜'], decrement: ['4 只驻扎牲畜'], increment: ['6 只驻扎牲畜'] },
            civBadge: { initial: ['外供 +21.7 食/分'], decrement: ['外供 +19.83 食/分'], increment: ['外供 +23.37 食/分'] },
          },
        ),
      ),
      entry(
        {
          key: 'cows',
          inputId: 'production-supply-mill-cows',
          initial: '3',
          min: 0,
          max: 30,
          inputLabel: '牛类数量',
          decrementLabel: '牛类数量减 1',
          incrementLabel: '牛类数量加 1',
          errorId: 'production-supply-mill-cows-error',
          errorText: '牛类数量须为 0–30 的整数。',
        },
        outcome(
          {
            initial: ['磨坊牲畜外供（2 羊 + 3 牛）', '−21.7 / 分钟', '净缺口 86.13 / 分钟'],
            decrement: ['磨坊牲畜外供（2 羊 + 2 牛）', '−18.79 / 分钟', '净缺口 89.04 / 分钟'],
            increment: ['磨坊牲畜外供（2 羊 + 4 牛）', '−24.14 / 分钟', '净缺口 83.69 / 分钟'],
          },
          ['合计 4 人', '合计 4 人', '合计 3 人'],
          {
            entities: { initial: ['5 只驻扎牲畜'], decrement: ['4 只驻扎牲畜'], increment: ['6 只驻扎牲畜'] },
            civBadge: { initial: ['外供 +21.7 食/分'], decrement: ['外供 +18.79 食/分'], increment: ['外供 +24.14 食/分'] },
          },
        ),
      ),
    ],
  },
  {
    key: 'army-wei-tuntian',
    pageTestId: 'army-supply-page',
    hash: armySupplyHash('Wei', 3, 74, 12, { tuntian: true, tuntianSoldiers: '5' }),
    entries: [
      entry(
        {
          key: 'tuntian',
          inputId: 'production-supply-tuntian-soldiers',
          initial: '5',
          min: 0,
          max: 200,
          inputLabel: '场上合资格陆军存量',
          decrementLabel: '合资格陆军存量减 1',
          incrementLabel: '合资格陆军存量加 1',
          errorId: 'production-supply-tuntian-soldiers-error',
          errorText: '合资格陆军存量须为 0–200 的整数。',
        },
        outcome(
          {
            initial: ['屯田外供（5 名陆军）', '−9 / 分钟', '净缺口 98.83 / 分钟'],
            decrement: ['屯田外供（4 名陆军）', '−7.2 / 分钟', '净缺口 100.63 / 分钟'],
            increment: ['屯田外供（6 名陆军）', '−10.8 / 分钟', '净缺口 97.03 / 分钟'],
          },
          ['合计 4 人', '合计 4 人', '合计 4 人'],
          {
            entities: { initial: ['5 名屯田陆军'], decrement: ['4 名屯田陆军'], increment: ['6 名屯田陆军'] },
            civBadge: { initial: ['外供 +9 食/分'], decrement: ['外供 +7.2 食/分'], increment: ['外供 +10.8 食/分'] },
          },
        ),
      ),
    ],
  },
];

export const GEOMETRY_WIDTHS = [390, 899, 900, 901, 902, 1280] as const;
export const THEMES = ['light', 'dark'] as const;
export const viewportFor = (width: number) => ({ width, height: width === 390 ? 844 : 900 });
