import { usesJb2a } from "./trap-settings.mjs";

const ID = "trap-animator";
const FREE_MODULE = "JB2A_DnD5e";
const DEFAULT_JB2A_CLIPS = Object.freeze({
  pit:"Impact/GroundCrackImpact_01_Regular_Orange_600x600.webm",
  dart:"Impact/Impact_06_Regular_Yellow_400x400.webm",
  poisonGas:"Template/Circle/Smoke/Smoke001/001/SmokeCircleComplete001_001_GreenPurple_05ft_400x400.webm",
  spell:"Magic_Signs/Runes/AbjurationRuneComplete_01_Regular_Blue_400x400.webm",
  slidingWall:"Smoke/SmokePuff01_01_Regular_Grey_400x400.webm",
  swingingBlade:"Weapon_Attacks/Melee/Sword01_01_Regular_White_800x600.webm",
  summoningTrap:"Magic_Signs/Runes/ConjurationRuneComplete_01_Regular_Yellow_400x400.webm"
});

export function trapJB2aVideo(tile, type) {
  const override = tile.getFlag(ID,"jb2aVideo");
  if (isFreeJB2aVideo(override)) return override;
  if (Object.hasOwn(DEFAULT_JB2A_CLIPS,type)) {
    return `modules/${FREE_MODULE}/Library/Generic/${DEFAULT_JB2A_CLIPS[type]}`;
  }
}

export function spellTrapAnimation(tile, spell, geometry, levels) {
  const override = tile.getFlag(ID,"jb2aVideo");
  const circle = geometry?.shapes.find(shape => shape.type === "circle");
  const isFireball = [spell.system?.identifier, spell.name].some(value => value?.trim().toLowerCase() === "fireball");
  if (!isFreeJB2aVideo(override) && isFireball && Number.isFinite(circle?.x) && Number.isFinite(circle?.y)) {
    return {
      type:"jb2a",
      file:`modules/${FREE_MODULE}/Library/3rd_Level/Fireball/FireballExplosion_01_Orange_800x800.webm`,
      levels:geometry.levels ?? levels,
      location:{x:circle.x,y:circle.y},
      size:!circle.gridBased && circle.radius > 0 ? circle.radius * 2 : undefined
    };
  }
  return {type:"jb2a",file:trapJB2aVideo(tile,"spell"),levels};
}

export async function playGlyphWithAutomatedAnimations({tile, spell, tokens, targets, region}) {
  const api = globalThis.AutomatedAnimations;
  if (!usesJb2a() || !game.modules.get("autoanimations")?.active || typeof api?.playAnimation !== "function"
    || !canvas.ready || canvas.scene !== tile.parent || isFreeJB2aVideo(tile.getFlag(ID,"jb2aVideo"))) return false;

  const source = tokens.find(token => token.parent === tile.parent && token.object)?.object
    ?? targets.find(token => token.object)?.object;
  if (!source) return false;
  try {
    return !!await api.playAnimation(source,spell,{
      targets:targets.map(token => token.object).filter(Boolean),
      ...(region ? {templateData:region} : {})
    });
  } catch (error) {
    console.warn("Trap Animator | Automated Animations could not start the glyph visual",error);
    return false;
  }
}

export function isFreeJB2aVideo(path) {
  return typeof path === "string"
    && /^modules\/JB2A_DnD5e\/(?:[^/\\%?#]+\/)*[^/\\%?#]+\.webm$/i.test(path)
    && !path.split("/").some(part => part === "." || part === "..");
}

export function canPlayFreeJB2a() {
  return usesJb2a() && game.modules.get(FREE_MODULE)?.active && game.modules.get("sequencer")?.active
    && typeof globalThis.Sequence === "function";
}

export async function publishTrapAnimation(tile, effect) {
  try {
    await tile.setFlag(ID,"animation",{...effect,id:foundry.utils.randomID()});
    await tile.unsetFlag(ID,"animation");
  } catch (error) {
    console.error("Trap Animator | Could not publish trap animation", error);
  }
}

export async function playFreeJB2a({tileId, file, levels, location, size}) {
  if (!canPlayFreeJB2a() || !isFreeJB2aVideo(file)) return;
  const tile = canvas.scene.tiles.get(tileId);
  if (!tile) return;
  const level = canvas.level;
  if (levels.length && !levels.includes(level?.id)) return;
  if (!levels.length && level && (tile.elevation < (level.elevation.bottom ?? -Infinity)
    || tile.elevation >= (level.elevation.top ?? Infinity))) return;

  const {x,y} = location ?? tile.shape.center;
  const effect = new globalThis.Sequence().effect().file(file).atLocation({x,y,elevation:tile.elevation});
  if (Number.isFinite(size) && size > 0) effect.size(size);
  await effect.play({local:true});
}
