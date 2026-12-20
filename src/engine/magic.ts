// Compatible public API. Engine modules import their dependencies directly.
export {
  knownSpells,
  arts,
  syncArts,
  traditionMultiplier,
  personalFormulaCosts,
  type PersonalFormulaMode,
  faeSequence,
  formulaLearningErrors,
  formulaLearningDays,
  formulaPending,
  formulaLearningStatus,
  startFormulaStudy,
  starterFormulas,
} from "./magic/knowledge";
export {
  strainLimit,
  itemPool,
  assistanceAvailable,
  spellSaveModifier,
  maintenanceReference,
  maintenanceCostNote,
  specialMaintenanceCosts,
  addStrainIncrease,
  enchantmentUsage,
} from "./magic/resources";
export {
  addMagicEffect,
  removeMagicEffect,
  type MagicEffect,
} from "./magic/effects";
export {
  normalizeMagicEffects,
  hasLegacyMagicData,
} from "./magic/legacy";
export {
  permanentConsecrationCost,
  householdEnchantmentCosts,
  recordEnchantment,
  setEnchantmentExcluded,
  setEnchantmentActive,
  recordPermanentConsecration,
  dedicatedWeaponBonus,
  weaponAnnualCost,
  weaponDedicationSummary,
} from "./magic/inscription";
