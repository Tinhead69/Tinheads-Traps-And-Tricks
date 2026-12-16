export function occupiesBarrier(token, [x0,y0,x1,y1]) {
  const {x,y} = token.getCenterPoint();
  const {width,height} = token.getSize();
  let enter = 0;
  let leave = 1;
  for (const [start,delta,min,max] of [
    [x0,x1-x0,x-width/2,x+width/2], [y0,y1-y0,y-height/2,y+height/2]
  ]) {
    if (delta === 0) {
      if (start <= min || start >= max) return false;
      continue;
    }
    const near = (min-start)/delta;
    const far = (max-start)/delta;
    enter = Math.max(enter,Math.min(near,far));
    leave = Math.min(leave,Math.max(near,far));
  }
  return enter < leave;
}

const ID="trap-animator";
const slug=value=>String(value ?? "").toLowerCase().replace(/[^a-z0-9]/g,"");
function edition(source,fallback) {
  const rules=String(source?.system?.source?.rules);
  return ["2014","2024"].includes(rules) ? rules : fallback;
}

export function worldRules() {
  try {
    const version=game.settings.get("dnd5e","rulesVersion");
    if (["modern","2024"].includes(version)) return "2024";
  } catch {} // Older system versions have no rules setting.
  return "2014";
}

export function diveDistance(actor,dive,rules,ownTurn,allowBoost=true) {
  const speed=Number(actor.system.attributes?.movement?.walk ?? 0);
  if (!(speed>0) || dive.mode==="none") return 0;
  if (dive.mode==="fixed") return dive.feet;
  if (dive.mode==="half") return Math.floor(speed/2);
  const items=Array.from(actor.items ?? []);
  const has=(item,id)=>[item.system?.identifier,item.name].some(v=>slug(v)===id);
  const thief=items.find(i=>has(i,"secondstorywork"));
  const abilities=actor.system.abilities;
  const dex=thief && edition(thief,rules)==="2024" ? abilities.dex?.value : 0;
  let distance=Math.max(abilities.str?.value || 0,dex || 0)/2;
  const boots=items.find(i=>has(i,"bootsofstridingandspringing") && i.system.equipped && i.system.attuned);
  const effects=Array.from(actor.appliedEffects ?? actor.effects ?? []).filter(e=>!e.disabled && !e.isSuppressed);
  const jump=effects.find(e=>slug(e.name)==="jump" || has(e.sourceItem ?? {},"jump"));
  const source=jump?.sourceItem ?? items.find(i=>i.uuid===jump?.origin);
  const legacyJump=jump && edition(source,rules)==="2014";
  const legacyBoots=boots && edition(boots,rules)==="2014";
  if (legacyJump) distance*=3;
  if (legacyBoots) distance*=3;
  if (ownTurn && effects.some(e=>slug(e.name).startsWith("stepofthewind"))) distance*=2;
  distance=Math.min(distance,speed);
  if (allowBoost && ownTurn && speed>=10 && ((jump && !legacyJump) || (boots && !legacyBoots))) distance=Math.max(distance,30);
  return Math.floor(Math.max(dive.minimum ? 5 : 0,distance));
}

function turnInfo(token) {
  const c=game.combat;
  if (!c?.started || c.scene?.id!==token.parent.id) return {};
  const index=c.turns.findIndex(t=>t.tokenId===token.id);
  if (index<0) return {};
  return {ownTurn:index===c.turn,stamp:c.id+"."+token.id+"."+(c.round-(c.turn<index?1:0))};
}

export function offerDive(token,dive) {
  const actor=token?.actor;
  if (!actor || !dive || dive.mode==="none") return;
  const {stamp,ownTurn}=turnInfo(token);
  const rules=worldRules();
  if (["incapacitated","paralyzed","petrified","stunned","unconscious","dead","grappled","restrained","reaction","reaction-used"]
    .some(s=>actor.statuses?.has(s)) || (stamp && token.getFlag(ID,"reactionTurn")===stamp)
    || globalThis.MidiQOL?.hasUsedReaction?.(actor)===true) return {status:"Reaction unavailable"};
  const feet=diveDistance(actor,dive,rules,ownTurn);
  const grid=token.parent.grid;
  if (!feet || !grid.isSquare || feet<cellFeet(grid)) return {status:"No grid move"};
  const owners=Array.from(game.users).filter(u=>u.active && !u.isGM && actor.testUserPermission(u,"OWNER"));
  const user=owners.find(u=>u.character?.id===actor.id) ?? owners[0] ?? game.users.activeGM;
  const normal=ownTurn ? diveDistance(actor,dive,rules,true,false) : feet;
  return {status:"Pending",user:user.id,feet,normal,rules,x:token.x,y:token.y,stamp:stamp ?? null};
}

