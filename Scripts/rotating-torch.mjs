import { captureArtwork, encodeSnapshot } from "./tile-snapshot.mjs";
import { reconstruct } from "./floor-reconstruction.mjs";
import { trapDialog } from "./trap-dialog.mjs";
import { drawTrapArea } from "./trap-creation.mjs";
import { viewport } from "./map-capture.mjs";
import {wallBasis,wallDisplayFrame,wallHitPoint} from "./torch-wall-plane.mjs";

import {drawTiltFrame,makeTiltAtlas,tiltBasis,tiltHit,suggestTiltGuide} from "./torch-tilt.mjs";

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

function captureHit(frame,point) {
  return {x:(point.x-frame.x+frame.width/2)*frame.imageWidth/frame.width,
    y:(point.y-frame.y+frame.height/2)*frame.imageHeight/frame.height};
}

function imageCanvas(source,data) {
  const c=document.createElement("canvas");
  c.width=source.width;c.height=source.height;
  c.getContext("2d").putImageData(new ImageData(data,c.width,c.height),0,0);
  return c;
}

function extractFlame(source,points,outline) {
  const {width,height,data}=source,rgba=new Uint8ClampedArray(data.length);
  if (points.length<3 || points.some(p=>p.x<0 || p.y<0 || p.x>=width || p.y>=height)) return null;
  let count=0;
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    if (!insidePolygon(x+.5,y+.5,points)) continue;
    if (!insidePolygon(x+.5,y+.5,outline)) return null;
    const i=4*(y*width+x);rgba.set(data.subarray(i,i+4),i);count++;
  }
  return count?imageCanvas(source,rgba):null;
}

