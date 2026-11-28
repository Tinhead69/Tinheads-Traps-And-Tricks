export const SAVE_ABILITIES = Object.freeze({
  str: "Strength", dex: "Dexterity", con: "Constitution",
  int: "Intelligence", wis: "Wisdom", cha: "Charisma"
});
export const ACTIVATION_METHODS = Object.freeze({
  pressurePlate: "Pressure plate",
  motionSensor: "Motion sensor"
});
export const GAS_WALL_RESTRICTION = Object.freeze({enabled:true, type:"move"});

export function requiresGroundContact(type, activationMethod) {
  return (activationMethod ?? (type === "pit" ? "pressurePlate" : "motionSensor")) === "pressurePlate";
}
export function getSaveAbility(value) {
  return Object.hasOwn(SAVE_ABILITIES, value) ? value : "dex";
}
export function creationSettings({requestSave = true, saveAbility = "dex", saveDC = 15} = {}) {
  const dc = !requestSave && (!Number.isSafeInteger(Number(saveDC)) || Number(saveDC) < 1) ? 15 : Number(saveDC);
  if (!Object.hasOwn(SAVE_ABILITIES,saveAbility)) throw new Error("Choose a saving throw ability.");
  if (!Number.isSafeInteger(dc) || dc < 1) throw new Error("Save DC must be a positive whole number.");
  return {requestSave:!!requestSave,saveAbility,saveDC:dc};
}
