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
  maintenanceReference,
  addStrainIncrease,
  enchantmentUsage,
} from "./magic/resources";
export {
  addMagicEffect,
  removeMagicEffect,
  type MagicEffect,
} from "./magic/effects";
export { normalizeMagicEffects } from "./magic/legacy";
export {
  permanentConsecrationCost,
  householdEnchantmentCosts,
  recordEnchantment,
  recordPermanentConsecration,
  dedicatedWeaponBonus,
  weaponAnnualCost,
  weaponDedicationSummary,
} from "./magic/inscription";
