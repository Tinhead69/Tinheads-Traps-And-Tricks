import { trapDialog } from "./trap-dialog.mjs";

const ID="trap-animator";
const escape=s=>String(s).replaceAll("&","&amp;").replaceAll("<","&lt;").replaceAll(">","&gt;").replaceAll('"',"&quot;");
const transfers=new Set();

export function parseLanding(value) {
  if (!value) return null;
  let p;
  try { p=typeof value==="string" ? JSON.parse(value) : value; } catch { /* invalid */ }
  if (!p || typeof p.sceneId!=="string" || !p.sceneId || !Number.isFinite(p.x)
    || !Number.isFinite(p.y) || !(p.levelId===null || typeof p.levelId==="string"))
    throw new Error("Choose a valid custom landing.");
  return {sceneId:p.sceneId,levelId:p.levelId,x:p.x,y:p.y};
}

export function landingTarget(value, scenes=game.scenes) {
  const p=parseLanding(value);
  if (!p) throw new Error("Choose a custom landing first.");
  const scene=scenes.get(p.sceneId);
  const level=p?.levelId ? scene?.levels.get(p.levelId) : null;
  if (!scene || (p.levelId && !level)) throw new Error("The landing scene or level no longer exists.");
  const rect=scene.dimensions?.sceneRect ?? scene.getDimensions?.().sceneRect;
  if (!rect || !rect.contains(p.x,p.y)) throw new Error("The landing point is outside the scene.");
  const elevation=level?.elevation.base ?? 0;
  if (!Number.isFinite(elevation)) throw new Error("The landing level has no valid elevation.");
  return {...p,scene,level,elevation};
}

export function landingSummary(scene,level,point) {
  return "<p>Confirm this pit landing?</p><p><strong>Scene</strong> "+escape(scene.name)
    +"<br><strong>Level</strong> "+escape(level?.name ?? "Scene floor")
    +"<br><strong>Coordinates</strong> "+point.x+", "+point.y
    +"<br><strong>Elevation</strong> "+(level?.elevation.base ?? 0)+"</p>";
}

async function confirmLandingPoint(scene,level,point) {
  let marker;
  try {
    marker=canvas.stage.addChild(new PIXI.Graphics());
    marker.eventMode="none";
    marker.zIndex=Number.MAX_SAFE_INTEGER;
    const scale=canvas.stage.scale.x || 1, r=12/scale;
    marker.lineStyle(2/scale,0xffaf38,1).drawCircle(point.x,point.y,r)
      .moveTo(point.x-r*1.5,point.y).lineTo(point.x+r*1.5,point.y)
      .moveTo(point.x,point.y-r*1.5).lineTo(point.x,point.y+r*1.5);
    canvas.stage.sortChildren();
    return await foundry.applications.api.DialogV2.wait({
      ...trapDialog(380),window:{title:"Confirm pit landing"},modal:false,rejectClose:false,
      content:landingSummary(scene,level,point),buttons:[
        {action:"confirm",label:"Confirm location",callback:()=>true},
        {action:"again",label:"Choose again",default:true,callback:()=>false}
      ]
    });
  } finally { if (marker && !marker.destroyed) marker.destroy(); }
}

