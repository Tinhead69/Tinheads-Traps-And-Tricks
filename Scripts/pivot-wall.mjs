import { encodeSnapshot } from "./tile-snapshot.mjs";
import { previewCapture } from "./map-capture.mjs";
import {openingCorners,panelDepth} from "./door-retraction.mjs";

const ID="trap-animator";
let busy=false;

export function pivotFrame(c,thickness,elevation) {
  const [x,y,x2,y2]=c;
  const width=Math.hypot(x2-x,y2-y);
  if (![x,y,x2,y2,width,thickness].every(Number.isFinite) || !width || thickness<=0)
    throw new Error("Choose a valid door and positive wall thickness.");
  return {x:(x+x2)/2,y:(y+y2)/2,width,height:thickness,
    rotation:Math.atan2(y2-y,x2-x),elevation,sort:Infinity};
}

export function nearestDoor(doors,point,tolerance) {
  let best;
  for (const wall of doors) {
    const [x,y,x2,y2]=wall.c, dx=x2-x,dy=y2-y;
    if (!dx && !dy) continue;
    const t=Math.max(0,Math.min(1,((point.x-x)*dx+(point.y-y)*dy)/(dx*dx+dy*dy)));
    const distance=Math.hypot(point.x-x-t*dx,point.y-y-t*dy);
    if (distance<=tolerance) { best=wall; tolerance=distance; }
  }
  return best;
}

export function availableDoor(wall,level,mode="pivot") {
  const levels=Array.from(wall.levels ?? []);
  const {SECRET,DOOR}=CONST.WALL_DOOR_TYPES;
  const isDoor=wall.door===SECRET || (["pivot","retract"].includes(mode) && DOOR!==undefined && wall.door===DOOR);
  return isDoor && (!levels.length || levels.includes(level));
}

export function selectDoor(scene,level,title,mode="pivot") {
  const doors=[...scene.walls].filter(w=>availableDoor(w,level,mode));
  const kind=mode==="retract"?"doors":"secret doors";
  if (!doors.length) throw new Error("No "+kind+" on this level. Add one with Foundry's Walls tools first.");
  ui.notifications.info(title+" · Right-drag to pan, scroll to zoom, left-click a highlighted door. Escape cancels.");
  const stage=canvas.stage;
  const view=canvas.app.view;
  const overlay=stage.addChild(new PIXI.Graphics());
  overlay.zIndex=Number.MAX_SAFE_INTEGER;
  // Let Foundry receive native pan and zoom gestures through the highlights.
  overlay.eventMode="none";
  stage.sortChildren();
  return new Promise(resolve=>{
    const listeners=new AbortController();
    const options={capture:true,signal:listeners.signal};
    const finish=wall=>{
      listeners.abort();
      Hooks.off("canvasTearDown",tearDown);
      Hooks.off("canvasPan",pan);
      if (!overlay.destroyed) overlay.destroy();
      resolve(wall);
    };
    const tearDown=Hooks.on("canvasTearDown",()=>finish(null));
    const key=e=>{
      if (e.key==="Escape") { e.preventDefault(); e.stopImmediatePropagation(); finish(null); }
    };
    window.addEventListener("keydown",key,options);
    const draw=hovered=>{
      overlay.clear();
      for (const wall of doors) {
        const [x,y,x2,y2]=wall.c;
        overlay.lineStyle((hovered===wall?8:5)/stage.scale.x,hovered===wall?0xffffff:0xffaf38,0.95)
          .moveTo(x,y).lineTo(x2,y2);
      }
    };
    const hit=e=>nearestDoor(doors,canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY}),12/stage.scale.x);
    const move=e=>draw(hit(e));
    const pan=Hooks.on("canvasPan",()=>draw());
    const suppressMenu=e=>{
      if (e.target!==view) return;
      e.preventDefault();
      e.stopImmediatePropagation();
    };
    const down=e=>{
      if (e.button!==0 || e.pointerType==="touch" && !e.isPrimary) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      const wall=hit(e);
      if (wall) finish(wall);
    };
    view.addEventListener("pointermove",move,options);
    view.addEventListener("pointerdown",down,options);
    window.addEventListener("contextmenu",suppressMenu,options);
    draw();
  });
}

