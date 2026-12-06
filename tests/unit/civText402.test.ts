import { describe, expect, it } from 'vitest';
import civs from '../../data/game/civs.json';
import pageMetadata from '../../data/game/page-metadata.json';
import searchPy from '../../data/game/search-py.json';
import techs from '../../data/game/techs.json';
import units from '../../data/game/units.json';
import { civByEn, civs as typedCivs } from '../../src/data';
import { allCivBonuses } from '../../src/domain/civBonus';
import { search, withSearchPy } from '../../src/domain/search';

describe('#402 文明介绍的固定版本文字', () => {
  it('所有展示字段没有重复“可可”或残留条目圆点', () => {
    const bad: string[] = [];
    for (const civ of civs)
      for (const [field, value] of Object.entries(civ)) {
        const text = Array.isArray(value) ? value.filter((item) => typeof item === 'string').join('\n') : typeof value === 'string' ? value : '';
        if (/可可|•/.test(text)) bad.push(`${civ.en}.${field}: ${text}`);
      }
    expect(bad).toEqual([]);
  });
  it('马普切突袭使用同版本科技名称和说明，英文对照保留', () => {
    const tech = techs.find((item) => item.id === 1379)!;
    expect(civs.find((civ) => civ.en === 'Mapuche')!.ct).toBe(`${tech.zh} (${tech.desc.replace(/。$/, '')})｜${tech.en}`);
  });
  it('已在固定来源中的蔷琵与王家敕令译名及其数值保留', () => {
    expect(units.find((unit) => unit.id === 2552)!.zh).toBe('蔷琵战士');
    expect(techs.find((tech) => tech.id === 1496)!.zh).toBe('王家敕令骑兵');
    expect(civs.find((civ) => civ.en === 'Franks')!.ct).toBe('王家敕令骑兵 (骑马弩手花费的黄金 -40%)｜Ordonnance Companies');
    expect(civs.find((civ) => civ.en === 'Muisca')!.ct).toContain('蔷琵战士');
    expect(civs.find((civ) => civ.en === 'Tupi')!.ct).toContain('蔷琵战士');
    expect(civs.find((civ) => civ.en === 'Incas')!.it).toContain('蔷琵战士');
  });
});

describe('#1935 撒克逊人 bon[0] 食物 +50 纠偏至 +35 与派生索引', () => {
  const OLD_TEXT = '磨坊、木料和采矿场建成后，提供的食物 +50、石料 +10';
  const NEW_TEXT = '磨坊、木料和采矿场建成后，提供的食物 +35、石料 +10';

  it('civs.json 仅纠偏 Saxons.bon[0]，相邻条目与英文原文保持不变，全文件无 +50 残留', () => {
    const saxons = civs.find((civ) => civ.en === 'Saxons')!;
    expect(saxons.bon[0]).toBe(NEW_TEXT);
    expect(saxons.bon.slice(1)).toEqual([
      '每控制一个城镇中心或城堡，步兵花费 -5% (最多 -20%)',
      '塔和城堡从城堡时代开始，发射的基础箭矢 +100%',
      '维京长船和大型投石战舰的生命值 +20%',
    ]);
    expect(saxons.bonEn).toEqual([
      'Mills, Lumber- and Mining Camps provide +35 food and +10 stone when built',
      'Foot Soldiers cost -5% per Town Center or Castle controlled (maximum -20%)',
      'Towers and Castles fire +100% base arrows starting in Castle Age',
      'Longships and Catapult Galleons +20% HP',
    ]);
    expect(saxons.tb).toBe('修理工的工作速度 +25%');
    expect(saxons.tbEn).toBe('Repairers work +25% faster');
    expect(JSON.stringify(civs)).not.toContain('提供的食物 +50');
  });

  it('search-py.json 与 page-metadata.json 同步替换为 +35 且无 +50 残留', () => {
    const pyMap = searchPy as Record<string, { py: string; pyi: string }>;
    expect(Object.hasOwn(pyMap, OLD_TEXT)).toBe(false);
    expect(Object.keys(pyMap).some((key) => key.includes('提供的食物 +50'))).toBe(false);
    expect(Object.hasOwn(pyMap, NEW_TEXT)).toBe(true);
    expect(pyMap[NEW_TEXT]).toEqual({
      py: 'mofangmuliaohecaikuangchangjianchenghoutigongdeshiwushiliao',
      pyi: 'mfmlhckcjchtgdswsl',
    });

    const meta = pageMetadata as Record<string, { title?: string; description?: string }>;
    expect(meta['/civ/Saxons/bonus/0']?.description).toBe(NEW_TEXT);
    expect(JSON.stringify(pageMetadata)).not.toContain('提供的食物 +50');
  });

  it('全局搜索索引按新文案与拼音命中 /civ/Saxons/bonus/0，且旧文案不再命中该条', () => {
    const bonusItems = allCivBonuses(typedCivs).map((b) =>
      withSearchPy({
        kind: 'bonus',
        id: b.id,
        zh: b.zh,
        en: b.en,
        href: `/civ/${b.civ}/bonus/${b.idx}`,
        sub: `${civByEn(b.civ)!.zh} · ${b.team ? '团队加成' : '文明加成'}`,
        img: `civs/${b.civ.toLowerCase()}.webp`,
        alt: [civByEn(b.civ)!.zh + b.zh],
      }),
    );

    const byNewText = search(bonusItems, '提供的食物 +35');
    expect(byNewText.some((item) => item.href === '/civ/Saxons/bonus/0' && item.zh === NEW_TEXT)).toBe(true);

    const byPinyin = search(bonusItems, 'mofang');
    expect(byPinyin.some((item) => item.href === '/civ/Saxons/bonus/0' && item.zh === NEW_TEXT)).toBe(true);

    const byOldText = search(bonusItems, '提供的食物 +50');
    expect(byOldText.some((item) => item.href === '/civ/Saxons/bonus/0')).toBe(false);
  });
});
