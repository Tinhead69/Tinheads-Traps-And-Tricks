const ID = "trap-animator";
const MIDI_SETTING = "useMidiQol";
const JB2A_SETTING = "useJb2a";

export function registerTrapSettings() {
  game.settings.register(ID, "snapTrapAreas", {
    name:"Snap trap areas to grid", scope:"client", config:false, type:Boolean, default:false
  });
  game.settings.register(ID, MIDI_SETTING, {
    name:"Use Midi-QOL for traps",
    hint:"When Midi-QOL is active, use it for trap saves and supported spell automation. Turn this off to use Trap Animator’s save cards and GM spell resolution.",
    scope:"world",
    config:true,
    type:Boolean,
    default:true
  });
  game.settings.register(ID, JB2A_SETTING, {
    name:"Use JB2A animations for traps",
    hint:"Play trap visuals, including Spell Glyph matches from Automated Animations when available. Turning this off keeps your clip selections for later.",
    scope:"world",
    config:true,
    type:Boolean,
    default:true
  });
}

export function usesJb2a() {
  return game.settings.get(ID, JB2A_SETTING) === true;
}

export function usesMidiQol() {
  return game.system.id === "dnd5e" && !!game.modules.get("midi-qol")?.active
    && game.settings.get(ID, MIDI_SETTING) === true;
}

export const SAVE_ABILITIES = Object.freeze({
  str: "Strength", dex: "Dexterity", con: "Constitution",
  int: "Intelligence", wis: "Wisdom", cha: "Charisma"
});
export const ACTIVATION_METHODS = Object.freeze({
  pressurePlate: "Pressure plate",
  motionSensor: "Motion sensor"
});
export const MOVEMENT_WALL_RESTRICTION = Object.freeze({enabled:true, type:"move"});

export function requiresGroundContact(type, activationMethod) {
  return (activationMethod ?? (["pit","slidingWall","swingingBlade","wallPress","fallingCeiling"].includes(type) ? "pressurePlate" : "motionSensor")) === "pressurePlate";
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
