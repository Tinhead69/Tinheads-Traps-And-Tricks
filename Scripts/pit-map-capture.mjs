import { captureArtwork } from "./tile-snapshot.mjs";
import { mountPreview, trapDialog } from "./trap-dialog.mjs";

import { PIT_MODES, pitMode, pitPanels, pitFragments } from "./pit-motion.mjs";

export function drawPitPreview(ctx, floor, hole, progress, mode="doubleX") {
  const {width,height}=floor;
  const p=Math.max(0,Math.min(1,progress));
  ctx.clearRect(0,0,width,height);
  if (hole) ctx.drawImage(hole,0,0,width,height);
  else { ctx.fillStyle="#191815"; ctx.fillRect(0,0,width,height); }
  if (pitMode(mode)==="crumble") {
    ctx.save();
    ctx.beginPath();
    for (const triangle of pitFragments(p)) {
      ctx.moveTo(triangle[0][0]*width,triangle[0][1]*height);
      for (const [u,v] of triangle.slice(1)) ctx.lineTo(u*width,v*height);
      ctx.closePath();
    }
    ctx.clip();
    ctx.drawImage(floor,0,0);
    ctx.restore();
    return;
  }
  for (const {source:s,dest:d} of pitPanels(mode,p)) {
    if (d.w<=0 || d.h<=0) continue;
    ctx.drawImage(floor,s.x*width,s.y*height,s.w*width,s.h*height,
      d.x*width,d.y*height,d.w*width,d.h*height);
  }
}

// Capture the exact tile footprint used by the trigger and any lower-floor
// cover. The preview never changes the physical pit geometry.
export async function previewPitCapture(placeable,tile,frame) {
  if (!canvas.ready || canvas.scene!==tile.parent || placeable?.document!==tile)
    throw new Error("Open the pit's scene before capturing its floor.");
  const image=captureArtwork(frame,placeable);
  const previous=tile.getFlag("trap-animator","baseSnapshot")?.motion;
  let mode=pitMode(previous);
  let hole;
  try {
    hole=await new Promise((resolve,reject)=>{
      const img=new Image();
      img.onload=()=>resolve(img);
      img.onerror=reject;
      img.src="modules/trap-animator/art/pit-depth.svg";
    });
  } catch { /* The preview can still show the opening in dark grey. */ }
  let animation;
  const stop=()=>{if (animation!=null) cancelAnimationFrame(animation); animation=null;};
  try {
    const content=document.createElement("div");
    content.innerHTML=`<p>Review the captured floor before saving. The opening follows the trap's footprint.</p>
      <label>Opening style <select data-pit-mode>
        ${Object.entries(PIT_MODES).map(([key,label])=>`<option value="${key}">${label}</option>`).join("")}
      </select></label>
      <div style="display:flex;gap:4px">
        <button type="button" data-pit-view="closed">Closed</button>
        <button type="button" data-pit-view="open">Open</button>
        <button type="button" data-pit-view="play">Play preview</button>
      </div><div data-pit-preview style="background:#303238;display:flex;justify-content:center"></div>`;
    const render=(_event,app)=>{
      const root=app.element;
      const view=mountPreview(root,"[data-pit-preview]",image.width,image.height);
      const ctx=view.getContext("2d");
      view.style.maxHeight="40vh";
      const select=root.querySelector("[data-pit-mode]");
      select.value=mode;
      const draw=p=>drawPitPreview(ctx,image,hole,p,mode);
      select.addEventListener("change",()=>{stop(); mode=pitMode(select.value); draw(0);});
      for (const button of root.querySelectorAll("[data-pit-view]")) button.addEventListener("click",()=>{
        stop();
        const action=button.dataset.pitView;
        if (action!=="play") return draw(action==="open"?1:0);
        const start=performance.now();
        const tick=now=>{
          const t=Math.min(1,(now-start)/450);
          draw((1-Math.cos(Math.PI*t))/2);
          animation=t<1?requestAnimationFrame(tick):null;
        };
        animation=requestAnimationFrame(tick);
      });
      draw(0);
    };
    const accepted=await foundry.applications.api.DialogV2.wait({
      ...trapDialog(560),window:{title:"Map Capture - Pit opening"},content,render,
      rejectClose:false,buttons:[
        {action:"save",label:"Save capture",callback:()=>true},
        {action:"cancel",label:"Cancel",default:true,callback:()=>false}
      ]
    });
    return accepted ? {image,frame,motion:mode} : null;
  } finally { stop(); }
}