async function preview(frame,initial) {
  const image=captureArtwork(frame),ctx=image.getContext("2d");
  const source=ctx.getImageData(0,0,image.width,image.height);
  const sx=image.width/frame.width,sy=image.height/frame.height;
  let outline=initial.map(p=>({x:(p.x-frame.x+frame.width/2)*sx,y:(p.y-frame.y+frame.height/2)*sy}));
  let flamePoints=[],mode="view",draft=[],angle=0,repair,flame,valid=false,animation=null;
  let guide=null,guideFlame=null,previewing=false,repairError="",flameAuto=false,notice="";
  const spec={hinge:null,plate:null,side:1,radius:10,height:14};
  let zoom=1,cx=image.width/2,cy=image.height/2,camera;
  const content=document.createElement("div");
  content.innerHTML=`<p>Trace the whole original torch, then trace its flame separately. Mark the wall plate and the hinge beneath the cup. The cup tilts sideways around the arm.</p>
    <div style="display:flex;gap:4px;flex-wrap:wrap">
      <button type="button" data-tool="outline">Outline original</button>
      <button type="button" data-tool="flame">Outline flame</button>
      <button type="button" data-tool="finish">Finish outline</button>
      <button type="button" data-tool="auto">Use detected flame</button>
      <button type="button" data-tool="plate">Set wall plate</button>
      <button type="button" data-tool="hinge">Set hinge</button>
      <button type="button" data-tool="play">Preview tilt</button>
      <button type="button" data-tool="reset">Upright</button>
      <button type="button" data-tool="zoom-in">Zoom +</button>
      <button type="button" data-tool="zoom-out">Zoom −</button>
      <button type="button" data-tool="fit">Fit</button>
    </div>
    <div style="display:grid;gap:4px;margin-top:8px">
      <label>Tilt side <select data-side><option value="1">Clockwise from arm</option><option value="-1">Counterclockwise from arm</option></select></label>
      <label>Cup radius <input data-radius type="range" min="3" max="60" value="10"> <span data-radius-value>10 px</span></label>
      <label>Cup height <input data-height type="range" min="3" max="80" value="14"> <span data-height-value>14 px</span></label>
      <label>Preview angle <input data-angle type="range" min="0" max="90" value="0"> <span data-angle-value>0°</span></label>
    </div><p data-steps aria-live="polite"></p><p data-status aria-live="polite"></p><div data-torch-view style="background:#292929"></div>`;
  const rebuild=()=>{
    valid=false;repairError="";guide=null;guideFlame=null;
    try {
      repair=imageCanvas(source,torchLayers(source,outline).repair);
      guide=suggestTiltGuide(source,outline);
      if (guide) guideFlame=imageCanvas(source,guide.pixels);
      if (flameAuto && guide) {flamePoints=guide.points;flame=guideFlame;valid=true;}
      else if (!flameAuto) {flame=extractFlame(source,flamePoints,outline);valid=!!flame;}
    } catch(error) {repairError=error.message || "The original area could not be reconstructed.";}
  };
  const stop=()=>{if (animation!=null) cancelAnimationFrame(animation);animation=null;};
  const ready=()=>!!(valid && spec.plate && spec.hinge && Math.hypot(spec.plate.x-spec.hinge.x,spec.plate.y-spec.hinge.y)>=1);
  const missing=()=>!valid?"outline the flame or use the detected flame":!spec.plate?"set the wall plate":
    !spec.hinge?"set the hinge":"set distinct plate and hinge positions";
  const finishDraft=()=>{
    if (mode!=="outline" && mode!=="flame") return;
    if (draft.length>=3) {
      if (mode==="outline") outline=draft;
      else {flamePoints=draft;flameAuto=false;}
      rebuild();
    } else if (draft.length) notice="Incomplete outline discarded. The previous outline was kept.";
    draft=[];mode="view";
  };
  const render=(_event,app)=>{
    const root=app.element,host=root.querySelector("[data-torch-view]"),status=root.querySelector("[data-status]");
    const view=document.createElement("canvas");
    view.width=Math.max(1,Math.round(host.clientWidth || root.clientWidth || image.width));
    const maxHeight=Math.max(160,Math.min(420,Math.round(window.innerHeight*.42)));
    view.height=Math.max(160,Math.min(maxHeight,Math.round(view.width*image.height/image.width)));
    view.style.cssText="display:block;width:100%;height:auto;touch-action:none;pointer-events:auto;user-select:none;cursor:crosshair;margin:auto";
    host.replaceChildren(view);const c=view.getContext("2d");
    const paint=()=>{
      camera=viewport(image.width,image.height,view.width,view.height,zoom,cx,cy);
      c.setTransform(1,0,0,1,0,0);c.clearRect(0,0,view.width,view.height);
      c.setTransform(camera.scale,0,0,camera.scale,view.width/2-camera.x*camera.scale,view.height/2-camera.y*camera.scale);
      c.drawImage(image,0,0);
      const showingGuide=previewing && !ready() && !!guide;
      if (mode==="view" && (ready() || showingGuide)) {
        c.drawImage(repair,0,0);
        const renderSpec=showingGuide ? {...guide.spec,
          plate:spec.plate??guide.spec.plate,hinge:spec.hinge??guide.spec.hinge,
          side:spec.side,radius:spec.radius,height:spec.height} : spec;
        try {tiltBasis(renderSpec);drawTiltFrame(c,renderSpec,showingGuide?guideFlame:flame,angle);}
        catch {status.textContent="Set distinct wall plate and hinge positions.";return;}
      }
      if ((!previewing && angle===0) || mode!=="view") {
        const line=mode==="outline" || mode==="flame"?draft:mode==="flame-done"?flamePoints:outline;
        c.strokeStyle=mode==="flame"?"#ffe14e":"#ffaf38";c.lineWidth=2/camera.scale;
        if (line.length) {
          c.beginPath();c.moveTo(line[0].x,line[0].y);
          for (const p of line.slice(1)) c.lineTo(p.x,p.y);
          if (mode!=="outline" && mode!=="flame") c.closePath();c.stroke();
          if (mode==="outline" || mode==="flame") {
            if (line.length>=3) {
              c.save();c.globalAlpha=.15;c.fillStyle=c.strokeStyle;c.fill();c.restore();
            }
            for (const p of line) {
              c.beginPath();c.arc(p.x,p.y,4/camera.scale,0,Math.PI*2);
              c.fillStyle=c.strokeStyle;c.fill();c.strokeStyle="#302000";c.stroke();
              c.strokeStyle=mode==="flame"?"#ffe14e":"#ffaf38";
            }
          }
        }
        for (const p of [spec.plate,spec.hinge].filter(Boolean)) {
          c.beginPath();c.arc(p.x,p.y,Math.max(2,view.width/100),0,2*Math.PI);c.stroke();
        }
      }
      root.querySelector("[data-angle]").value=angle;
      root.querySelector("[data-angle-value]").textContent=angle+"°";
      root.querySelector("[data-steps]").textContent=
        "Flame: "+(valid?"set":"needed")+" · Wall plate: "+(spec.plate?"set":"needed")+
        " · Hinge: "+(spec.hinge?"set":"needed");
      status.textContent=notice || (mode==="outline"?"Click around the original torch or drag to trace. "+draft.length+" points. Finish outline when done.":
        mode==="flame"?"Click around the flame or drag to trace. "+draft.length+" points. Finish outline when done.":
        mode==="plate"?"Click the wall plate.":mode==="hinge"?"Click the hinge under the cup.":
        repairError?"Preview unavailable. "+repairError:
        showingGuide?"Suggested motion guide · "+angle+"°. To save, "+missing()+".":
        ready()?"Previewing "+angle+"° sideways tilt. The wall arm stays fixed.":
        !guide?"To preview, "+missing()+". No bright flame was detected automatically.":
        "Preview tilt shows a suggested motion. To save, "+missing()+".");
    };
    const local=e=>{const r=view.getBoundingClientRect();return {x:(e.clientX-r.left)*view.width/r.width,y:(e.clientY-r.top)*view.height/r.height};};
    const magnify=(next,p={x:view.width/2,y:view.height/2})=>{
      const focus=camera.point(p.x,p.y);zoom=Math.max(1,Math.min(16,next));
      const scale=Math.min(view.width/image.width,view.height/image.height)*zoom;
      cx=focus.x-(p.x-view.width/2)/scale;cy=focus.y-(p.y-view.height/2)/scale;paint();
    };
    view.addEventListener("wheel",e=>{e.preventDefault();magnify(zoom*(e.deltaY<0?1.5:1/1.5),local(e));},{passive:false});
    let pan=null,drawing=null;
    const imagePoint=e=>{
      const q=local(e);return camera.point(q.x,q.y);
    };
    const inImage=p=>p.x>=0 && p.y>=0 && p.x<image.width && p.y<image.height;
    view.addEventListener("pointerdown",e=>{
      if (e.button!==0 && e.button!==1) return;
      const q=local(e),p=camera.point(q.x,q.y);
      if (e.shiftKey || e.button===1) {
        e.preventDefault();pan={id:e.pointerId,p:q,x:camera.x,y:camera.y};
        view.setPointerCapture(e.pointerId);return;
      }
      if (!inImage(p)) return;
      e.preventDefault();e.stopPropagation();notice="";
      if (mode==="outline" || mode==="flame") {
        draft.push(p);drawing={id:e.pointerId,last:q};
        view.setPointerCapture(e.pointerId);
      } else if (mode==="plate" || mode==="hinge") {
        spec[mode]=p;mode="view";
      }
      paint();
    });
    view.addEventListener("pointermove",e=>{
      const q=local(e);
      if (pan && pan.id===e.pointerId) {
        cx=pan.x+(pan.p.x-q.x)/camera.scale;cy=pan.y+(pan.p.y-q.y)/camera.scale;paint();return;
      }
      if (!drawing || drawing.id!==e.pointerId) return;
      if (Math.hypot(q.x-drawing.last.x,q.y-drawing.last.y)<4) return;
      const p=camera.point(q.x,q.y);
      if (inImage(p)) {draft.push(p);drawing.last=q;paint();}
    });
    const endPointer=e=>{
      if (pan?.id===e.pointerId) pan=null;
      if (drawing?.id===e.pointerId) drawing=null;
    };
    for (const event of ["pointerup","pointercancel","lostpointercapture"]) view.addEventListener(event,endPointer);
    for (const button of root.querySelectorAll("[data-tool]")) button.addEventListener("click",()=>{
      const tool=button.dataset.tool;stop();notice="";
      if (tool==="zoom-in") return magnify(zoom*2);
      if (tool==="zoom-out") return magnify(zoom/2);
      if (tool==="fit") {zoom=1;cx=image.width/2;cy=image.height/2;}
      if (tool==="finish") {
        if ((mode==="outline" || mode==="flame") && draft.length<3)
          notice="Click at least three points to finish this outline.";
        else {finishDraft();angle=0;previewing=false;}
      }
      if (tool==="outline" || tool==="flame") {
        finishDraft();mode=tool;draft=[];angle=0;previewing=false;
      }
      if (tool==="auto") {
        finishDraft();
        if (guide) {flamePoints=guide.points;flameAuto=true;flame=guideFlame;valid=true;
          notice="Detected flame selected. Check the preview before saving.";}
        else notice="No bright flame detected. Use Outline flame to trace it.";
        angle=0;previewing=false;
      }
      if (tool==="plate" || tool==="hinge") {
        finishDraft();mode=tool;angle=0;previewing=false;
      }
      if (tool==="reset") {finishDraft();mode="view";angle=0;previewing=false;}
      if (tool==="play") {
        finishDraft();mode="view";
        if (!ready() && !guide) {
          notice="Preview unavailable. "+missing()+".";
          ui.notifications.warn(notice);
        } else {
          previewing=true;
          const start=angle,target=angle>=89?0:90,time=performance.now();
          const tick=now=>{
            if (!view.isConnected) {stop();return;}
            const t=Math.min(1,(now-time)/450);
            angle=Math.round(start+(target-start)*t);paint();
            animation=t<1?requestAnimationFrame(tick):null;
          };
          animation=requestAnimationFrame(tick);
        }
      }
      paint();
    });
    root.querySelector("[data-side]").addEventListener("change",e=>{stop();spec.side=+e.target.value;paint();});
    for (const key of ["radius","height"]) root.querySelector("[data-"+key+"]").addEventListener("input",e=>{
      stop();spec[key]=+e.target.value;root.querySelector("[data-"+key+"-value]").textContent=spec[key]+" px";paint();
    });
    root.querySelector("[data-angle]").addEventListener("input",e=>{
      stop();notice="";finishDraft();mode="view";angle=+e.target.value;previewing=true;paint();
    });
    paint();
  };
  const result=await foundry.applications.api.DialogV2.wait({
    ...trapDialog(560),window:{title:"Map Capture · Tilting torch"},content,render,rejectClose:false,
    buttons:[{action:"save",label:"Save torch",callback:()=>{
      if (!ready() || mode!=="view") {
        ui.notifications.warn("Finish both outlines and set distinct wall plate and hinge locations.");return null;
      }
      try {tiltBasis(spec);} catch {return null;}
      return {spec:{...spec},flame,flamePoints,repairCanvas:repair,width:image.width,height:image.height};
    }},{action:"cancel",label:"Cancel",default:true,callback:()=>null}]
  });
  stop();return result;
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
  const atlas=makeTiltAtlas(choice.spec,choice.flame,choice.flamePoints);
  const [sprite,repair]=await Promise.all([
    upload(atlas.canvas,name+"-sconce-atlas"),
    upload(choice.repairCanvas,name+"-repair")
  ]);
  if (!canvas.ready || canvas.scene!==scene || canvas.level!==level) return;
  const savedFrame={...frame,sort:0,imageWidth:choice.width,imageHeight:choice.height};
  const data={frame:savedFrame,pivot:choice.spec.hinge,tilt:choice.spec,points:choice.flamePoints,sprite,repair,
    model:"sideways-tilt",atlas:atlas.layout,turns:0,levelId:level?.id??null};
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
  if (data.model==="wall-plane" || data.model==="top-down-sconce" || data.model==="sideways-tilt") {
    const index=data.model==="sideways-tilt"
      ? Math.max(0,Math.min(data.atlas.count-1,Math.round(angle/90*(data.atlas.count-1))))
      : Math.round(angle/360*data.atlas.count)%data.atlas.count;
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
    const from=entry.angle,delta=data.model==="sideways-tilt" ? data.turns*90-from : (data.turns*90-from+360)%360;
    if (entry.animation!=null) cancelAnimationFrame(entry.animation);
    if (!animate || !delta) {entry.angle=data.turns*90;pose(entry,data,entry.angle);return;}
    const start=performance.now();
    const tick=now=>{
      const t=Math.min(1,(now-start)/350);
      entry.angle=data.model==="sideways-tilt" ? from+delta*t : (from+delta*t)%360;pose(entry,data,entry.angle);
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
    if (data.model==="wall-plane" || data.model==="top-down-sconce" || data.model==="sideways-tilt") {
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
  try {await tile.update({["flags."+ID+".rotatingTorch.turns"]:data.model==="sideways-tilt"
    ? (data.turns?0:1) : ((data.turns??0)+1)%4});}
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
  b.title=tile.getFlag(ID,"rotatingTorch").model==="sideways-tilt"?"Tilt torch":"Rotate torch 90°";b.innerHTML='<i class="fa-solid fa-rotate-right"></i>';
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
      if (d.model==="sideways-tilt") {
        const hit=captureHit(d.frame,p);
        return tiltHit(hit,d.tilt,d.points,d.turns*90);
      }
      if (d.model==="top-down-sconce") {
        const hit=captureHit(d.frame,p);
        return insidePolygon(hit.x,hit.y,d.points) || (d.cup>0 &&
          Math.hypot(hit.x-d.pivot.x,hit.y-d.pivot.y)<=d.cup*1.2);
      }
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