export function pivotUpdate(wall,texture,{direction,duration,thickness,mode="pivot",hinge="center",doubleDoors=false}) {
  if (mode==="retract") hinge="center";
  doubleDoors=mode==="pivot" && Boolean(doubleDoors);
  if (!texture || ![1,-1].includes(direction) || !Number.isInteger(duration) || duration<=0
    || !Number.isFinite(thickness) || thickness<=0 || !["pivot","retract"].includes(mode)) throw new Error("Check the door settings.");
  if (!["center","start","end"].includes(hinge)) throw new Error("Choose the centre or one end of the door as the hinge.");
  const previous=wall.getFlag(ID,"pivotWall");
  const original=previous ? previous.original : wall.toObject().animation ?? null;
  const type=mode==="retract"?"slide":doubleDoors?"swing":hinge==="center"?"swivel":hingeAnimationType(hinge,direction);
  return {animation:{type,strength:1,direction,duration,texture,double:doubleDoors,flip:false},
    ["flags."+ID+".pivotWall"]:{original,thickness,direction,duration,hinge,doubleDoors,...(mode==="retract"?{mode}:{})}};
}

// Foundry's built-in Swivel always uses the door centre. This registered
// animation keeps an endpoint fixed and moves the texture's centre around it.
function hingeAnimationType(hinge,direction) {
  return `trap-animator-hinge-${hinge}-${direction===-1?"ccw":"cw"}`;
}

Hooks.once("init",()=>{
  for (const hinge of ["start","end"]) for (const direction of [1,-1]) {
    const type=hingeAnimationType(hinge,direction), sign=hinge==="start"?-1:1;
    const animate=function(open) {
      const currentRotation=this.rotation;
      const targetRotation=currentRotation+(open?1:-1)*direction*Math.PI/2;
      const offset=sign*this.width/2;
      const pivotX=this.x+offset*Math.cos(currentRotation);
      const pivotY=this.y+offset*Math.sin(currentRotation);
      return [
        {parent:this,attribute:"rotation",to:targetRotation},
        {parent:this,attribute:"x",to:pivotX-offset*Math.cos(targetRotation)},
        {parent:this,attribute:"y",to:pivotY-offset*Math.sin(targetRotation)}
      ];
    };
    CONFIG.Wall.animationTypes[type]={label:"Trap Animator · Edge hinge",duration:3000,animate};
  }
});

export function restorePivot(previous) {
  return {animation:previous.original,["flags."+ID+".-=pivotWall"]:null};
}

// Transform the selected pixels from the editor to the secret door's local
// coordinates. Transparent padding keeps the native pivot at the wall midpoint.
export function pivotLayout(door,{frame,mask,source}) {
  const sx=frame.width/source.width, sy=frame.height/source.height;
  const x=(mask.left-source.width/2)*sx, y=(mask.top-source.height/2)*sy;
  const width=(mask.right-mask.left)*sx, height=(mask.bottom-mask.top)*sy;
  const rotation=frame.rotation-door.rotation;
  const c=Math.cos(rotation), s=Math.sin(rotation);
  const extent=Math.abs(x+width/2)*Math.abs(s)+Math.abs(y+height/2)*Math.abs(c)
    + (width*Math.abs(s)+height*Math.abs(c))/2;
  const pixels=Math.max(1,Math.round(door.width/sx));
  const depth=Math.max(1,Math.ceil(2*extent*pixels/door.width-1e-6));
  const cx=x+width/2,cy=y+height/2;
  return {x,y,width,height,rotation,pixels,depth,
    floor:{x:frame.x+cx*Math.cos(frame.rotation)-cy*Math.sin(frame.rotation),
      y:frame.y+cx*Math.sin(frame.rotation)+cy*Math.cos(frame.rotation),
      width,height,rotation:frame.rotation,elevation:frame.elevation}};
}

function textures(door,choice) {
  const {mask,source,result}=choice;
  const layout=pivotLayout(door,choice);
  const {left,top,right,bottom}=mask;
  const crop=data=>{
    const image=document.createElement("canvas");
    image.width=right-left;
    image.height=bottom-top;
    image.getContext("2d").putImageData(new ImageData(data,source.width,source.height),-left,-top);
    return image;
  };
  const panel=document.createElement("canvas");
  panel.width=layout.pixels;
  panel.height=layout.depth;
  const ctx=panel.getContext("2d");
  ctx.translate(panel.width/2,panel.height/2);
  ctx.scale(panel.width/door.width,panel.width/door.width);
  ctx.rotate(layout.rotation);
  ctx.drawImage(crop(result.wall),layout.x,layout.y,layout.width,layout.height);
  return {panel,floor:crop(result.floor),layout};
}

async function upload(image,name) {
  const file=new File([await encodeSnapshot(image)],name+".png",{type:"image/png"});
  const result=await foundry.applications.apps.FilePicker.implementation.uploadPersistent(ID,"",file,{}, {notify:false});
  if (!result?.path) throw new Error("Foundry could not save the pivot artwork.");
  return result.path;
}

