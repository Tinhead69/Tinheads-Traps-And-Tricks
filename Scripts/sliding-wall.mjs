import { trapDialog } from "./trap-dialog.mjs";
import { occupiesBarrier } from "./wall-reaction.mjs";
import { SAVE_ABILITIES } from "./trap-settings.mjs";
import { cancelSave, cancelWallSaves, wallSaveState } from "./trap-chat.mjs";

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

// Project the token footprint onto the barrier and its perpendicular.
// Strict overlap excludes tokens beyond the ends or a full square away.
export function wallTargets(scene,c,levels) {
  const [x,y,x1,y1] = c;
  const length = Math.hypot(x1-x,y1-y);
  const u = (x1-x)/length, v = (y1-y)/length;
  const {size:cell,distance=5,units="ft"}=scene.grid;
  const feet=/^(m|metres?|meters?)$/i.test(units.trim()) ? 1.524 : 5;
  const reach=cell*feet/(distance>0 ? distance : 5);
  const result = [];
  for (const token of scene.tokens) {
    const level = token.level?.id ?? token.level ?? token._source?.level;
    if (levels.length && level && !levels.includes(level)) continue;
    if (occupiesBarrier(token,c)) {
      result.push({token,inPath:true});
      continue;
    }
    const p = token.getCenterPoint(), size = token.getSize();
    const along = (p.x-x)*u+(p.y-y)*v;
    const across = Math.abs((p.y-y)*u-(p.x-x)*v);
    const halfLength = (Math.abs(u)*size.width+Math.abs(v)*size.height)/2;
    if (along+halfLength<=0 || along-halfLength>=length) continue;
    // Measure to the nearest occupied cell centre, including large creatures.
    const nx=Math.max(0,size.width-cell)/2, ny=Math.max(0,size.height-cell)/2;
    const depth=Math.abs(v)*nx+Math.abs(u)*ny;
    if (across>depth+reach+1e-6) continue;
    const span=Math.abs(u)*nx+Math.abs(v)*ny;
    if (Math.hypot(Math.max(0,-along-span,along-length-span),Math.max(0,across-depth))>reach+1e-6) continue;
    result.push({token,inPath:false});
  }
  return result;
}