function cellFeet(grid) {
  return grid.distance * (/^(m|metres?|meters?)$/i.test(grid.units?.trim()) ? 5/1.524 : 1);
}
const level=t=>t.level?.id ?? t.level ?? t._source?.level;
export function legalLanding(token,dive,feet,point) {
  const scene=token.parent, grid=scene.grid, size=grid.size;
  if (!token.object || canvas.scene?.id!==scene.id || !grid.isSquare || (level(token) && level(token)!==canvas.level?.id)) return false;
  const origin=token.getCenterPoint(), {width,height}=token.getSize();
  const {x,y}=point;
  const dx=(x-origin.x)/size,dy=(y-origin.y)/size;
  if (!Number.isInteger(dx) || !Number.isInteger(dy) || (!dx && !dy)) return false;
  const rect=canvas.dimensions.sceneRect;
  if (x-width/2<rect.x || y-height/2<rect.y || x+width/2>rect.x+rect.width || y+height/2>rect.y+rect.height) return false;
  const distance=grid.measurePath([origin,{x,y}]).distance*cellFeet(grid)/grid.distance;
  if (!(distance<=feet+1e-6) || occupiesBarrier({getCenterPoint:()=>point,getSize:()=>({width,height})},String(dive.barrier).split(",").map(Number))) return false;
  for (const other of scene.tokens) {
    if (other.id===token.id || level(token)!==level(other) || other.elevation!==token.elevation) continue;
    const center=other.getCenterPoint(), bounds=other.getSize();
    if (Math.abs(x-center.x)<(width+bounds.width)/2 && Math.abs(y-center.y)<(height+bounds.height)/2) return false;
  }
  return !token.object.checkCollision({x,y},{origin,type:"move",mode:"any"});
}

export async function resolveDive(token,dive,offer,point) {
  if (!point) return "Stayed";
  const live=offerDive(token,dive);
  if (live?.status!=="Pending" || live.stamp!==offer.stamp || token.x!==offer.x || token.y!==offer.y ||
      !legalLanding(token,dive,Math.min(live.feet,offer.feet),point)) return "Move unavailable";
  const origin=token.getCenterPoint();
  const update={x:token.x+point.x-origin.x,y:token.y+point.y-origin.y};
  // Animated coordinates may lag the document. Use Foundry's completion result.
  const completed=await token.move(update);
  await token.object?.movementAnimationPromise;
  if (!completed) return "Move blocked";
  if (live.stamp) {
    await token.setFlag(ID,"reactionTurn",live.stamp);
    try { await globalThis.MidiQOL?.setReactionUsed?.(token.actor); }
    catch (e) { console.warn("Trap Animator | Midi-QOL reaction tracking failed",e); }
  }
  return "Moved";
}

export function chooseLanding(token,dive,feet,card,pending) {
  const grid=token.parent.grid, size=grid.size, origin=token.getCenterPoint();
  const rect=canvas.dimensions.sceneRect, points=[];
  const n=Math.floor(feet/cellFeet(grid));
  for (let i=Math.max(-n,Math.ceil((rect.x-origin.x)/size));i<=Math.min(n,(rect.x+rect.width-origin.x)/size);i++) {
    for (let j=Math.max(-n,Math.ceil((rect.y-origin.y)/size));j<=Math.min(n,(rect.y+rect.height-origin.y)/size);j++) {
      const point={x:origin.x+i*size,y:origin.y+j*size};
      if (legalLanding(token,dive,feet,point)) points.push(point);
    }
  }
  if (!points.length) {
    ui.notifications.warn("No available landing squares on this view. You can pass from the chat card.");
    return;
  }
  ui.notifications.info("Click a highlighted landing position. Escape cancels selection.");
  const layer=new PIXI.Graphics();
  layer.eventMode="static";
  layer.cursor="crosshair";
  layer.hitArea=canvas.dimensions.rect;
  layer.zIndex=Number.MAX_SAFE_INTEGER;
  layer.beginFill(0x39d8ac,0.36);
  for (const p of points) layer.drawRect(p.x-size*.46,p.y-size*.46,size*.92,size*.92);
  layer.endFill();
  canvas.stage.addChild(layer);
  canvas.stage.sortChildren();
  return new Promise(resolve=>{
    const finish=value=>{
      window.removeEventListener("keydown",key,true);
      for (const [event,id] of listeners) Hooks.off(event,id);
      if (!layer.destroyed) layer.destroy();
      resolve(value);
    };
    const key=e=>{if (e.key==="Escape") finish();};
    const listeners=["canvasTearDown","updateChatMessage","deleteChatMessage"].map(event=>[event,Hooks.on(event,doc=>{
      if (event==="canvasTearDown" || (doc.id===card.id && (event==="deleteChatMessage" || !pending()))) finish();
    })]);
    window.addEventListener("keydown",key,true);
    layer.on("pointerdown",event=>{
      event.stopPropagation();
      if (event.button!==0) return;
      const p=event.getLocalPosition(canvas.stage);
      const target=points.find(q=>Math.abs(q.x-p.x)<size/2 && Math.abs(q.y-p.y)<size/2);
      if (target) finish(target);
    });
  });
}
