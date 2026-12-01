import { usesJb2a } from "./trap-settings.mjs";

const ID = "trap-animator";
const FREE_MODULE = "JB2A_DnD5e";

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

export async function playFreeJB2a({tileId, file, levels}) {
  if (!canPlayFreeJB2a() || !isFreeJB2aVideo(file)) return;
  const tile = canvas.scene.tiles.get(tileId);
  if (!tile) return;
  const level = canvas.level;
  if (levels.length && !levels.includes(level?.id)) return;
  if (!levels.length && level && (tile.elevation < (level.elevation.bottom ?? -Infinity)
    || tile.elevation >= (level.elevation.top ?? Infinity))) return;

  const {x,y} = tile.shape.center;
  await new globalThis.Sequence().effect().file(file).atLocation({x,y,elevation:tile.elevation})
    .play({local:true});
}