export async function configure(wall,scene,level,mode="pivot") {
  const previous=wall.getFlag(ID,"pivotWall");
  let doorMeshes=[];
  if (mode==="retract" && wall.animation?.texture) {
    if (wall.ds===1) throw new Error("Close the door before capturing its artwork.");
    doorMeshes=[...(wall.object?.doorMeshes??[])].filter(mesh=>!mesh.destroyed && mesh.texture?.valid);
    if (!doorMeshes.length) throw new Error("The door artwork has not loaded. Close the door and try again.");
  }
  const endpoints=Array.from(wall.c);
  const before=JSON.stringify([previous,wall.toObject().animation,wall.door,Array.from(wall.levels??[])]);
  const door=pivotFrame(endpoints,1,canvas.level?.elevation.base??0);
  const assertCurrent=()=>{
    if (!game.user.isGM || !canvas.ready || canvas.scene!==scene || canvas.level?.id!==level
      || scene.walls.get(wall.id)!==wall || !availableDoor(wall,level,mode) || endpoints.some((n,i)=>wall.c[i]!==n)
      || before!==JSON.stringify([wall.getFlag(ID,"pivotWall"),wall.toObject().animation,wall.door,Array.from(wall.levels??[])]))
      throw new Error("The door or viewed level changed. Select the door again.");
  };
  const choice=await previewCapture(door,scene.grid.size,{previous,mode,doorMeshes});
  if (!choice) return;
  assertCurrent();
  if (choice==="remove") {
    await wall.update(restorePivot(previous));
    return ui.notifications.info("Pivot removed and previous door animation restored.");
  }
  const {panel,floor,layout}=textures(door,choice);
  const name="pivot-"+wall.id+"-"+foundry.utils.randomID();
  const [texture,src]=await Promise.all([upload(panel,name+"-panel"),upload(floor,name+"-floor")]);
  assertCurrent();
  const update=pivotUpdate(wall,texture,{...choice,mode,thickness:layout.height});
  Object.assign(update["flags."+ID+".pivotWall"],{
    capture:choice.capture, floor:{...layout.floor,src,level:level??null,endpoints,texture},
    ...(mode==="retract"?{clipDepth:panelDepth(door,choice.frame,choice.mask,choice.source)}:{})
  });
  await wall.update(update);
  ui.notifications.info("Door effect saved. Open and close the door to test it.");
}

// Draw the repair as a non-interactive floor overlay, never a permanent tile.
// It is deliberately outside the artwork captured by the map editor.
const repairs=new Map();
const clips=new Map();
function clearClip(id) {
  const current=clips.get(id);
  clips.delete(id);
  if (!current) return;
  for (const {mesh,clip} of current) {
    if (!mesh.destroyed && mesh.mask===clip) mesh.mask=null;
    if (!clip.destroyed) clip.destroy();
  }
}

// Native Slide translates the texture at full size. A stationary mask at the
// opening crops it as it moves, preserving the artwork's proportions.
export function syncClip(wall) {
  if (wall.parent!==canvas.scene) return;
  const flag=wall.getFlag(ID,"pivotWall"), id=wall.id;
  const valid=flag?.mode==="retract" && flag.floor?.level===(canvas.level?.id??null)
    && wall.animation?.type==="slide" && wall.animation.texture===flag.floor.texture
    && flag.floor.endpoints.every((n,i)=>wall.c[i]===n)
    && availableDoor(wall,canvas.level?.id,"retract") && Number.isFinite(flag.clipDepth) && flag.clipDepth>0;
  const meshes=valid ? [...(wall.object?.doorMeshes??[])].filter(m=>!m.destroyed && m.parent) : [];
  const current=clips.get(id);
  const geometry=valid ? JSON.stringify([wall.c,flag.clipDepth]) : "";
  if (current && current.length===meshes.length && current.every(({mesh,clip,key})=>
    key===geometry && meshes.includes(mesh) && !clip.destroyed && mesh.mask===clip)) return;
  clearClip(id);
  if (!meshes.length) return;
  const points=openingCorners(wall.c,flag.clipDepth);
  const entries=[];
  for (const mesh of meshes) {
    const clip=new PIXI.Graphics();
    clip.eventMode="none";
    clip.beginFill(0xffffff).drawPolygon(points).endFill();
    mesh.parent.addChild(clip);
    mesh.mask=clip;
    entries.push({mesh,clip,key:geometry});
  }
  clips.set(id,entries);
}
function orderFloor(wall,mesh) {
  const layer=foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS.TILES;
  const panel=wall.object?.doorMeshes?.values().next().value;
  // Keep the patch above the map art and under the animated door mesh.
  const beside=panel && panel.elevation===mesh.elevation && panel.sortLayer===layer;
  const sort=beside ? panel.sort : Number.MAX_SAFE_INTEGER;
  const zIndex=beside ? panel.zIndex-1 : 0;
  if (mesh.sortLayer!==layer) mesh.sortLayer=layer;
  if (mesh.sort!==sort) mesh.sort=sort;
  if (mesh.zIndex!==zIndex) mesh.zIndex=zIndex;
}

