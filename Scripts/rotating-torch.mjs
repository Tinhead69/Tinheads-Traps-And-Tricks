import { captureArtwork, encodeSnapshot } from "./tile-snapshot.mjs";
import { reconstruct } from "./floor-reconstruction.mjs";
import { trapDialog } from "./trap-dialog.mjs";
import { drawTrapArea } from "./trap-creation.mjs";
import { viewport } from "./map-capture.mjs";
import {wallBasis,shadeTorch,drawWallTorch,makeWallAtlas,wallDisplayFrame,wallHitPoint} from "./torch-wall-plane.mjs";

const ID="trap-animator", meshes=new Map(), requests=new Set(), turning=new Set();
let creating=false;
const radians=Math.PI/180;

export function insidePolygon(x,y,points) {
  let inside=false;
  for (let i=0,j=points.length-1;i<points.length;j=i++) {
    const a=points[i],b=points[j];
    if ((a.y>y)!==(b.y>y) && x<(b.x-a.x)*(y-a.y)/(b.y-a.y)+a.x) inside=!inside;
  }
  return inside;
}

export function torchLayers(source,points) {
  const {width,height,data}=source;
  if (points.length<3 || points.some(p=>!Number.isFinite(p.x) || !Number.isFinite(p.y)
    || p.x<0 || p.y<1 || p.x>width || p.y>height-1))
    throw new Error("Draw a torch outline with room above and below for the floor sample.");
  const left=Math.floor(Math.min(...points.map(p=>p.x))),right=Math.ceil(Math.max(...points.map(p=>p.x)));
  const top=Math.floor(Math.min(...points.map(p=>p.y))),bottom=Math.ceil(Math.max(...points.map(p=>p.y)));
  if (right<=left || bottom<=top) throw new Error("Draw a larger torch outline.");
  const rebuilt=reconstruct(source,{left,right,top,bottom});
  if (rebuilt.missing) throw new Error("The surrounding floor could not be reconstructed.");
  const sprite=new Uint8ClampedArray(data.length),repair=new Uint8ClampedArray(data.length);
  let count=0;
  for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
    if (!insidePolygon(x+0.5,y+0.5,points)) continue;
    const i=4*(y*width+x);
    if (!rebuilt.floor[i+3]) throw new Error("The floor sample contains transparent pixels.");
    sprite.set(data.subarray(i,i+4),i);
    repair.set(rebuilt.floor.subarray(i,i+4),i);
    count++;
  }
  if (!count) throw new Error("The torch outline is empty.");
  return {sprite,repair};
}

export function torchPose(frame,pivot,angle) {
  const sx=frame.width/frame.imageWidth,sy=frame.height/frame.imageHeight;
  const px=frame.x-frame.width/2+pivot.x*sx,py=frame.y-frame.height/2+pivot.y*sy;
  const dx=frame.x-px,dy=frame.y-py,c=Math.cos(angle*radians),s=Math.sin(angle*radians);
  return {x:px+dx*c-dy*s,y:py+dx*s+dy*c,rotation:angle*radians};
}

function imageCanvas(source,data) {
  const c=document.createElement("canvas");
  c.width=source.width;c.height=source.height;
  c.getContext("2d").putImageData(new ImageData(data,c.width,c.height),0,0);
  return c;
}