// View changes affect only the GM. The original view is restored on cancel or save.
export async function pickPitLanding(previous="") {
  if (!game.user.isGM || !canvas.ready) return null;
  const origin=canvas.scene, originLevel=canvas.level?.id;
  const initial=parseLanding(previous) ?? {sceneId:origin.id,levelId:originLevel??null};
  let chosen=null, detach=()=>{}, busy=false, closing=false;
  const scenes=[...game.scenes].sort((a,b)=>a.name.localeCompare(b.name));
  const content=`<p>Choose a scene and level, then click the landing point on the map. Right-drag and scroll to navigate. Escape cancels.</p>
    <div class="form-group"><label>Scene</label><select name="landingScene">${scenes.map(s=>`<option value="${escape(s.id)}">${escape(s.name)}</option>`).join("")}</select></div>
    <div class="form-group"><label>Level</label><select name="landingLevel"></select></div>
    <button type="button" data-pick-landing>Choose on map</button><p data-landing-status></p>`;
  try {
    await foundry.applications.api.DialogV2.wait({
      ...trapDialog(460),window:{title:"Custom pit landing"},modal:false,rejectClose:false,content,
      render:(_event,app)=>{
        const root=app.element, sceneInput=root.querySelector('[name="landingScene"]');
        const levelInput=root.querySelector('[name="landingLevel"]'), status=root.querySelector("[data-landing-status]");
        const button=root.querySelector("[data-pick-landing]");
        sceneInput.value=initial.sceneId;
        const levels=()=>{
          const scene=game.scenes.get(sceneInput.value);
          levelInput.replaceChildren(...[...(scene?.levels??[])].map(l=>new Option(l.name,l.id)));
          if (!levelInput.options.length) levelInput.add(new Option("Scene floor",""));
          if (sceneInput.value===initial.sceneId && initial.levelId) levelInput.value=initial.levelId;
        };
        levels();
        sceneInput.addEventListener("change",levels);
        button.addEventListener("click",async()=>{
          if (busy || closing) return;
          busy=true; button.disabled=true; detach();
          try {
            const scene=game.scenes.get(sceneInput.value), level=levelInput.value || undefined;
            if (!scene || (level && !scene.levels.get(level))) throw new Error("Choose an available scene and level.");
            await scene.view({level});
            if (closing) return;
            if (!canvas.ready || canvas.scene!==scene || (level && canvas.level?.id!==level))
              throw new Error("The selected scene or level did not open.");
            const view=canvas.app.view;
            const arm=()=>{
              const down=async e=>{
                if (e.button!==0 || e.pointerType==="touch" && !e.isPrimary) return;
                const raw=canvas.canvasCoordinatesFromClient({x:e.clientX,y:e.clientY});
                const point={x:Math.round(raw.x),y:Math.round(raw.y)};
                if (!scene.dimensions?.sceneRect?.contains(point.x,point.y)) return;
                e.preventDefault(); e.stopImmediatePropagation();
                detach(); busy=true;
                try {
                  const confirmed=await confirmLandingPoint(scene,scene.levels.get(level),point);
                  if (closing) return;
                  if (canvas.scene!==scene || (level && canvas.level?.id!==level))
                    throw new Error("The viewed scene or level changed. Choose the landing again.");
                  if (confirmed) {
                    chosen={sceneId:scene.id,levelId:level??canvas.level?.id??null,...point};
                    await app.close();
                    return;
                  }
                  status.textContent="Click another landing point on the map.";
                  arm();
                } catch(error) {
                  status.textContent=error.message;
                  button.disabled=false; busy=false;
                  await app.maximize();
                }
              };
              const key=e=>{if(e.key==="Escape"){e.preventDefault();e.stopImmediatePropagation();detach();void app.close();}};
              view.addEventListener("pointerdown",down,true);
              window.addEventListener("keydown",key,true);
              const teardown=Hooks.on("canvasTearDown",()=>{detach(); if (!closing) void app.render(true);});
              detach=()=>{
                view.removeEventListener("pointerdown",down,true);
                window.removeEventListener("keydown",key,true);
                Hooks.off("canvasTearDown",teardown);
                detach=()=>{}; busy=false;
              };
            };
            arm();
            status.textContent="Click the landing point on the map.";
            await app.minimize();
          } catch (error) {
            detach(); status.textContent=error.message; button.disabled=false; busy=false;
          }
        });
      },
      buttons:[{action:"cancel",label:"Cancel",default:true,callback:()=>null}]
    });
  } finally {
    closing=true; detach();
    if (game.scenes.get(origin.id) && (canvas.scene!==origin || canvas.level?.id!==originLevel))
      await origin.view({level:originLevel});
  }
  return chosen ? JSON.stringify(chosen) : null;
}

