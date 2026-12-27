import {captureArtwork} from "./tile-snapshot.mjs";
import {mountPreview,trapDialog} from "./trap-dialog.mjs";
import {reconstruct} from "./floor-reconstruction.mjs";
import {drawRetractingPanel,slideDirection} from "./door-retraction.mjs";

// Cardinal doors keep their scene orientation. Straighten diagonals for editing.
export function previewOrientation(w,h,rotation) {
  const vertical=Math.abs(Math.cos(rotation))<1e-10;
  const turns=vertical ? (Math.sin(rotation)>0 ? 1 : 3) : (Math.cos(rotation)<0 ? 2 : 0);
  const sideways=turns%2===1;
  return {
    width:sideways?h:w,height:sideways?w:h,sideways,angle:turns*Math.PI/2,
    sides:[["above","below"],["right","left"],["below","above"],["left","right"]][turns],
    local({x,y}) {
      if (turns===1) return {x:y,y:h-x};
      if (turns===2) return {x:w-x,y:h-y};
      if (turns===3) return {x:w-y,y:x};
      return {x,y};
    }
  };
}

// Use the same transform for drawing and picking. All mask coordinates stay
// in the original captured image, regardless of zoom or display resolution.
export function viewport(w,h,width,height,zoom=1,cx=w/2,cy=h/2) {
  const scale=Math.min(width/w,height/h)*zoom;
  const bound=(pos,size,span)=>Math.max(0,Math.min(size-span,pos-span/2))+span/2;
  const x=bound(cx,w,Math.min(w,width/scale));
  const y=bound(cy,h,Math.min(h,height/scale));
  return {x,y,scale,point:(px,py)=>({x:x+(px-width/2)/scale,y:y+(py-height/2)/scale})};
}

export function maskEdge(mask,p,tolerance) {
  const {left,right,top,bottom}=mask;
  if (p.x<left-tolerance || p.x>right+tolerance || p.y<top-tolerance || p.y>bottom+tolerance) return;
  let nearest;
  for (const key of ["left","right","top","bottom"]) {
    const distance=Math.abs(mask[key]-(key==="left" || key==="right" ? p.x : p.y));
    if (distance<=tolerance) { nearest=key; tolerance=distance; }
  }
  return nearest;
}

function drawDoubleDoor(ctx,panel,w,h,angle,door,frame) {
  // angle already includes the selected opening side.
  const half=w/2, turn=angle;
  const relative=door.rotation-frame.rotation;
  const dx=door.width/2*Math.cos(relative)*w/frame.width;
  const dy=door.width/2*Math.sin(relative)*h/frame.height;
  const left={x:w/2-dx,y:h/2-dy};
  const right={x:w/2+dx,y:h/2+dy};
  // Rotate each half around the actual wall endpoint, not the padded capture edge.
  ctx.save();
  ctx.translate(left.x,left.y);
  ctx.rotate(turn);
  ctx.drawImage(panel,0,0,half,h,-left.x,-left.y,half,h);
  ctx.restore();
  ctx.save();
  ctx.translate(right.x,right.y);
  ctx.rotate(-turn);
  ctx.drawImage(panel,half,0,w-half,h,half-right.x,-right.y,w-half,h);
  ctx.restore();
}

const degree=Math.PI/180;
function angleLabel(radians) {
  const tenths=Math.round(radians/degree*10);
  return (((tenths%1800+1800)%1800)/10).toFixed(1)+"°";
}