async function preview(frame,initial) {
  const image=captureArtwork(frame),ctx=image.getContext("2d");
  const source=ctx.getImageData(0,0,image.width,image.height);
  const sx=image.width/frame.width,sy=image.height/frame.height;
  let points=initial.map(p=>({x:(p.x-frame.x+frame.width/2)*sx,y:(p.y-frame.y+frame.height/2)*sy}));
  let pivot={x:image.width/2,y:image.height/2},mode="view",draft=[],angle=0,layers;
  const wall={...pivot,angle:0,side:1,depth:8,verticalScale:0.65};
  const content=document.createElement("div");
  content.innerHTML=`<p>Outline the torch. Set the wall attachment and align the wall line with the wall. Choose the outward side and adjust the projection to match the map.</p>
    <div style="display:flex;gap:4px;flex-wrap:wrap">
      <button type="button" data-tool="outline">Draw outline</button>
      <button type="button" data-tool="finish">Finish outline</button>
      <button type="button" data-tool="pivot">Set wall attachment</button>
      <button type="button" data-tool="wall">Align wall line</button>
      <button type="button" data-tool="turn">Preview 90° turn</button>
      <button type="button" data-tool="reset">Reset preview</button>
      <button type="button" data-tool="zoom-in">Zoom +</button>
      <button type="button" data-tool="zoom-out">Zoom −</button>
      <button type="button" data-tool="fit">Fit</button>
    </div>
    <div style="display:grid;gap:4px;margin-top:8px">
      <label>Wall angle <input data-wall-angle type="number" min="-180" max="180" value="0" step="1" style="width:5em"> °</label>
      <label>Outward side <select data-side><option value="1">Right of wall direction</option><option value="-1">Left of wall direction</option></select></label>
      <label>Projection depth <input data-depth type="range" min="0" max="24" value="8"> <span data-depth-value>8 px</span></label>
      <label>Vertical projection <input data-scale type="range" min="0.15" max="1" step="0.05" value="0.65"> <span data-scale-value>0.65</span></label>
    </div><p data-status></p><div data-torch-view style="background:#292929"></div>`;
  let view,draw=()=>{},valid=false,repair,sprite,shade;
  let zoom=1,cx=image.width/2,cy=image.height/2,camera;
  const rebuild=()=>{
    try {
      layers=torchLayers(source,points);
      repair=imageCanvas(source,layers.repair);sprite=imageCanvas(source,layers.sprite);shade=shadeTorch(sprite);
      valid=true;
    } catch(error) {valid=false;}
  };
  rebuild();
  const render=(_event,app)=>{
    const root=app.element,host=root.querySelector("[data-torch-view]"),status=root.querySelector("[data-status]");
    view=document.createElement("canvas");view.width=image.width;view.height=image.height;
    view.style.cssText="display:block;width:auto;height:auto;max-width:100%;max-height:45vh;touch-action:none;margin:auto";
    host.replaceChildren(view);
    const c=view.getContext("2d");
    const paint=()=>{
      camera=viewport(view.width,view.height,view.width,view.height,zoom,cx,cy);
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,view.width,view.height);
      c.setTransform(camera.scale,0,0,camera.scale,view.width/2-camera.x*camera.scale,view.height/2-camera.y*camera.scale);
      c.drawImage(image,0,0);
      if (valid) {
        c.drawImage(repair,0,0);
        drawWallTorch(c,sprite,shade,wall,angle);
      }
      if (!angle || mode!=="view") {
        const line=mode==="outline"?draft:points;
        c.strokeStyle="#ffaf38";c.lineWidth=Math.max(1,view.width/300);
        if (line.length) {
          c.beginPath();c.moveTo(line[0].x,line[0].y);
          for (const p of line.slice(1)) c.lineTo(p.x,p.y);
          if (mode!=="outline") c.closePath();
          c.stroke();
        }
        const basis=wallBasis(wall),length=Math.max(view.width,view.height);
        c.beginPath();c.moveTo(wall.x-basis.tx*length,wall.y-basis.ty*length);
        c.lineTo(wall.x+basis.tx*length,wall.y+basis.ty*length);c.stroke();
        c.beginPath();c.moveTo(wall.x,wall.y);
        c.lineTo(wall.x+basis.nx*length/12,wall.y+basis.ny*length/12);c.stroke();
        c.beginPath();c.arc(wall.x,wall.y,Math.max(2,view.width/100),0,2*Math.PI);c.stroke();
      }
      status.textContent=mode==="outline" ? "Click around the torch, then Finish outline." :
        mode==="pivot" ? "Click the fixed attachment on the wall." :
        mode==="wall" ? "Click two points along the wall to set its direction." :
        valid ? "Wall-plane rotation: "+angle+"°. The arrow points out from the wall." : "Adjust the outline to include usable floor samples.";
    };
    draw=paint;
    const local=e=>{
      const r=view.getBoundingClientRect();
      return {x:(e.clientX-r.left)*view.width/r.width,y:(e.clientY-r.top)*view.height/r.height};
    };
    const magnify=(next,p={x:view.width/2,y:view.height/2})=>{
      const focus=camera.point(p.x,p.y);
      zoom=Math.max(1,Math.min(16,next));
      cx=focus.x-(p.x-view.width/2)/zoom;cy=focus.y-(p.y-view.height/2)/zoom;
      paint();
    };
    view.addEventListener("wheel",e=>{e.preventDefault();magnify(zoom*(e.deltaY<0?1.5:1/1.5),local(e));},{passive:false});
    let pan=null,panMoved=false;
    view.addEventListener("pointerdown",e=>{
      if (!e.shiftKey && e.button!==1) {panMoved=false;return;}
      e.preventDefault();pan={p:local(e),x:camera.x,y:camera.y};panMoved=true;view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove",e=>{
      if (!pan) return;
      const p=local(e);cx=pan.x+(pan.p.x-p.x)/zoom;cy=pan.y+(pan.p.y-p.y)/zoom;paint();
    });
    const endPan=()=>{pan=null;};
    view.addEventListener("pointerup",endPan);view.addEventListener("pointercancel",endPan);
    view.addEventListener("click",e=>{
      if (panMoved) {panMoved=false;return;}
      const p=camera.point(local(e).x,local(e).y);
      if (mode==="outline") draft.push(p);
      else if (mode==="pivot") {pivot=p;wall.x=p.x;wall.y=p.y;mode="view";}
      else if (mode==="wall") {
        draft.push(p);
        if (draft.length===2) {
          if (Math.hypot(draft[1].x-draft[0].x,draft[1].y-draft[0].y)>1) {
            wall.angle=Math.atan2(draft[1].y-draft[0].y,draft[1].x-draft[0].x)*180/Math.PI;
            root.querySelector("[data-wall-angle]").value=wall.angle.toFixed(1);
            mode="view";
          }
          draft=[];
        }
      }
      paint();
    });
    for (const button of root.querySelectorAll("[data-tool]")) button.addEventListener("click",()=>{
      const tool=button.dataset.tool;
      if (tool==="zoom-in") return magnify(zoom*2);
      if (tool==="zoom-out") return magnify(zoom/2);
      if (tool==="fit") {zoom=1;cx=view.width/2;cy=view.height/2;}
      if (tool==="outline") {mode="outline";draft=[];angle=0;}
      if (tool==="finish" && mode==="outline" && draft.length>=3) {
        points=draft;mode="view";angle=0;rebuild();
      }
      if (tool==="pivot") {mode="pivot";angle=0;}
      if (tool==="wall") {mode="wall";draft=[];angle=0;}
      if (tool==="turn" && valid && mode==="view") angle=(angle+90)%360;
      if (tool==="reset") {mode="view";angle=0;}
      paint();
    });
    root.querySelector("[data-wall-angle]").addEventListener("input",e=>{
      if (e.target.value!=="" && Number.isFinite(+e.target.value)) wall.angle=+e.target.value;
      paint();
    });
    root.querySelector("[data-side]").addEventListener("change",e=>{wall.side=+e.target.value;paint();});
    root.querySelector("[data-depth]").addEventListener("input",e=>{
      wall.depth=+e.target.value;root.querySelector("[data-depth-value]").textContent=wall.depth+" px";paint();
    });
    root.querySelector("[data-scale]").addEventListener("input",e=>{
      wall.verticalScale=+e.target.value;root.querySelector("[data-scale-value]").textContent=wall.verticalScale;paint();
    });
    paint();
  };
  const result=await foundry.applications.api.DialogV2.wait({
    ...trapDialog(560),window:{title:"Map Capture · Rotating torch"},content,render,rejectClose:false,
    buttons:[{action:"save",label:"Save torch",callback:()=>{
      if (!valid || mode!=="view") {ui.notifications.warn("Finish a valid torch outline first.");return null;}
      return {points,pivot,wall:{...wall},layers,width:image.width,height:image.height};
    }},{action:"cancel",label:"Cancel",default:true,callback:()=>null}]
  });
  return result;
}

