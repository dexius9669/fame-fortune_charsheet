// Compatible public API. Engine modules import their dependencies directly.
export {
  itemDefinition,
  owned,
  activeItems,
  makeItem,
  purchaseKey,
  isCarrierItem,
  ammunitionType,
  containerType,
  containerCapacity,
  containerContents,
  containerCount,
  waterAmount,
  waterskinCapacity,
  waterDailySupplies,
  isAccessible,
  equipmentFamily,
  canEquip,
  compatibleItems,
  inventoryGroups,
  inventoryName,
  isFeedStock,
} from "./equipment/items";
export {
  splitItem,
  mergeItems,
  transferItem,
  equip,
  makePrimary,
  useWeapon,
  removeCarrier,
  clearFeedAssignments,
  mountCarrier,
  carrierHasCargo,
  coinWallets,
  moveCoins,
  transferStock,
  validateInventoryTransition,
  editInventoryItem,
  setItemStatus,
} from "./equipment/inventory";
export {
  buyItem,
  returnPurchase,
  purchaseReturnReason,
  purchasePackReturnReason,
  undoPurchasePack,
  changePurchasePacks,
  sellItem,
  sellCarrier,
} from "./equipment/transactions";
export {
  fillContainer,
  setWater,
  consumeSupply,
  stockAdditionReason,
  recordReceivedStock,
  ammunitionSignature,
  ammunitionVariants,
  spendAmmunition,
  recoverAmmunition,
  assignFeed,
} from "./equipment/supplies";
export {
  inventoryLoad,
  encumbrance,
  movement,
  type SpeedLimit,
} from "./equipment/load";
export {
  type DefenseContext,
  type DefenseAgainstOptions,
  defense,
  defenseAgainst,
  equipmentWarnings,
} from "./equipment/protection";
export {
  lifeSavior,
  addWounds,
  healWounds,
  healthStatus,
  woundsWouldKill,
} from "./health";
export {
  carrierLoads,
  personCarrier,
  logistics,
  logisticsWarnings,
  partyMovement,
  type Recommendation,
  logisticsRecommendations,
} from "./logistics";
export { scores } from "./core";