export function captureFrame(door,grid,mode="auto",custom=0) {
  if (!Number.isFinite(grid) || grid<=0) throw new Error("The scene needs a valid grid size.");
  const thickness=Math.max(1,Math.round(grid*0.4));
  const nearest=Math.round(door.rotation/(Math.PI/4))*(Math.PI/4) || 0;
  let rotation=door.rotation;
  if (mode==="auto") {
    if (Math.abs(rotation-nearest)<=3*degree+1e-12) rotation=nearest;
  } else if (mode!=="exact") {
    if (mode==="custom" && (!Number.isFinite(custom) || Math.abs(custom)>180))
      throw new Error("Enter an angle between −180° and 180°.");
    const axis=mode==="horizontal" ? 0 : mode==="vertical" ? Math.PI/2 : custom*degree;
    // Pick the equivalent direction closest to the original endpoint order.
    rotation=axis+Math.round((door.rotation-axis)/Math.PI)*Math.PI;
  }
  // Project small corrections. A forced perpendicular override must still
  // produce a usable full-length crop.
  const width=mode==="auto" ? Math.max(1,Math.round(door.width*Math.cos(door.rotation-rotation))) : door.width;
  // Two squares beyond each end as well as on both sides of the wall.
  return {...door,width:width+4*grid,height:4*grid+thickness,rotation,thickness,padding:2*grid};
}