async function upload(image,name) {
  const file=new File([await encodeSnapshot(image)],name+".png",{type:"image/png"});
  const result=await foundry.applications.apps.FilePicker.implementation.uploadPersistent(ID,"",file,{}, {notify:false});
  if (!result?.path) throw new Error("Could not save the torch artwork.");
  return result.path;
}

async function createTorch() {
  if (!game.user.isGM || !canvas.ready) return;
  const scene=canvas.scene,level=canvas.level;
  ui.notifications.info("Draw a rectangle around the torch. Escape cancels.");
  const bounds=await drawTrapArea();
  if (!bounds || canvas.scene!==scene || canvas.level!==level) return;
  const pad=scene.grid.size*0.5;
  const frame={x:bounds.x+bounds.width/2,y:bounds.y+bounds.height/2,
    width:bounds.width+2*pad,height:bounds.height+2*pad,rotation:0,
    elevation:level?.elevation.base??0,sort:Infinity};
  const rect=scene.dimensions.sceneRect;
  if (!rect.contains(frame.x-frame.width/2,frame.y-frame.height/2)
    || !rect.contains(frame.x+frame.width/2-0.01,frame.y+frame.height/2-0.01))
    throw new Error("Leave room around the torch inside the scene.");
  const x=bounds.x,y=bounds.y,r=x+bounds.width,b=y+bounds.height;
  const choice=await preview(frame,[{x,y},{x:r,y},{x:r,y:b},{x,y:b}]);
  if (!choice || !canvas.ready || canvas.scene!==scene || canvas.level!==level) return;
  const name="torch-"+foundry.utils.randomID();
  const front=imageCanvas(choice,choice.layers.sprite);
  const atlas=makeWallAtlas(front,shadeTorch(front),choice.points,choice.wall);
  const [sprite,repair]=await Promise.all([
    upload(atlas.canvas,name+"-wall-atlas"),
    upload(imageCanvas(choice,choice.layers.repair),name+"-repair")
  ]);
  if (!canvas.ready || canvas.scene!==scene || canvas.level!==level) return;
  const savedFrame={...frame,sort:0,imageWidth:choice.width,imageHeight:choice.height};
  const data={frame:savedFrame,pivot:choice.pivot,points:choice.points,sprite,repair,
    model:"wall-plane",wall:choice.wall,atlas:atlas.layout,turns:0,levelId:level?.id??null};
  await scene.createEmbeddedDocuments("Tile",[{name:"Rotating Torch",x:frame.x,y:frame.y,
    width:frame.width,height:frame.height,anchorX:0.5,anchorY:0.5,elevation:frame.elevation,
    texture:{src:`modules/${ID}/art/transparent.svg`,fit:"fill"},flags:{[ID]:{rotatingTorch:data}}}]);
  ui.notifications.info("Torch saved. Select its tile and use Rotate torch.");
}

