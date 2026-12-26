/** 零依赖自然食物基础储量常量（与固定 DE 188329 eco.json 对账，切断地图详情对 steadyState/ECO 的依赖，issue 2624）。 */
export const FORAGE_BUSH_FOOD = 125;

export const NATURAL_ANIMAL_FOOD = Object.freeze({
  sheep: 100,
  cow: 150,
  boar: 340,
  deer: 140,
});
