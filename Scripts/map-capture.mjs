import {captureArtwork} from "./tile-snapshot.mjs";
import {mountPreview,trapDialog} from "./trap-dialog.mjs";
import {reconstruct} from "./floor-reconstruction.mjs";

// Keep reconstruction in wall-local coordinates. Display the nearest
// cardinal orientation so the floor stays on the same side as on the map.
export function previewOrientation(w,h,rotation) {
  const turns=(Math.round(rotation/(Math.PI/2))+4)%4;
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

export function captureFrame(door,grid) {
  if (!Number.isFinite(grid) || grid<=0) throw new Error("The scene needs a valid grid size.");
  const thickness=Math.max(1,Math.round(grid*0.4));
  return {...door,height:4*grid+thickness,thickness};
}

export async function previewCapture(door,grid) {
  const frame=captureFrame(door,grid);
  const outline=canvas.stage.addChild(new PIXI.Graphics());
  outline.eventMode="none";
  outline.zIndex=Number.MAX_SAFE_INTEGER;
  outline.position.set(frame.x,frame.y);
  outline.rotation=frame.rotation;
  canvas.stage.sortChildren();
  let dialog,observer;
  const teardown=Hooks.on("canvasTearDown",()=>dialog?.close());
  function initialize(app,source) {
    const {width:w,height:h}=source;
    const scale=h/frame.height;
    const orientation=previewOrientation(w,h,frame.rotation);
    const {width:vw,height:vh,sides,sideways}=orientation;
    const cameraAt=(...args)=>viewport(vw,vh,...args);
    app.element.querySelector("[data-map-size]").textContent=vw+" × "+vh+" px";
    const view=mountPreview(app.element,"[data-map-preview]",w,h);
    view.style.width="100%";
    view.style.height="36vh";
    view.style.minWidth="0";
    view.style.display="block";
    const buffer=view.ownerDocument.createElement("canvas");
    buffer.width=w;
    buffer.height=h;
    const pixels=buffer.getContext("2d");
    const ctx=view.getContext("2d");
    const form=view.closest("form") ?? app.form;
    const {thickness,offset,sampling}=form.elements;
    sampling.options[1].textContent="A · "+sides[0];
    sampling.options[2].textContent="B · "+sides[1];
    thickness.max=Math.ceil((h-2)/scale);
    // Keep numeric controls usable even when an invalid entry needs resetting.
    form.noValidate=true;
    const status=form.querySelector("[data-map-status]");
    const tabs=[...form.querySelectorAll("[data-map-tab]")];
    const clamp=(v,max)=>Math.max(0,Math.min(max,v));
    let tab="original", mask, result, anchor, pan, camera, edge, pointer;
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
      for (const button of tabs) {
        const active=button.dataset.mapTab===tab;
        button.setAttribute("aria-pressed",String(active));
        button.style.boxShadow=active?"inset 0 -3px #e6a545":"none";
      }
      const editing=tab==="original";
      view.style.cursor=editing?"crosshair":"grab";
      pixels.putImageData(editing ? source : new ImageData(result[tab],w,h),0,0);
      draw();
    }
    function update(next) {
      mask=next;
      result=reconstruct(source,mask,sampling.value);
      const {left,top,right,bottom}=mask;
      const sx=frame.width/w;
      outline.clear().lineStyle(2/canvas.stage.scale.x,0xffaf38)
        .drawRect((left-w/2)*sx,(top-h/2)/scale,(right-left)*sx,(bottom-top)/scale);
      const describe=i=>result.periods[i] ? "repeats every "+Math.round(result.periods[i]/scale)+" px" :
        result.offsets[i] ? "matched strip" : "mirrored";
      status.textContent=result.missing ? "Incomplete floor sample. Some original pixels remain. Try the other side or a smaller mask." :
        "A ("+sides[0]+") · "+describe(0)+"   /   B ("+sides[1]+") · "+describe(1);
      show();
    }
    function adjust(reset=false) {
      if (!form.reportValidity()) return;
      const size=Math.max(1,Math.min(h-2,Math.round(thickness.valueAsNumber*scale)));
      const top=Math.max(1,Math.min(h-size-1,Math.round((h-size)/2+offset.valueAsNumber*scale)));
      update({left:reset?0:mask.left,right:reset?w:mask.right,top,bottom:top+size});
      offset.value=Number(((top+size/2-h/2)/scale).toFixed(3));
    }
    function reset() {
      thickness.value=frame.thickness;
      offset.value=0;
      tab="original";
      adjust(true);
    }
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
    resize();
    observer?.disconnect();
    observer=new ResizeObserver(resize);
    observer.observe(view);
  }
  try {
    const content=document.createElement("div");
    content.innerHTML=`<p data-map-error role="alert" hidden></p><section data-map-controls>
        <p>Map preview · <span data-map-size>Capturing…</span> · Preview only</p>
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
        <div class="form-group"><label>Thickness (scene px)</label><input required type="number" name="thickness" min="1"></div>
        <div class="form-group"><label>Offset (scene px)</label><input required type="number" name="offset" step="any"></div>
        <div class="form-group"><label>Floor source</label><select name="sampling"><option value="auto">Automatic · Meet at centre</option><option value="a">A · Above</option><option value="b">B · Below</option></select></div>
        <p data-map-status role="status" class="hint"></p>
        <button type="button" data-map-reset>Reset mask</button></section>`;
    function render(event,app) {
      dialog=app ?? event.currentTarget;
      try {
        const image=captureArtwork(frame);
        if (image.height<3) throw new Error("The door is too long for a usable floor sample.");
        const source=image.getContext("2d").getImageData(0,0,image.width,image.height);
        initialize(dialog,source);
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
    await foundry.applications.api.DialogV2.wait({
      ...trapDialog(650),window:{title:"Map Capture · Secret door preview"},modal:false,rejectClose:false,content,
      render,buttons:[{action:"close",label:"Close preview"}]
    });
  } finally {
    observer?.disconnect();
    Hooks.off("canvasTearDown",teardown);
    if (!outline.destroyed) outline.destroy();
  }
}
