import { describe, expect, it } from 'vitest';
import { prereqChain, toggleTech } from '../../src/domain/prereq';
import { tech, techById } from './helpers';

describe('prerequisite resolver', () => {
  const F = tech('Fletching'),
    B = tech('Bodkin Arrow'),
    R = tech('Bracer');
  const avail = [F, B, R];
  it('Bracer chain = Bodkin, Fletching', () => {
    expect(prereqChain(R, techById).map((t) => t.en)).toEqual(['Bodkin Arrow', 'Fletching']);
  });
  it('selecting Bracer auto-selects Fletching and Bodkin', () => {
    expect([...toggleTech(R.id, new Set(), avail, techById)].sort()).toEqual([F.id, B.id, R.id].sort());
  });
  it('deselecting Fletching cascades', () => {
    expect(toggleTech(F.id, new Set([F.id, B.id, R.id]), avail, techById).size).toBe(0);
  });
  it('deselecting Bracer keeps earlier ones', () => {
    expect([...toggleTech(R.id, new Set([F.id, B.id, R.id]), avail, techById)].sort()).toEqual([F.id, B.id].sort());
  });
  it('Fishing Lines (906) and Gillnets (65) do not chain through Fletching (199)', () => {
    const FL = techById[906]!,
      GN = techById[65]!;
    const mix = [F, B, FL, GN];
    expect([prereqChain(FL, techById), prereqChain(GN, techById).map((t) => t.id), prereqChain(F, techById), prereqChain(B, techById).map((t) => t.id)]).toEqual([
      [], [906], [], [199],
    ]);
    expect([...toggleTech(906, new Set(), mix, techById)].sort((a, b) => a - b)).toEqual([906]);
    expect([...toggleTech(199, new Set([199, 200, 65, 906]), mix, techById)].sort((a, b) => a - b)).toEqual([65, 906]);
  });
});