function names(tokens) {
  return tokens.map(t=>String(t.name).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;")).join(", ");
}

function movementDetails(scene,c,levels,targets,requests,settings) {
  const blockers=wallTargets(scene,c,levels).filter(r=>r.inPath).map(r=>r.token);
  const rows=targets.map((token,i)=>{
    const request=requests[i];
    const current=request && game.messages.get(request.id);
    const result=request?.wallToken ? wallSaveState(request) : current?.getFlag(ID,"saveOutcome");
    const status=typeof result==="string" ? result : !request ? "Unavailable" :
      !current ? "Removed" : current.getFlag(ID,"saveToken") ? "Pending" : "Resolved";
    return "<tr><td>"+names([token])+"</td><td><strong>"+names([{name:status}])+"</strong></td></tr>";
  }).join("");
  const ability=SAVE_ABILITIES[settings.saveAbility] ?? "Dexterity";
  const dc=Number(settings.saveDC)>0 ? Number(settings.saveDC) : 15;
  return (rows ? '<div class="ta-save-results"><table><thead><tr><th>Character</th><th>'+ability+" · DC "+dc+"</th></tr></thead><tbody>"+rows+"</tbody></table></div>"+
    "<p>Only successful saves allow a reaction. Use the chat card to pass. The GM resolves any tokens still blocking the wall.</p>" : "")+
    "<p><strong>In the path</strong> · "+(names(blockers)||"Clear")+"</p>";
}

function wallPreview(scene,levels,[x1,y1,x2,y2]) {
  let line;
  function clear() {
    if (line && !line.destroyed) line.destroy();
    line=null;
  }
  function draw() {
    if (!game.users.activeGM?.isSelf || !canvas.ready || canvas.scene!==scene
      || (levels.length && !levels.includes(canvas.level?.id))) return clear();
    if (!line || line.destroyed || line.parent!==canvas.stage) {
      clear();
      line=new PIXI.Graphics();
      line.eventMode="none";
      line.zIndex=Number.MAX_SAFE_INTEGER;
      canvas.stage.addChild(line);
      canvas.stage.sortChildren();
    }
    line.clear().lineStyle(3/(canvas.stage.scale.x || 1),0xffaa33,1).moveTo(x1,y1).lineTo(x2,y2);
  }
  return {draw,clear};
}

async function movementDialog(scene,c,levels,targets,requests,settings) {
  const details=()=>movementDetails(scene,c,levels,targets,requests,settings);
  const listeners=[];
  const preview=wallPreview(scene,levels,c);
  try {
    return await foundry.applications.api.DialogV2.wait({
      ...trapDialog(480),
      window:{title:"Sliding Wall · Resolve movement"},modal:false,rejectClose:false,
      content:'<div data-wall-results>'+details()+'</div>',
      render:(_event,dialog)=>{
        const refresh=()=>{
          const panel=dialog.element?.querySelector("[data-wall-results]");
          if (panel) panel.innerHTML=details();
        };
        if (!listeners.length) {
          const watch=(hook,fn)=>listeners.push([hook,Hooks.on(hook,fn)]);
          watch("canvasPan",preview.draw);
          watch("canvasReady",preview.draw);
          watch("canvasTearDown",preview.clear);
          for (const hook of ["updateChatMessage","deleteChatMessage"]) watch(hook,message=>{
            if (requests.some(r=>r?.id===message.id)) refresh();
          });
          for (const hook of ["updateToken","createToken","deleteToken"]) watch(hook,token=>{
            if (token.parent===scene) refresh();
          });
        }
        preview.draw();
        refresh();
      },
      buttons:[
        {action:"closeWall",label:"Close wall",callback:()=>true},
        {action:"cancel",label:"Keep open",callback:()=>false}
      ]
    });
  } finally {
    preview.clear();
    for (const [hook,id] of listeners) Hooks.off(hook,id);
  }
}

export async function closeSlidingWall({tile,action,noActor},requestSave) {
  if (!game.users.activeGM?.isSelf || slidingWallIsClosed(tile)) return "Already closed";
  const c = parseBarrier(action.data.barrier);
  if (!c) return "Blocked: barrier coordinates are invalid";
  const levels = action.data.levels ?? [];
  const scene = tile.parent;
  const eligible = wallTargets(scene,c,levels);
  const targets = !noActor && action.data.requestSave!==false && game.system.id==="dnd5e"
    ? eligible.filter(r=>r.token.actor).map(r=>r.token) : [];
  const requests = await Promise.all(targets.map(async token=>{
    try { return await requestSave(token,action.data,tile); }
    catch (error) {
      console.error("Trap Animator | Could not request wall save",error);
      ui.notifications.warn("Resolve the save manually for "+token.name);
      return null;
    }
  }));

  // Save requests can be asynchronous chat cards. Keep the map usable while
  // the GM resolves movement, then check live positions before creating a wall.
  while (true) {
    const blockers = wallTargets(scene,c,levels).filter(r=>r.inPath).map(r=>r.token);
    if (!targets.length && !blockers.length) break;
    const proceed = await movementDialog(scene,c,levels,targets,requests,action.data);
    if (!proceed) {
      for (const m of new Set(requests.map(r=>r && game.messages.get(r.id)))) {
        if (m?.getFlag(ID,"wallSaves")) await cancelWallSaves(m);
        else if (m) await cancelSave(m);
      }
      return "Kept open by GM · Reset Trap to rearm";
    }
    if (!game.users.activeGM?.isSelf || scene.tiles.get(tile.id)!==tile || slidingWallIsClosed(tile)) return "Cancelled";
    if (requests.some(m=>m && game.messages.has(m.id) && (m.wallToken ? wallSaveState(m).includes("Pending") : m.getFlag(ID,"saveToken")))) {
      ui.notifications.warn("Resolve the remaining saves and reactions in chat before closing the wall.");
      continue;
    }
    if (!wallTargets(scene,c,levels).some(r=>r.inPath)) break;
    ui.notifications.warn("Move the remaining tokens out of the wall’s path, then try again.");
  }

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
