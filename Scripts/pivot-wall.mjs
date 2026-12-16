import { captureArtwork, encodeSnapshot } from "./tile-snapshot.mjs";
import { mountPreview, trapDialog } from "./trap-dialog.mjs";
import { previewCapture } from "./map-capture.mjs";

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

function available(wall,level) {
  const levels=Array.from(wall.levels ?? []);
  return wall.door===CONST.WALL_DOOR_TYPES.SECRET && (!levels.length || levels.includes(level));
}

export function selectDoor(scene,level,title) {
  const doors=[...scene.walls].filter(w=>available(w,level));
  if (!doors.length) throw new Error("No secret doors on this level. Add one with Foundry’s Walls tools first.");
  ui.notifications.info(title+" · Right-drag to pan, scroll to zoom, left-click a highlighted secret door. Escape cancels.");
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

export function pivotUpdate(wall,texture,{direction,duration,thickness}) {
  if (!texture || ![1,-1].includes(direction) || !Number.isInteger(duration) || duration<=0
    || !Number.isFinite(thickness) || thickness<=0) throw new Error("Check the pivot wall settings.");
  const previous=wall.getFlag(ID,"pivotWall");
  const original=previous ? previous.original : wall.toObject().animation ?? null;
  return {animation:{type:"swivel",strength:1,direction,duration,texture,double:false,flip:false},
    ["flags."+ID+".pivotWall"]:{original,thickness,direction,duration}};
}

export function restorePivot(previous) {
  return {animation:previous.original,["flags."+ID+".-=pivotWall"]:null};
}

async function configure(wall,scene,level) {
  const previous=wall.getFlag(ID,"pivotWall");
  const endpoints=Array.from(wall.c);
  const grid=scene.grid;
  const elevation=canvas.level?.elevation.base ?? 0;
  const assertCurrent=()=>{
    if (!game.user.isGM || !canvas.ready || canvas.scene!==scene || canvas.level?.id!==level
      || scene.walls.get(wall.id)!==wall || !available(wall,level) || endpoints.some((n,i)=>wall.c[i]!==n))
      throw new Error("The door or viewed level changed. Select the secret door again.");
  };
  const thickness=previous?.thickness ?? Math.max(1,Math.round(grid.size*0.4));
  const initial=pivotFrame(endpoints,thickness,elevation);
  const outline=canvas.stage.addChild(new PIXI.Graphics());
  outline.zIndex=Number.MAX_SAFE_INTEGER;
  outline.eventMode="none";
  canvas.stage.sortChildren();
  let image,frame,animation,dialog;
  const tearDown=Hooks.on("canvasTearDown",()=>dialog?.close());
  const read=form=>({
    thickness:form.elements.thickness.valueAsNumber,
    direction:Number(form.elements.direction.value),
    duration:Math.round(form.elements.seconds.valueAsNumber*1000)
  });
  function preview(form,play=false) {
    assertCurrent();
    cancelAnimationFrame(animation);
    const values=read(form);
    const view=form.querySelector("[data-pivot-view] canvas");
    const ctx=view.getContext("2d");
    ctx.clearRect(0,0,view.width,view.height);
    outline.clear();
    if (!form.checkValidity()) return;
    if (frame?.height!==values.thickness) {
      const next=pivotFrame(endpoints,values.thickness,elevation);
      image=captureArtwork(next);
      frame=next;
    }
    outline.position.set(frame.x,frame.y);
    outline.rotation=frame.rotation;
    outline.lineStyle(2/canvas.stage.scale.x,0xffaf38).drawRect(-frame.width/2,-frame.height/2,frame.width,frame.height);
    const scale=(view.height-14)/Math.hypot(frame.width,frame.height);
    const start=performance.now();
    const draw=now=>{
      const progress=play ? Math.min(2,(now-start)/values.duration) : 0;
      ctx.clearRect(0,0,view.width,view.height);
      ctx.save();
      ctx.translate(view.width/2,view.height/2);
      ctx.rotate(frame.rotation+values.direction*(1-Math.abs(1-progress))*Math.PI/2);
      ctx.scale(scale,scale);
      ctx.drawImage(image,-frame.width/2,-frame.height/2,frame.width,frame.height);
      ctx.restore();
      if (play && progress<2) animation=requestAnimationFrame(draw);
    };
    draw(start);
  }
  try {
    const choice=await foundry.applications.api.DialogV2.wait({
      ...trapDialog(400),window:{title:"Create Trick · Pivot Wall"},rejectClose:false,modal:false,
      content:`<p>Secret door · ${Math.round(initial.width)} px · Centre pivot 90°</p>
        <div class="form-group"><label>Wall thickness (px)</label><input type="number" min="1" step="1" required name="thickness" value="${thickness}"></div>
        <div class="form-group"><label>Direction</label><select name="direction"><option value="1">Clockwise</option>
          <option value="-1" ${previous?.direction===-1?"selected":""}>Anticlockwise</option></select></div>
        <div class="form-group"><label>Duration (seconds)</label><input type="number" min="0.1" step="0.1" required name="seconds" value="${(previous?.duration ?? 3000)/1000}"></div>
        <div data-pivot-view style="display:grid;place-items:center;background:#24252a;border-radius:4px"></div>
        <button type="button" data-pivot-preview>Preview opening and closing</button>
        <p class="hint">The orange outline marks the capture area. The original map remains visible beneath the swivel. Open and close the secret door normally as GM.</p>`,
      render:(_event,app)=>{
        dialog=app;
        mountPreview(app.element,"[data-pivot-view]",352,186);
        const button=app.element.querySelector("[data-pivot-preview]");
        const form=button.form;
        const refresh=play=>{
          try { preview(form,play); }
          catch(error) { image=frame=null; ui.notifications.error(error.message); }
        };
        form.addEventListener("input",()=>refresh(false));
        button.addEventListener("click",()=>refresh(true));
        refresh(false);
      },
      buttons:[
        {action:"save",label:"Save Trick",callback:(_e,b)=>{
          preview(b.form);
          if (!b.form.reportValidity() || !image) return null;
          return read(b.form);
        }},
        ...(previous ? [{action:"remove",label:"Remove Trick",callback:()=>"remove"}] : []),
        {action:"cancel",label:"Cancel",callback:()=>null}
      ]
    });
    if (!choice) return;
    assertCurrent();
    if (choice==="remove") {
      await wall.update(restorePivot(previous));
      return ui.notifications.info("Previous door animation restored.");
    }
    const file=new File([await encodeSnapshot(image)],"pivot-"+wall.id+"-"+foundry.utils.randomID()+".png",{type:"image/png"});
    const result=await foundry.applications.apps.FilePicker.implementation.uploadPersistent(ID,"",file,{}, {notify:false});
    assertCurrent();
    await wall.update(pivotUpdate(wall,result?.path,choice));
    ui.notifications.info("Pivot Wall saved. Use the secret door control to open and close it.");
  } finally {
    cancelAnimationFrame(animation);
    Hooks.off("canvasTearDown",tearDown);
    if (!outline.destroyed) outline.destroy();
  }
}

Hooks.on("getSceneControlButtons",controls=>{
  if (!controls.tiles) return;
  const tools=controls.tiles.tools;
  function register(name,title,icon,open) {
  tools[name]={name,title,icon,
    order:Object.keys(tools).length,button:true,visible:game.user.isGM,
    onChange:async()=>{
      if (busy || !game.user.isGM || !canvas.ready) return;
      busy=true;
      try {
        const scene=canvas.scene, level=canvas.level?.id;
        const wall=await selectDoor(scene,level,title);
        if (wall && canvas.scene===scene && canvas.level?.id===level) await open(wall,scene,level);
      } catch(error) {
        console.error("Trap Animator | "+title,error);
        ui.notifications.error(error.message);
      } finally { busy=false; }
    }};
  }
  register("mapCapture","Map Capture · Preview","fa-solid fa-crop-simple",(wall,scene)=>
    previewCapture(pivotFrame(wall.c,1,canvas.level?.elevation.base ?? 0),scene.grid.size));
  register("createTrick","Create Trick · Pivot Wall","fa-solid fa-door-open",configure);
});
