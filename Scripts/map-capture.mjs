import {captureArtwork} from "./tile-snapshot.mjs";
import {mountPreview,trapDialog} from "./trap-dialog.mjs";
import {reconstruct} from "./floor-reconstruction.mjs";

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
  let dialog;
  const teardown=Hooks.on("canvasTearDown",()=>dialog?.close());
  function initialize(app,source) {
    const {width:w,height:h}=source;
    const scale=h/frame.height;
    app.element.querySelector("[data-map-size]").textContent=w+" × "+h+" px";
    const view=mountPreview(app.element,"[data-map-preview]",w,h);
    const ctx=view.getContext("2d");
    const form=view.closest("form") ?? app.form;
    const {thickness,offset,sampling}=form.elements;
    thickness.max=Math.ceil((h-2)/scale);
    // Keep numeric controls usable even when an invalid entry needs resetting.
    form.noValidate=true;
    const status=form.querySelector("[data-map-status]");
    const tabs=[...form.querySelectorAll("[data-map-tab]")];
    const clamp=(v,max)=>Math.max(0,Math.min(max,v));
    let tab="original", mask, result, anchor;
    function show() {
      for (const button of tabs) {
        const active=button.dataset.mapTab===tab;
        button.setAttribute("aria-pressed",String(active));
        button.style.boxShadow=active?"inset 0 -3px #e6a545":"none";
      }
      const editing=tab==="original";
      view.style.cursor=editing?"crosshair":"default";
      ctx.putImageData(editing ? source : new ImageData(result[tab],w,h),0,0);
      if (editing) {
        const {left,top,right,bottom}=mask;
        ctx.lineWidth=Math.max(1,2*w/(view.clientWidth||w));
        ctx.strokeStyle="#ffaf38";
        ctx.strokeRect(left,top,right-left,bottom-top);
      }
    }
    function update(next) {
      mask=next;
      result=reconstruct(source,mask,sampling.value);
      const {left,top,right,bottom}=mask;
      const sx=frame.width/w;
      outline.clear().lineStyle(2/canvas.stage.scale.x,0xffaf38)
        .drawRect((left-w/2)*sx,(top-h/2)/scale,(right-left)*sx,(bottom-top)/scale);
      const describe=d=>d ? "matched strip at "+Math.round(d/scale)+" px" : "mirrored";
      status.textContent=result.missing ? "Incomplete floor sample. Some original pixels remain. Try the other side or a smaller mask." :
        "A (above) · "+describe(result.offsets[0])+"   /   B (below) · "+describe(result.offsets[1]);
      show();
    }
    function adjust(reset=false) {
      if (!form.reportValidity()) return;
      const size=Math.max(1,Math.min(h-2,Math.round(thickness.valueAsNumber*scale)));
      const top=Math.max(1,Math.min(h-size-1,Math.round((h-size)/2+offset.valueAsNumber*scale)));
      update({left:reset?0:mask.left,right:reset?w:mask.right,top,bottom:top+size});
      offset.value=Math.round((top+size/2-h/2)/scale);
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
    const point=e=>{
      const r=view.getBoundingClientRect();
      return {x:clamp(Math.round((e.clientX-r.left)*w/r.width),w),
        y:Math.max(1,clamp(Math.round((e.clientY-r.top)*h/r.height),h-1))};
    };
    view.addEventListener("pointerdown",e=>{
      if (tab!=="original" || e.button!==0) return;
      anchor=point(e);
      view.setPointerCapture(e.pointerId);
    });
    view.addEventListener("pointermove",e=>{
      if (!anchor) return;
      const p=point(e);
      ctx.putImageData(source,0,0);
      ctx.strokeRect(anchor.x,anchor.y,p.x-anchor.x,p.y-anchor.y);
    });
    view.addEventListener("pointercancel",()=>{anchor=null;show();});
    view.addEventListener("pointerup",e=>{
      if (!anchor) return;
      const p=point(e), start=anchor;
      anchor=null;
      if (p.x===start.x || p.y===start.y) return show();
      const top=Math.min(start.y,p.y),bottom=Math.max(start.y,p.y);
      thickness.value=Math.max(1,Math.round((bottom-top)/scale));
      offset.value=Math.round((top+bottom-h)/(2*scale));
      update({left:Math.min(start.x,p.x),right:Math.max(start.x,p.x),top,bottom});
    });
    reset();
  }
  try {
    const content=document.createElement("div");
    content.innerHTML=`<p data-map-error role="alert" hidden></p><section data-map-controls>
        <p>Door aligned horizontally · <span data-map-size>Capturing…</span> · Preview only</p>
        <div style="display:flex;gap:4px;flex-wrap:wrap">
        ${Object.entries({original:"Original",wall:"Extracted wall",floor:"Reconstructed floor",composite:"Composite"})
          .map(([key,title])=>`<button style="flex:1" type="button" data-map-tab="${key}">${title}</button>`).join("")}</div>
        <div data-map-preview style="display:grid;place-items:center;background:repeating-conic-gradient(#303238 0 25%,#44474e 0 50%) 0 0/20px 20px"></div>
        <p class="hint">Drag a rectangle on Original to isolate the wall. Include its shadow if you want it removed from the floor.</p>
        <div class="form-group"><label>Thickness (scene px)</label><input required type="number" name="thickness" min="1"></div>
        <div class="form-group"><label>Offset (scene px)</label><input required type="number" name="offset" step="1"></div>
        <div class="form-group"><label>Floor source</label><select name="sampling"><option value="auto">Automatic</option><option value="a">A · Above</option><option value="b">B · Below</option></select></div>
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
    Hooks.off("canvasTearDown",teardown);
    if (!outline.destroyed) outline.destroy();
  }
}