function clear(id) {
  const entry=meshes.get(id);meshes.delete(id);
  if (!entry) return;
  if (entry.animation!=null) cancelAnimationFrame(entry.animation);
  for (const mesh of [entry.floor,entry.sprite]) if (mesh && !mesh.destroyed) mesh.destroy();
  for (const texture of entry.frames??[]) texture.destroy(false);
}

function pose(entry,data,angle) {
  if (data.model==="wall-plane") {
    const index=Math.round(angle/360*data.atlas.count)%data.atlas.count;
    if (entry.frames?.[index]) entry.sprite.texture=entry.frames[index];
    return;
  }
  const p=torchPose(data.frame,data.pivot,angle);
  entry.sprite.position.set(p.x,p.y);entry.sprite.rotation=p.rotation;
}

async function sync(tile,animate=false) {
  if (!canvas.ready || tile.parent!==canvas.scene) return;
  const data=tile.getFlag(ID,"rotatingTorch"),id=tile.id;
  if (!data || data.levelId!==(canvas.level?.id??null) || tile.hidden
    || Math.abs(tile.x-data.frame.x)>1 || Math.abs(tile.y-data.frame.y)>1
    || Math.abs(tile.width-data.frame.width)>1 || Math.abs(tile.height-data.frame.height)>1) {
    clear(id);return;
  }
  let entry=meshes.get(id);
  if (entry?.sprite && entry.src===data.sprite && entry.repair===data.repair) {
    const from=entry.angle,delta=(data.turns*90-from+360)%360;
    if (entry.animation!=null) cancelAnimationFrame(entry.animation);
    if (!animate || !delta) {entry.angle=data.turns*90;pose(entry,data,entry.angle);return;}
    const start=performance.now();
    const tick=now=>{
      const t=Math.min(1,(now-start)/350);
      entry.angle=(from+delta*t)%360;pose(entry,data,entry.angle);
      entry.animation=t<1?requestAnimationFrame(tick):null;
    };
    entry.animation=requestAnimationFrame(tick);return;
  }
  clear(id);entry={src:data.sprite,repair:data.repair,angle:data.turns*90};meshes.set(id,entry);
  try {
    const [floor,torch]=await Promise.all([foundry.canvas.loadTexture(data.repair),foundry.canvas.loadTexture(data.sprite)]);
    if (meshes.get(id)!==entry || !canvas.ready) return;
    if (!floor?.valid || !torch?.valid) throw new Error("Torch artwork could not be loaded.");
    const make=(texture,z)=>{
      const m=new foundry.canvas.primary.PrimarySpriteMesh({texture});
      m.eventMode="none";m.anchor.set(0.5);m.resize(data.frame.width,data.frame.height);
      m.elevation=data.frame.elevation;m.sortLayer=foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS.TILES;
      m.sort=Number.MAX_SAFE_INTEGER;m.zIndex=z;canvas.primary.addChild(m);return m;
    };
    entry.floor=make(floor,0);entry.floor.position.set(data.frame.x,data.frame.y);
    if (data.model==="wall-plane") {
      const a=data.atlas;
      entry.frames=Array.from({length:a.count},(_,i)=>new PIXI.Texture(torch.baseTexture,
        new PIXI.Rectangle(i%a.cols*a.cellWidth,Math.floor(i/a.cols)*a.cellHeight,a.cellWidth,a.cellHeight)));
      const display=wallDisplayFrame(data.frame,a);
      entry.sprite=make(entry.frames[0],1);
      entry.sprite.resize(display.width,display.height);
      entry.sprite.position.set(display.x,display.y);
    } else entry.sprite=make(torch,1);
    pose(entry,data,entry.angle);
  } catch(error) {if (meshes.get(id)===entry) clear(id);console.error("Trap Animator | Torch display",error);}
}