export function landingPosition(token,target) {
  const size=target.scene.grid.size;
  return {x:target.x-token.width*size/2,y:target.y-token.height*size/2,elevation:target.elevation};
}

export async function transferToLanding(token,value) {
  if (!game.users.activeGM?.isSelf) throw new Error("Only the active GM can move a pit victim.");
  if (!token?.parent?.tokens?.has(token.id)) throw new Error("The source token no longer exists.");
  if (transfers.has(token.uuid)) throw new Error("This token is already being transferred.");
  const target=landingTarget(value);
  const source=token.parent;
  if (source!==target.scene && [...(game.combats??[])].some(c=>[...c.combatants].some(b=>
    b.tokenId===token.id && (b.sceneId??c.scene?.id)===source.id)))
    throw new Error("Remove the token from combat before transferring it.");
  const position=landingPosition(token,target);
  const level=target.levelId ? {level:target.levelId} : {};
  const rect=target.scene.dimensions.sceneRect;
  if (!rect.contains(position.x,position.y)
    || !rect.contains(position.x+token.width*target.scene.grid.size-0.01,position.y+token.height*target.scene.grid.size-0.01))
    throw new Error("The whole token must fit inside the destination scene.");
  transfers.add(token.uuid);
  try {
    if (source===target.scene) {
      // Foundry v14 uses a movement action and a level waypoint for teleportation.
      const actions=globalThis.CONFIG?.Token?.movement?.actions ?? {};
      const action=actions.teleport?.teleport ? "teleport"
        : Object.keys(actions).find(key=>actions[key]?.teleport === true);
      if (!action || typeof token.move!=="function")
        throw new Error("Foundry's teleport movement action is unavailable.");
      const completed=await token.move({...position,...level,action},{animate:false,showRuler:false,
        constrainOptions:{ignoreWalls:true,ignoreCost:true}});
      if (!completed) throw new Error("Foundry stopped the pit teleport even with walls and movement costs ignored. Check the token and scene.");
      if (Math.abs(token.x-position.x)>1 || Math.abs(token.y-position.y)>1
        || token.elevation!==position.elevation || (target.levelId && token.level!==target.levelId))
        throw new Error("The token did not reach the selected landing. Check its position.");
      return token;
    }
    // Preserve the token's actor link and synthetic actor delta. Use a new ID
    // in the destination, and only remove the source after creation succeeds.
    const data=token.toObject();
    delete data._id;
    delete data._movementHistory;
    delete data._regions;
    Object.assign(data,position,level);
    const [copy]=await target.scene.createEmbeddedDocuments("Token",[data],{keepId:false});
    if (!copy) throw new Error("The destination token could not be created.");
    try {
      if (copy.actorId!==token.actorId || copy.actorLink!==token.actorLink || (token.actor && !copy.actor))
        throw new Error("The destination actor link could not be verified.");
      if (source.tokens.get(token.id)!==token) throw new Error("The source token changed during transfer.");
      await token.delete();
      if (source.tokens.has(token.id)) throw new Error("The source token could not be removed.");
    } catch (error) {
      if (source.tokens.has(token.id)) {
        try { await copy.delete(); }
        catch { throw new Error("Both tokens may exist. Check both scenes before continuing."); }
        throw error;
      }
    }
    return copy;
  } finally { transfers.delete(token.uuid); }
}


// Recheck the trap after a potentially delayed saving throw.
export async function movePitLanding(token, value, tileUuid, epoch) {
  const tile=tileUuid ? await fromUuid(tileUuid) : null;
  if (!tile || token?.parent!==tile.parent || !tile.getFlag(ID,"triggered")
    || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==epoch)
    throw new Error("The pit was reset or the token is no longer in its scene.");
  return transferToLanding(token,value);
}
