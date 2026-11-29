/** Issue 1649：竞技场专属机制动态分包入口（唯一导入 arenaCastleGold 与 eco.json 的按需边界） */
import { arenaCastleGold } from '../arenaCastleGold';
import { ArenaCastleGoldView } from './ArenaCastleGold';

export default function ArenaMechanicsSlot({ civ }: { civ: string }) {
  const card = arenaCastleGold(civ);
  if (!card) return null;
  return <ArenaCastleGoldView card={card} />;
}