function clearFloor(id) {
  const current=repairs.get(id);
  repairs.delete(id);
  if (current?.mesh && !current.mesh.destroyed) current.mesh.destroy();
}

export async function syncFloor(wall) {
  if (wall.parent!==canvas.scene) return;
  syncClip(wall);
  const flag=wall.getFlag(ID,"pivotWall");
  const floor=flag?.floor;
  const id=wall.id;
  if (!floor || floor.level!==(canvas.level?.id??null) || !availableDoor(wall,canvas.level?.id,flag.mode)
    || floor.endpoints.some((n,i)=>wall.c[i]!==n)
    || wall.animation?.type!==(flag.mode==="retract"?"slide":flag.doubleDoors?"swing":flag.hinge&&flag.hinge!=="center"?hingeAnimationType(flag.hinge,flag.direction):"swivel") || wall.animation.texture!==floor.texture) {
    clearFloor(id);
    return;
  }
  if (repairs.get(id)?.src===floor.src) return;
  clearFloor(id);
  const pending={src:floor.src};
  repairs.set(id,pending);
  try {
    const texture=await foundry.canvas.loadTexture(floor.src);
    if (repairs.get(id)!==pending) return;
    if (!texture?.valid) throw new Error("Could not load the pivot floor.");
    const mesh=pending.mesh=new foundry.canvas.primary.PrimarySpriteMesh({texture});
    mesh.eventMode="none";
    mesh.anchor.set(0.5);
    mesh.resize(floor.width,floor.height);
    mesh.position.set(floor.x,floor.y);
    mesh.rotation=floor.rotation;
    mesh.elevation=floor.elevation;
    orderFloor(wall,mesh);
    canvas.primary.addChild(mesh);
  } catch(error) {
    if (repairs.get(id)!==pending) return;
    clearFloor(id);
    console.error("Trap Animator | Pivot floor",error);
    if (game.user.isGM) ui.notifications.warn("Door floor could not be displayed. Recapture the door.");
  }
}

Hooks.on("canvasReady",()=>{
  for (const wall of canvas.scene.walls) if (wall.getFlag(ID,"pivotWall")?.floor) void syncFloor(wall);
});
Hooks.on("canvasTearDown",()=>{
  for (const id of repairs.keys()) clearFloor(id);
  for (const id of clips.keys()) clearClip(id);
});
Hooks.on("refreshWall",object=>{
  syncClip(object.document);
  const mesh=repairs.get(object.document.id)?.mesh;
  if (mesh && !mesh.destroyed) orderFloor(object.document,mesh);
});
Hooks.on("updateWall",wall=>{if (canvas.ready) void syncFloor(wall);});
Hooks.on("createWall",wall=>{if (canvas.ready) void syncFloor(wall);});
Hooks.on("deleteWall",wall=>{if (wall.parent===canvas.scene) { clearFloor(wall.id); clearClip(wall.id); }});

Hooks.on("getSceneControlButtons",controls=>{
  if (!controls.tiles) return;
  const tools=controls.tiles.tools;
  function register(name,title,icon,open,mode="pivot") {
  tools[name]={name,title,icon,
    order:Object.keys(tools).length,button:true,visible:game.user.isGM,
    onChange:async()=>{
      if (busy || !game.user.isGM || !canvas.ready) return;
      busy=true;
      try {
        const scene=canvas.scene, level=canvas.level?.id;
        const wall=await selectDoor(scene,level,title,mode);
        if (wall && canvas.scene===scene && canvas.level?.id===level) await open(wall,scene,level);
      } catch(error) {
        console.error("Trap Animator | "+title,error);
        ui.notifications.error(error.message);
      } finally { busy=false; }
    }};
  }
  register("mapCapture","Map Capture · Preview","fa-solid fa-crop-simple",configure);
  register("createTrick","Door Functions","fa-solid fa-door-open",configure);
  register("retractingDoor","Create Trick · Retracting Door","fa-solid fa-arrows-left-right",
    (wall,scene,level)=>configure(wall,scene,level,"retract"),"retract");
});