export async function previewCapture(door,grid,pivot=null) {
  let frame=captureFrame(door,grid);
  const outline=canvas.stage.addChild(new PIXI.Graphics());
  outline.eventMode="none";
  outline.zIndex=Number.MAX_SAFE_INTEGER;
  outline.position.set(frame.x,frame.y);
  outline.rotation=frame.rotation;
  canvas.stage.sortChildren();
  let dialog,observer,animation,readPivot;
  const teardown=Hooks.on("canvasTearDown",()=>dialog?.close());
  function initialize(app,source) {
    let {width:w,height:h}=source;
    let scale=h/frame.height;
    let orientation=previewOrientation(w,h,frame.rotation);
    let {width:vw,height:vh,sides,sideways}=orientation;
    const cameraAt=(...args)=>viewport(vw,vh,...args);
    const view=mountPreview(app.element,"[data-map-preview]",w,h);
    view.style.width="100%";
    view.style.height=pivot?"30vh":"36vh";
    view.style.minWidth="0";
    view.style.display="block";
    const buffer=view.ownerDocument.createElement("canvas");
    buffer.width=w;
    buffer.height=h;
    const pixels=buffer.getContext("2d");
    const ctx=view.getContext("2d");
    const form=view.closest("form") ?? app.form;
    const {thickness,offset,sampling,alignment,customAngle}=form.elements;
    function describeFrame() {
      app.element.querySelector("[data-map-size]").textContent=vw+" × "+vh+" px · Detected "+
        angleLabel(door.rotation)+" · Capture "+angleLabel(frame.rotation);
      sampling.options[1].textContent="A · "+sides[0];
      sampling.options[2].textContent="B · "+sides[1];
      thickness.max=Math.ceil((h-2)/scale);
      outline.rotation=frame.rotation;
    }
    describeFrame();
    alignment.value="auto";
    customAngle.value=parseFloat(angleLabel(door.rotation));
    customAngle.disabled=true;
    // Keep numeric controls usable even when an invalid entry needs resetting.
    form.noValidate=true;
    const status=form.querySelector("[data-map-status]");
    const tabs=[...form.querySelectorAll("[data-map-tab]")];
    const clamp=(v,max)=>Math.max(0,Math.min(max,v));
    let tab="original", mask, result, anchor, pan, camera, edge, pointer;
    let panel,angle=0,canSave=false;
    let zoom=1,width=600,height=320;
    const readout=form.querySelector("[data-map-zoom]");
    function draw(rect=mask) {
      ctx.setTransform(view.width/width,0,0,view.height/height,0,0);
      ctx.clearRect(0,0,width,height);
      ctx.translate(width/2,height/2);
      ctx.scale(camera.scale,camera.scale);
      ctx.translate(-camera.x,-camera.y);
      ctx.translate(vw/2,vh/2);
      ctx.rotate(orientation.angle);
      ctx.translate(-w/2,-h/2);
      ctx.imageSmoothingEnabled=camera.scale<1;
      ctx.drawImage(buffer,0,0);
      if (tab==="pivot" && panel) {
        if (pivot?.mode==="retract") {
          drawRetractingPanel(ctx,panel,door,frame,source,mask,Number(form.elements.direction.value),angle);
        } else if (form.elements.doorType?.value==="double") {
          drawDoubleDoor(ctx,panel,w,h,angle,door,frame);
        } else {
        const hinge=form.elements.hinge?.value??"center";
        const relative=door.rotation-frame.rotation;
        const sign=hinge==="start"?-1:hinge==="end"?1:0;
        const pivotX=w/2+sign*door.width/2*Math.cos(relative)*w/frame.width;
        const pivotY=h/2+sign*door.width/2*Math.sin(relative)*h/frame.height;
        ctx.save();
        ctx.translate(pivotX,pivotY);
        ctx.rotate(angle);
        ctx.drawImage(panel,-pivotX,-pivotY);
        ctx.restore();
        }
      }
      if (tab==="original") {
        ctx.lineWidth=1.5/camera.scale;
        ctx.strokeStyle="#ffaf38";
        ctx.strokeRect(rect.left,rect.top,rect.right-rect.left,rect.bottom-rect.top);
        if (sampling.value==="auto") {
          const centre=(rect.top+rect.bottom)/2;
          ctx.save();
          ctx.lineWidth=1/camera.scale;
          ctx.setLineDash([5/camera.scale,4/camera.scale]);
          ctx.beginPath();
          ctx.moveTo(rect.left,centre);
          ctx.lineTo(rect.right,centre);
          ctx.stroke();
          ctx.restore();
        }
      }
    }
    function resize() {
      if (!view.clientWidth || !view.clientHeight) return;
      width=view.clientWidth;
      height=view.clientHeight;
      const ratio=Math.min(2,window.devicePixelRatio||1);
      view.width=Math.round(width*ratio);
      view.height=Math.round(height*ratio);
      camera=cameraAt(width,height,zoom,camera?.x,camera?.y);
      draw();
    }
    camera=cameraAt(width,height);
    function magnify(next,px=width/2,py=height/2) {
      if (anchor || pan) return;
      next=Math.max(1,Math.min(16,next));
      const focus=camera.point(px,py);
      const scale=camera.scale*next/zoom;
      zoom=next;
      camera=cameraAt(width,height,zoom,focus.x-(px-width/2)/scale,focus.y-(py-height/2)/scale);
      readout.textContent=Math.round(zoom*100)+"%";
      draw();
    }
    for (const button of form.querySelectorAll("[data-zoom-factor]"))
      button.addEventListener("click",()=>magnify(zoom*Number(button.dataset.zoomFactor)));
    function local(e) {
      const r=view.getBoundingClientRect();
      return {x:(e.clientX-r.left)*width/r.width,y:(e.clientY-r.top)*height/r.height};
    }
    view.addEventListener("wheel",e=>{
      e.preventDefault();
      e.stopPropagation();
      const p=local(e);
      magnify(zoom*Math.pow(1.25,-Math.sign(e.deltaY)),p.x,p.y);
    },{passive:false});
    function show() {
      if (animation!=null) { cancelAnimationFrame(animation); animation=null; }
      for (const button of tabs) {
        const active=button.dataset.mapTab===tab;
        button.setAttribute("aria-pressed",String(active));
        button.style.boxShadow=active?"inset 0 -3px #e6a545":"none";
      }
      const editing=tab==="original";
      view.style.cursor=editing?"crosshair":"grab";
      pixels.putImageData(editing ? source : new ImageData(result[tab==="pivot"?"floor":tab],w,h),0,0);
      if (tab==="pivot") {
        panel ??=view.ownerDocument.createElement("canvas");
        panel.width=w;
        panel.height=h;
        panel.getContext("2d").putImageData(new ImageData(result.wall,w,h),0,0);
      }
      draw();
    }
    function update(next) {
      mask=next;
      result=reconstruct(source,mask,sampling.value,frame.rotation);
      const {left,top,right,bottom}=mask;
      const sx=frame.width/w;
      const farX=Math.max(w/2-left,right-w/2)*sx;
      const farY=Math.max(h/2-top,bottom-h/2)/scale;
      const turn=frame.rotation-door.rotation;
      const outside=farX*Math.abs(Math.cos(turn))+farY*Math.abs(Math.sin(turn))>door.width/2+1;
      canSave=!result.missing && !outside;
      outline.clear().lineStyle(2/canvas.stage.scale.x,0xffaf38)
        .drawRect((left-w/2)*sx,(top-h/2)/scale,(right-left)*sx,(bottom-top)/scale);
      const describe=i=>result.lateral[i] ? "diagonal repeat" :
        result.periods[i] ? "repeats every "+Math.round(result.periods[i]/scale)+" px" :
        "nearby floor";
      status.textContent=result.missing ? "Incomplete floor sample. Some original pixels remain. Try the other side or a smaller mask." :
        pivot && outside ? "The mask extends beyond the door ends. Trim it or choose Follow door exactly before saving." :
        "A ("+sides[0]+") · "+describe(0)+"   /   B ("+sides[1]+") · "+describe(1);
      show();
    }
    function adjust(reset=false) {
      if (!form.reportValidity()) return;
      const size=Math.max(1,Math.min(h-2,Math.round(thickness.valueAsNumber*scale)));
      const top=Math.max(1,Math.min(h-size-1,Math.round((h-size)/2+offset.valueAsNumber*scale)));
      const margin=Math.min(Math.floor((w-1)/2),Math.round(frame.padding*w/frame.width));
      update({left:reset?margin:mask.left,right:reset?w-margin:mask.right,top,bottom:top+size});
      offset.value=Number(((top+size/2-h/2)/scale).toFixed(3));
    }
    function reset() {
      thickness.value=frame.thickness;
      offset.value=0;
      tab="original";
      angle=0;
      adjust(true);
    }
    function realign() {
      customAngle.disabled=alignment.value!=="custom";
      if (!customAngle.disabled && !customAngle.reportValidity()) return;
      try {
        const next=captureFrame(door,grid,alignment.value,customAngle.valueAsNumber);
        const image=readArtwork(next);
        const prev=mask, oldW=w, oldH=h, oldFrame=frame;
        source=image;
        frame=next;
        ({width:w,height:h}=source);
        scale=h/frame.height;
        orientation=previewOrientation(w,h,frame.rotation);
        ({width:vw,height:vh,sides,sideways}=orientation);
        buffer.width=w;
        buffer.height=h;
        describeFrame();
        camera=cameraAt(width,height,zoom);
        // Retain the mask's insets from the door ends in scene pixels.
        const inset=n=>Math.round((n*oldFrame.width/oldW-oldFrame.padding+frame.padding)*w/frame.width);
        const left=clamp(inset(prev.left),w-1);
        const right=Math.max(left+1,clamp(w-inset(oldW-prev.right),w));
        const top=Math.max(1,clamp(Math.round(prev.top*h/oldH),h-2));
        const bottom=Math.max(top+1,clamp(Math.round(prev.bottom*h/oldH),h-1));
        thickness.value=Math.max(1,Math.round((bottom-top)/scale));
        offset.value=Number(((top+bottom-h)/(2*scale)).toFixed(3));
        update({left,right,top,bottom});
      } catch (error) { canSave=false; ui.notifications.error(error.message); }
    }
    alignment.addEventListener("change",realign);
    customAngle.addEventListener("change",realign);
    for (const button of tabs) button.addEventListener("click",()=>{
      tab=button.dataset.mapTab;
      show();
    });
    for (const input of [thickness,offset]) input.addEventListener("change",()=>adjust());
    sampling.addEventListener("change",()=>update(mask));
    form.querySelector("[data-map-reset]").addEventListener("click",reset);
    const rawPoint=e=>{
      const p=local(e);
      return orientation.local(camera.point(p.x,p.y));
    };
    function selection(e) {
      const p=rawPoint(e);
      // Preserve the grab offset. A click near an edge must not move it.
      if (edge) {
        const horizontal=edge==="left" || edge==="right";
        const delta=Math.round(horizontal ? p.x-anchor.x : p.y-anchor.y);
        const next=mask[edge]+delta;
        return {...mask,[edge]:edge==="left" ? clamp(next,mask.right-1) :
          edge==="right" ? Math.max(mask.left+1,Math.min(w,next)) :
          edge==="top" ? Math.max(1,Math.min(next,mask.bottom-1)) :
          Math.max(mask.top+1,Math.min(h-1,next))};
      }
      const x=v=>clamp(Math.round(v),w);
      const y=v=>Math.max(1,clamp(Math.round(v),h-1));
      return {left:x(Math.min(anchor.x,p.x)),right:x(Math.max(anchor.x,p.x)),
        top:y(Math.min(anchor.y,p.y)),bottom:y(Math.max(anchor.y,p.y))};
    }
    view.addEventListener("pointerdown",e=>{
      if (e.button>1 || pan || anchor) return;
      e.preventDefault();
      if (tab!=="original" || e.button===1 || e.shiftKey) {
        pan={start:local(e),camera};
        view.style.cursor="grabbing";
      } else {
        const p=rawPoint(e);
        edge=maskEdge(mask,p,5/camera.scale);
        if (!edge && (p.x<0 || p.x>w || p.y<0 || p.y>h)) return;
        anchor=p;
      }
      pointer=e.pointerId;
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove",e=>{
      if (pointer!==undefined && e.pointerId!==pointer) return;
      if (pan) {
        const p=local(e),c=pan.camera;
        camera=cameraAt(width,height,zoom,c.x+(pan.start.x-p.x)/c.scale,c.y+(pan.start.y-p.y)/c.scale);
        return draw();
      }
      if (anchor) return draw(selection(e));
      if (tab==="original") {
        const hit=maskEdge(mask,rawPoint(e),5/camera.scale);
        view.style.cursor=e.shiftKey ? "grab" : !hit ? "crosshair" :
          (hit==="top" || hit==="bottom")!==sideways ? "ns-resize" : "ew-resize";
      }
    });
    function cancelDrag(e) {
      if (e.pointerId!==pointer) return;
      pointer=undefined;
      anchor=pan=null;
      show();
    }
    view.addEventListener("pointercancel",cancelDrag);
    view.addEventListener("lostpointercapture",cancelDrag);
    view.addEventListener("pointerup",e=>{
      if (e.pointerId!==pointer) return;
      pointer=undefined;
      if (pan) { pan=null; return show(); }
      if (!anchor) return;
      const next=selection(e);
      const {left,right,top,bottom}=next;
      anchor=null;
      if (left===right || top===bottom) return show();
      thickness.value=Math.max(1,Math.round((bottom-top)/scale));
      offset.value=Number(((top+bottom-h)/(2*scale)).toFixed(3));
      update(next);
    });
    reset();
    if (pivot) {
      const {direction,seconds}=form.elements;
      const prior=pivot.previous;
      direction.value=String(prior?.direction??1);
      const hinge=form.elements.hinge;
      const doorType=form.elements.doorType;
      let singleHinge=prior?.hinge??"center";
      if (hinge) {
        const horizontal=Math.abs(Math.cos(door.rotation))>=Math.abs(Math.sin(door.rotation));
        const first=horizontal ? (Math.cos(door.rotation)>0?"Left edge":"Right edge")
          : (Math.sin(door.rotation)>0?"Top edge":"Bottom edge");
        const second=horizontal ? (Math.cos(door.rotation)>0?"Right edge":"Left edge")
          : (Math.sin(door.rotation)>0?"Bottom edge":"Top edge");
        hinge.options[1].textContent=first;
        hinge.options[2].textContent=second;
        hinge.value=singleHinge;
      }
      if (doorType) {
        doorType.value=Boolean(prior?.doubleDoors??prior?.capture?.doubleDoors)?"double":"single";
        const syncDoorType=()=>{
          if (!hinge) return;
          if (doorType.value==="double") {
            if (!hinge.disabled && hinge.value!=="both") singleHinge=hinge.value;
            hinge.value="both";
            hinge.disabled=true;
          } else {
            hinge.disabled=false;
            hinge.value=singleHinge;
          }
        };
        syncDoorType();
        doorType.addEventListener("change",()=>{
          syncDoorType();
          preview("open");
        });
      }
      if (hinge) hinge.addEventListener("change",()=>{
        if (!hinge.disabled) singleHinge=hinge.value;
        preview("open");
      });
      if (pivot.mode==="retract") {
        direction.options[0].textContent=slideDirection(door.rotation,1);
        direction.options[1].textContent=slideDirection(door.rotation,-1);
      } else {
        const openingSide=(sign)=>{
          const nx=-Math.sin(door.rotation)*sign, ny=Math.cos(door.rotation)*sign;
          const side=[];
          if (Math.abs(ny)>0.25) side.push(ny<0?"up":"down");
          if (Math.abs(nx)>0.25) side.push(nx<0?"left":"right");
          return "Open toward "+side.join("-");
        };
        direction.options[0].textContent=openingSide(1);
        direction.options[1].textContent=openingSide(-1);
      }
      seconds.value=String((prior?.duration??3000)/1000);
      const saved=prior?.capture;
      if (saved) {
        alignment.value=saved.alignment;
        customAngle.value=saved.customAngle;
        sampling.value=saved.sampling;
        realign();
        if (saved.width===w && saved.height===h) {
          const m=saved.mask;
          thickness.value=Math.max(1,Math.round((m.bottom-m.top)/scale));
          offset.value=Number(((m.top+m.bottom-h)/(2*scale)).toFixed(3));
          update({...m});
        }
      } else if (prior?.thickness) {
        thickness.value=prior.thickness;
        adjust();
      }
      function preview(action) {
        if (!form.reportValidity()) return;
        const end=pivot.mode==="retract" ? 1 : Number(direction.value)*Math.PI/2;
        angle=action==="open" ? end : 0;
        tab="pivot";
        show();
        if (action!=="play") return;
        const start=performance.now(),duration=seconds.valueAsNumber*1000;
        const tick=now=>{
          const t=Math.min(2.4,Math.max(0,(now-start)/duration));
          const progress=Math.min(1,t,2.4-t);
          angle=end*(1-Math.cos(Math.PI*progress))/2;
          draw();
          animation=t<2.4 ? requestAnimationFrame(tick) : null;
        };
        animation=requestAnimationFrame(tick);
      }
      for (const button of form.querySelectorAll("[data-pivot-action]"))
        button.addEventListener("click",()=>preview(button.dataset.pivotAction));
      direction.addEventListener("change",()=>preview("open"));
      readPivot=()=>{
        if (!form.reportValidity()) return null;
        if (!canSave) {
          ui.notifications.warn(status.textContent);
          return null;
        }
        return {frame,mask,source,result,direction:Number(direction.value),hinge:singleHinge,
          doubleDoors:form.elements.doorType?.value==="double",mode:pivot.mode??"pivot",
          duration:Math.round(seconds.valueAsNumber*1000),
          capture:{width:w,height:h,mask,alignment:alignment.value,customAngle:customAngle.valueAsNumber,sampling:sampling.value,
            doubleDoors:form.elements.doorType?.value==="double"}};
      };
    }
    resize();
    observer?.disconnect();
    observer=new ResizeObserver(resize);
    observer.observe(view);
  }
  function readArtwork(bounds) {
    const image=captureArtwork(bounds,null,pivot?.doorMeshes??[]);
    if (image.height<3) throw new Error("The door is too long for a usable floor sample.");
    return image.getContext("2d").getImageData(0,0,image.width,image.height);
  }
  try {
    const content=document.createElement("div");
    content.innerHTML=`<p data-map-error role="alert" hidden></p><section data-map-controls>
        <p><span data-map-size>Capturing…</span></p>
        <div class="form-group"><label>Capture alignment</label>
          <select name="alignment"><option value="auto">Automatic (±3°)</option>
          <option value="exact">Follow door exactly</option><option value="horizontal">Horizontal</option>
          <option value="vertical">Vertical</option><option value="custom">Custom angle</option></select>
          <input type="number" name="customAngle" aria-label="Custom angle in degrees clockwise from horizontal" title="Degrees clockwise from horizontal" min="-180" max="180" step="any" required disabled style="max-width:6em">
        </div>
        <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${Object.entries({original:"Original",wall:"Extracted wall",floor:"Reconstructed floor",composite:"Composite"})
          .map(([key,title])=>`<button style="flex:1" type="button" data-map-tab="${key}">${title}</button>`).join("")}</div>
        <div style="display:flex;align-items:center;gap:8px;margin:6px 0">
          <button type="button" data-zoom-factor="0.5" aria-label="Zoom out">−</button>
          <span data-map-zoom style="min-width:5em;text-align:center">100%</span>
          <button type="button" data-zoom-factor="2" aria-label="Zoom in">+</button>
          <button type="button" data-zoom-factor="0">Fit</button>
        </div>
        <div data-map-preview style="overflow:hidden;background:repeating-conic-gradient(#303238 0 25%,#44474e 0 50%) 0 0/20px 20px"></div>
        <p class="hint">Scroll to zoom. Shift-drag or middle-drag to pan. On Original, draw a mask or drag an orange edge to resize it.</p>
        <details class="ta-capture-adjustments"><summary>Capture adjustments</summary>
          <div class="form-group"><label>Thickness (scene px)</label><input required type="number" name="thickness" min="1"></div>
          <div class="form-group"><label>Offset (scene px)</label><input required type="number" name="offset" step="any"></div>
          <div class="form-group"><label>Floor source</label><select name="sampling"><option value="auto">Automatic · Meet at centre</option><option value="a">A · Above</option><option value="b">B · Below</option></select></div>
          <button type="button" data-map-reset>Reset mask</button>
        </details>
        <p data-map-status role="status" class="hint"></p>
        ${pivot ? `<fieldset><legend>${pivot.mode==="retract" ? "Retracting door" : "Door motion"}</legend>
        ${pivot.mode!=="retract" ? `<div class="form-group"><label>Door type</label>
          <select name="doorType"><option value="single">Single hinged</option><option value="double">Double hinged</option></select></div>
        <div class="form-group"><label>Pivot</label><select name="hinge">
          <option value="center">Centre</option><option value="start">First edge</option><option value="end">Second edge</option><option value="both">Both outer edges</option>
        </select></div>` : ""}
        <div class="form-group"><label>Opening direction</label>
          <select name="direction"><option value="1">${pivot.mode==="retract" ? "Forward" : "Open toward side A"}</option><option value="-1">${pivot.mode==="retract" ? "Reverse" : "Open toward side B"}</option></select>
          <input type="number" name="seconds" value="3" min="0.1" step="0.1" required style="max-width:5em" aria-label="Duration in seconds"> seconds</div>
        <div style="display:flex;gap:4px">
          <button type="button" data-pivot-action="closed">Closed</button>
          <button type="button" data-pivot-action="open">Open</button>
          <button type="button" data-pivot-action="play">Play preview</button>
        </div><p class="hint">Preview only until saved. Use the GM door control to open and close it.</p></fieldset>` : ""}</section>`;
    function render(event,app) {
      dialog=app ?? event.currentTarget;
      try {
        initialize(dialog,readArtwork(frame));
      } catch (error) {
        console.error("Trap Animator | Map capture preview",error);
        const message="Could not preview the selected door. "+error.message;
        const alert=dialog?.element?.querySelector("[data-map-error]");
        if (!alert) return ui.notifications.error(message);
        dialog.element.querySelector("[data-map-controls]").hidden=true;
        alert.textContent=message;
        alert.hidden=false;
      }
    }
    return await foundry.applications.api.DialogV2.wait({
      ...trapDialog(650),window:{title:pivot?.mode==="retract" ? "Map Capture · Retracting door" : "Map Capture · Door Functions"},modal:false,rejectClose:false,content,
      render,buttons:[
        ...(pivot ? [{action:"save",label:pivot.mode==="retract" ? "Save sliding door" : pivot.previous?"Update door function":"Save door function",callback:()=>readPivot?.()}] : []),
        ...(pivot?.previous ? [{action:"remove",label:"Remove door effect",callback:()=>"remove"}] : []),
        {action:"close",label:"Close",default:true,callback:()=>null}]
    });
  } finally {
    if (animation!=null) cancelAnimationFrame(animation);
    observer?.disconnect();
    Hooks.off("canvasTearDown",teardown);
    if (!outline.destroyed) outline.destroy();
  }
}
