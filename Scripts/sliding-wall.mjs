const ID = "trap-animator";
const FLAG = "slidingWallTile";
const panels = new Map();
const closing = new Map();

export const SLIDING_WALL = `${ID}.slidingWall`;

function wallsFor(tile) {
  return [...tile.parent.walls].filter(wall => wall.getFlag(ID,FLAG) === tile.id);
}

export function slidingWallIsClosed(tile) {
  return closing.has(tile.uuid) || wallsFor(tile).length > 0;
}

export function parseBarrier(value) {
  const fields = Array.isArray(value) ? value : String(value ?? "").split(",");
  if (fields.length !== 4 || fields.some(field => String(field).trim() === "")) return null;
  const c = fields.map(Number);
  if (!c.every(Number.isFinite) || (c[0] === c[2] && c[1] === c[3])) return null;
  return c;
}

function occupiesBarrier(token, [x0,y0,x1,y1]) {
  const {x,y} = token.getCenterPoint();
  const {width,height} = token.getSize();
  let enter = 0;
  let leave = 1;
  for (const [start,delta,min,max] of [
    [x0,x1-x0,x-width/2,x+width/2], [y0,y1-y0,y-height/2,y+height/2]
  ]) {
    if (delta === 0) {
      if (start <= min || start >= max) return false;
      continue;
    }
    const near = (min-start)/delta;
    const far = (max-start)/delta;
    enter = Math.max(enter,Math.min(near,far));
    leave = Math.min(leave,Math.max(near,far));
  }
  return enter < leave;
}

export async function closeSlidingWall({tile,action}) {
  if (!game.users.activeGM?.isSelf || slidingWallIsClosed(tile)) return "Already closed";
  const c = parseBarrier(action.data.barrier);
  if (!c) return "Blocked: barrier coordinates are invalid";
  const levels = action.data.levels ?? [];
  const scene = tile.parent;
  if ([...scene.tokens].some(token => {
    const level = token.level?.id ?? token.level;
    return (!levels.length || !level || levels.includes(level)) && occupiesBarrier(token,c);
  })) return "Blocked: a token occupies the wall’s path";

  const pending = scene.createEmbeddedDocuments("Wall",[{
    c,levels,move:CONST.WALL_MOVEMENT_TYPES.NORMAL,
    sight:CONST.WALL_SENSE_TYPES.NORMAL,light:CONST.WALL_SENSE_TYPES.NORMAL,sound:CONST.WALL_SENSE_TYPES.NORMAL,
    flags:{[ID]:{[FLAG]:tile.id}}
  }]);
  closing.set(tile.uuid,pending);
  try {
    const [wall] = await pending;
    if (!wall) throw new Error("Foundry could not create the sliding wall.");
    return "Closed";
  } finally { closing.delete(tile.uuid); }
}

export async function openSlidingWall(tile) {
  try { await closing.get(tile.uuid); }
  catch { /* A failed close has no wall to reopen. */ }
  const ids = wallsFor(tile).map(wall => wall.id);
  if (ids.length) await tile.parent.deleteEmbeddedDocuments("Wall",ids);
}

function clearPanel(id) {
  const panel = panels.get(id);
  if (panel && !panel.destroyed) panel.destroy();
  panels.delete(id);
}

function drawPanel(wall, animate = false) {
  if (!wall.getFlag(ID,FLAG) || !canvas.ready || wall.parent !== canvas.scene) return;
  const levels = Array.from(wall.levels ?? []);
  if (levels.length && !levels.includes(canvas.level?.id)) return;
  clearPanel(wall.id);
  const [x,y,endX,endY] = wall.c;
  const length = Math.hypot(endX-x,endY-y);
  if (!length) return;
  const thickness = Math.min(24, Math.max(10,canvas.dimensions.size*0.18));
  const panel = new PIXI.Graphics();
  panel.eventMode = "none";
  panel.position.set(x,y);
  panel.rotation = Math.atan2(endY-y,endX-x);
  panel.lineStyle(2,0x25242a).beginFill(0x747079)
    .drawRect(0,-thickness/2,length,thickness).endFill();
  panel.lineStyle(1,0xc6bcc4).moveTo(1,-thickness/2+2).lineTo(length-1,-thickness/2+2);
  panel.lineStyle(1,0x49464d);
  const blocks = Math.ceil(length / (thickness*2));
  for (let index=1; index<blocks; index++) {
    const seam = index*length/blocks;
    panel.moveTo(seam,-thickness/2+2).lineTo(seam,thickness/2-1);
  }
  panel.scale.x = animate ? 0.001 : 1;
  canvas.primary.addChild(panel);
  panels.set(wall.id,panel);
  if (animate) {
    foundry.canvas.animation.CanvasAnimation.animate([{parent:panel.scale,attribute:"x",to:1}],{duration:650})
      .catch(error => {
        if (!panel.destroyed) panel.scale.x = 1;
        console.error("Trap Animator | Sliding wall animation failed",error);
      });
  }
}

Hooks.on("createWall",wall => drawPanel(wall,true));
Hooks.on("updateWall",wall => {
  if (wall.parent === canvas.scene && wall.getFlag(ID,FLAG)) {
    clearPanel(wall.id);
    drawPanel(wall);
  }
});
Hooks.on("deleteWall",wall => { if (wall.parent === canvas.scene) clearPanel(wall.id); });
Hooks.on("canvasReady",() => { for (const wall of canvas.scene.walls) drawPanel(wall); });
Hooks.on("canvasTearDown",() => { for (const id of panels.keys()) clearPanel(id); });
Hooks.on("deleteTile",tile => {
  if (game.users.activeGM?.isSelf) openSlidingWall(tile).catch(error => {
    console.error("Trap Animator | Sliding wall cleanup failed",error);
  });
});
