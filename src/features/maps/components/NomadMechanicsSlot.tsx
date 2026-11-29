/** Issue 1649 / 1681：游牧专属机制动态分包入口（越南保留原文索引卡，其余五国使用通用机制卡；零 eco.json 依赖）。 */
import { NOMAD_MECHANIC_CARDS, findMapCivMechanicCard } from '../mapCivMechanicCards';
import { nomadReveal } from '../nomadReveal';
import { MapCivMechanicCard } from './MapCivMechanicCard';
import { NomadRevealView } from './NomadReveal';

export default function NomadMechanicsSlot({ civ }: { civ: string }) {
  const reveal = nomadReveal(civ);
  if (reveal) return <NomadRevealView card={reveal} />;
  const card = findMapCivMechanicCard(NOMAD_MECHANIC_CARDS, civ);
  if (!card) return null;
  return <MapCivMechanicCard card={card} />;
}
