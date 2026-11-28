import type { Core } from '../../data';
import { resolveUnitOrForm } from '../../domain/unitForm';

export function resolveUnitForm(core: Core | null, id: number | undefined) {
  const resolved = core ? resolveUnitOrForm(core.units, core.unitById, id) : undefined;
  return {
    owner: resolved?.owner,
    alternate: resolved?.alternate,
    rawTarget: resolved?.unit,
  };
}
