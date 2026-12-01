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

export function lightningBoltAnimation(tile, spell, geometry, levels) {
  if (isFreeJB2aVideo(tile.getFlag(ID,"jb2aVideo"))) return;
  if (![spell.system?.identifier,spell.name].some(value => /^lightning[\s-]*bolt$/i.test(value?.trim() ?? ""))) return;
  const [shape] = geometry?.shapes ?? [];
  if (shape?.type !== "polygon" || shape.points?.length !== 8 || !shape.points.every(Number.isFinite)) return;
  // Spell lines are stored as near-left, far-left, far-right, near-right.
  const [ax,ay,bx,by,cx,cy,dx,dy] = shape.points;
  const origin = {x:(ax+dx)/2,y:(ay+dy)/2};
  const target = {x:(bx+cx)/2,y:(by+cy)/2};
  const width = Math.hypot(dx-ax,dy-ay);
  if (width < 1 || Math.hypot(target.x-origin.x,target.y-origin.y) < 1) return;
  return {type:"lightningBolt",origin,target,width,levels:geometry.levels ?? levels};
}

export async function playLightningBolt({tileId, origin, target, width, levels}) {
  const scene = canvas.scene;
  const level = canvas.level;
  const tile = scene.tiles.get(tileId);
  if (!tile || (levels.length && !levels.includes(level?.id))) return;
  if (!levels.length && level && (tile.elevation < (level.elevation.bottom ?? -Infinity)
    || tile.elevation >= (level.elevation.top ?? Infinity))) return;

  const length = Math.hypot(target.x-origin.x,target.y-origin.y);
  const grid = canvas.dimensions.size;
  const segments = Math.min(100,Math.max(4,Math.ceil(length / (grid * 0.22))));
  const spread = Math.min(width * 0.22,grid * 0.18);
  const stroke = Math.min(width * 0.15,Math.max(2,grid * 0.045));
  const graphics = new PIXI.Graphics();
  graphics.position.set(origin.x,origin.y);
  graphics.rotation = Math.atan2(target.y-origin.y,target.x-origin.x);
  graphics.eventMode = "none";
  const start = performance.now();
  let paintedFrame = -1;
  try {
    canvas.primary.addChild(graphics);
    while (canvas.ready && canvas.scene === scene && canvas.level === level && !graphics.destroyed) {
      const elapsed = performance.now() - start;
      if (elapsed >= 680) break;
      const frame = Math.floor(elapsed / 38);
      if (frame !== paintedFrame) {
        paintedFrame = frame;
        const extent = length * Math.min(1,Math.max(0.04,elapsed / 160));
        const count = Math.max(2,Math.ceil(segments * extent / length));
        const points = Array.from({length:count+1},(_,i) => ({
          x:extent*i/count, y:i === 0 || i === count ? 0 : (Math.random()*2-1)*spread
        }));
        graphics.clear();
        graphics.alpha = Math.min(1,(680-elapsed)/245);
        for (const [scale,color,alpha] of [[4,0x347aff,0.2],[1.8,0x5ac6ff,0.85],[1,0xeefcff,1]]) {
          graphics.lineStyle(stroke*scale,color,alpha).moveTo(0,0);
          for (const point of points) graphics.lineTo(point.x,point.y);
        }
        graphics.lineStyle(stroke * 0.5,0x79dfff,0.8);
        for (let i=2; i<count-1; i+=3) {
          const point = points[i];
          const side = Math.random() < 0.5 ? -1 : 1;
          graphics.moveTo(point.x,point.y);
          graphics.lineTo(points[i+1].x,side*spread*1.35);
          graphics.lineTo(points[i+2].x,side*spread*1.8);
        }
      }
      await new Promise(resolve => requestAnimationFrame(resolve));
    }
  } finally {
    if (!graphics.destroyed) graphics.destroy();
  }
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