export function canTurnTorch(tile,user) {
  const data=tile?.getFlag(ID,"rotatingTorch");
  if (!data || !user || tile.hidden) return false;
  if (user.isGM) return true;
  const scene=tile.parent;
  return [...scene.tokens].some(t=>t.level===data.levelId && t.actor?.testUserPermission(user,"OWNER")
    && Math.hypot(t.x+t.width*scene.grid.size/2-data.frame.x,t.y+t.height*scene.grid.size/2-data.frame.y)<=scene.grid.size*1.5);
}

async function turn(tile,user) {
  if (!game.users.activeGM?.isSelf || !canTurnTorch(tile,user) || turning.has(tile.uuid)) return;
  const data=tile.getFlag(ID,"rotatingTorch");
  turning.add(tile.uuid);
  try {await tile.update({["flags."+ID+".rotatingTorch.turns"]:((data.turns??0)+1)%4});}
  finally {turning.delete(tile.uuid);}
}

async function requestTurn(tile) {
  if (!canTurnTorch(tile,game.user)) return ui.notifications.warn("Move an owned token closer to the torch.");
  if (!game.users.activeGM) return ui.notifications.warn("An active GM is required to rotate the torch.");
  if (game.users.activeGM.isSelf) return turn(tile,game.user);
  return game.user.setFlag(ID,"torchTurn",{sceneId:tile.parent.id,tileId:tile.id,nonce:foundry.utils.randomID()});
}

