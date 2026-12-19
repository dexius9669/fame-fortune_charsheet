// Compatible public API. Engine modules import their dependencies directly.
export {
  knownSpells,
  arts,
  syncArts,
  traditionMultiplier,
  faeSequence,
  formulaLearningErrors,
  starterFormulas,
} from "./magic/knowledge";
export {
  strainLimit,
  itemPool,
  assistanceAvailable,
  spellSaveModifier,
  maintenanceCost,
  maintenanceDueCost,
  maintenanceNextCost,
  maintenanceSupport,
  addStrainIncrease,
  enchantmentUsage,
} from "./magic/resources";
export {
  startCast,
  interruptCast,
  reconcilePreparation,
  advancePreparation,
  restoreMindControl,
} from "./magic/preparation";
export {
  pendingMagicEvents,
  type MagicEffect,
  durationFromText,
  makeEffect,
  ensurePreparationEffect,
  resolveMagicEffect,
  endMagicEffect,
  stopItemEffect,
  setUndeadControlCount,
  releaseUndeadTarget,
} from "./magic/effects";
export {
  advanceTime,
  rest,
  exertion,
  planMaintenance,
  declineMaintenance,
  payMaintenance,
  resolveResistance,
  tickMagicRound,
  reconcileMagicItems,
  beginEncounter,
  endEncounter,
} from "./magic/time";
export {
  useScroll,
  activateTalisman,
  activateRenewable,
  triggerWard,
  rechargeWard,
  applyAmuletProperty,
  recordEmeraldProfit,
} from "./magic/item-use";
export {
  normalizeMagicEffects,
  reviewLegacyPreparation,
  reviewLegacyEffect,
} from "./magic/legacy";
export {
  permanentConsecrationCost,
  householdEnchantmentCosts,
  recordEnchantment,
  recordPermanentConsecration,
  dedicatedWeaponBonus,
  weaponAnnualCost,
  weaponDedicationSummary,
} from "./magic/inscription";
