/** Issue 1681：阿拉伯文明专属机制动态分包入口（通用卡数据，零 eco.json 依赖）。 */
import { ARABIA_MECHANIC_CARDS, findMapCivMechanicCard } from '../mapCivMechanicCards';
import { MapCivMechanicCard } from './MapCivMechanicCard';

export default function ArabiaMechanicsSlot({ civ }: { civ: string }) {
  const card = findMapCivMechanicCard(ARABIA_MECHANIC_CARDS, civ);
  if (!card) return null;
  return <MapCivMechanicCard card={card} />;
}