Hooks.on("getSceneControlButtons",controls=>{
  if (!controls.tiles) return;
  controls.tiles.tools.createRotatingTorch={name:"createRotatingTorch",title:"Create Trick · Rotating Torch",
    icon:"fa-solid fa-fire",button:true,order:Object.keys(controls.tiles.tools).length,visible:game.user.isGM,
    onChange:async()=>{
      if (creating) return;
      creating=true;
      try {await createTorch();} catch(error) {ui.notifications.error(error.message);}
      finally {creating=false;}
    }};
});
Hooks.on("renderTileHUD",(hud,html)=>{
  const tile=hud.document;
  if (!game.user.isGM || !tile.getFlag(ID,"rotatingTorch") || html.querySelector("[data-rotate-torch]")) return;
  const b=document.createElement("button");b.type="button";b.className="control-icon";b.dataset.rotateTorch="";
  b.title="Rotate torch 90°";b.innerHTML='<i class="fa-solid fa-rotate-right"></i>';
  b.addEventListener("click",e=>{e.preventDefault();e.stopPropagation();void requestTurn(tile).catch(error=>ui.notifications.error(error.message));});
  (html.querySelector(".col.left")??html).append(b);
});
Hooks.on("canvasReady",()=>{for (const tile of canvas.scene.tiles) if (tile.getFlag(ID,"rotatingTorch")) void sync(tile);});
Hooks.on("canvasTearDown",()=>{for (const id of meshes.keys()) clear(id);});
Hooks.on("createTile",tile=>{if (canvas.ready && tile.getFlag(ID,"rotatingTorch")) void sync(tile);});
Hooks.on("updateTile",(tile,changes)=>{if (canvas.ready && tile.getFlag(ID,"rotatingTorch")) void sync(tile,changes.flags?.[ID]?.rotatingTorch?.turns!==undefined);});
Hooks.on("deleteTile",tile=>{if (tile.parent===canvas.scene) clear(tile.id);});
Hooks.on("updateUser",(user,changes,_options,userId)=>{
  const request=changes.flags?.[ID]?.torchTurn;
  if (!game.users.activeGM?.isSelf || !request || user.id!==userId || requests.has(request.nonce)) return;
  requests.add(request.nonce);
  if (requests.size>1000) requests.delete(requests.values().next().value);
  const tile=game.scenes.get(request.sceneId)?.tiles.get(request.tileId);
  void turn(tile,user).catch(error=>console.error("Trap Animator | Torch turn",error));
});

// Alt-click the visible torch with an owned token nearby. The active GM validates the request.
Hooks.on("canvasReady",()=>{
  const view=canvas.app.view;
  const down=e=>{
    if (!e.altKey || e.button!==0) return;
    const p=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
    const tile=[...canvas.scene.tiles].find(t=>{
      const d=t.getFlag(ID,"rotatingTorch");
      if (!d || t.hidden || d.levelId!==(canvas.level?.id??null)) return false;
      if (d.model==="wall-plane") {
        for (const depth of [0,d.wall.depth/2,d.wall.depth]) {
          // Undo the projected depth offset before testing the front silhouette.
          const basis=wallBasis(d.wall);
          const shifted={x:p.x-(basis.nx*(depth-d.wall.depth))*d.frame.width/d.frame.imageWidth,
            y:p.y-(basis.ny*(depth-d.wall.depth))*d.frame.height/d.frame.imageHeight};
          const hit=wallHitPoint(d.frame,d.wall,d.turns*90,shifted);
          if (insidePolygon(hit.x,hit.y,d.points)) return true;
        }
        return false;
      }
      const pose=torchPose(d.frame,d.pivot,d.turns*90),dx=p.x-pose.x,dy=p.y-pose.y;
      const c=Math.cos(pose.rotation),s=Math.sin(pose.rotation);
      const x=(dx*c+dy*s+d.frame.width/2)*d.frame.imageWidth/d.frame.width;
      const y=(-dx*s+dy*c+d.frame.height/2)*d.frame.imageHeight/d.frame.height;
      return insidePolygon(x,y,d.points);
    });
    if (!tile) return;
    e.preventDefault();e.stopImmediatePropagation();
    void requestTurn(tile).catch(error=>ui.notifications.error(error.message));
  };
  view.addEventListener("pointerdown",down,true);
  const hook=Hooks.on("canvasTearDown",()=>{view.removeEventListener("pointerdown",down,true);Hooks.off("canvasTearDown",hook);});
});
