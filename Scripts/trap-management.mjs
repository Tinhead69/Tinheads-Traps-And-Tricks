import { trapEntries } from "./trap-markers.mjs";
const ID = "trap-animator";
const handlers = new Map();
const movements = new Map();
const busy = new Set();
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const registerTrap = (type, handler) => handlers.set(type, handler);

export async function proposeTrap({tile, tokens = [], type, settings = {}, movement}) {
  if (!game.users.activeGM?.isSelf || tile.getFlag(ID, "disarmed")) return;
  if (type === "pit" && tile.getFlag(ID, "pitOpen")) return;
  for (const token of new Set(tokens)) {
    if (token.parent !== tile.parent) continue;
    const key = `${tile.uuid}:${token.uuid}:${type}`;
    if (busy.has(key)) continue;
    busy.add(key);
    try {
      const existing = game.messages.find(m => {
        const p = m.getFlag(ID, "proposal");
        return p?.key === key && p.state === "pending" && (p.generation ?? 0) === (tile.getFlag(ID,"disarmGeneration") ?? 0);
      });
      if (existing) continue;
      const name = type === "dart" ? "Dart Wall" : settings.spikes ? "Spiked Pit" : "Pit Trap";
      const proposal = {key, tile:tile.uuid, token:token.uuid, type, settings, name, generation:tile.getFlag(ID,"disarmGeneration") ?? 0, state:"pending"};
      const message = await CONFIG.ChatMessage.documentClass.create({
        content: card(proposal, token.name),
        whisper: game.users.filter(u => u.isGM).map(u => u.id),
        flags: {[ID]:{proposal}}
      });
      if (movement && message) movements.set(message.id, movement);
    } finally { busy.delete(key); }
  }
}
function card(p, name) {
  return `<p><strong>${escape(p.name)}</strong> — ${escape(name)}</p><p>Entered or crossed the trap area. The GM decides when to resolve it.</p>
    <button type="button" data-trap-decision="trigger">Trigger Trap</button>
    <button type="button" data-trap-decision="ignore">Ignore</button>`;
}

export async function resolveTrap(message, decision) {
  if (!game.users.activeGM?.isSelf || busy.has(message.id)) return;
  const p = message.getFlag(ID, "proposal");
  if (!p || p.state !== "pending" || !["trigger","ignore"].includes(decision)) return;
  busy.add(message.id);
  try {
    const tile = await fromUuid(p.tile);
    const token = await fromUuid(p.token);
    let status = decision === "ignore" ? "Ignored" : "Triggered";
    if (decision === "trigger") {
      if (!tile || !token || tile.parent !== token.parent) status = "Cancelled: tile or token removed";
      else if ((tile.getFlag(ID,"disarmed") || (tile.getFlag(ID,"disarmGeneration") ?? 0) !== (p.generation ?? 0))) status = "Cancelled: trap disarmed";
      else {
        // Do not await movement inside the Region event: the engine is still processing it.
        const movement = movements.get(message.id) ?? token.movement;
        await movement?.finished;
        await movement?.animation?.ended;
        await token.object?.movementAnimationPromise;
        if ((tile.getFlag(ID,"disarmed") || (tile.getFlag(ID,"disarmGeneration") ?? 0) !== (p.generation ?? 0))) status = "Cancelled: trap disarmed";
        else {
          if (tile.parent.tiles.get(tile.id) !== tile || tile.parent.tokens.get(token.id) !== token) throw new Error("The trap or token was removed.");
          if (!handlers.has(p.type)) throw new Error("Unknown trap type.");
          // Claim before effects so reloads or repeated clicks cannot repeat the volley.
          await message.update({[`flags.${ID}.proposal.state`]:"resolved", content:`<p><strong>${escape(p.name)}</strong> — ${escape(token.name)}: Triggered.</p>`});
          await handlers.get(p.type)?.({tile,tokens:[token],action:{data:p.settings}});
        }
      }
    }
    await message.update({[`flags.${ID}.proposal.state`]:"resolved",content:`<p><strong>${escape(p.name)}</strong> — ${escape(token?.name ?? "Token")}: ${escape(status)}.</p>`});
  } catch (error) {
    console.error("Trap Animator | GM decision failed",error);
    ui.notifications.error("Trap resolution failed. Check the console before triggering manually.");
  } finally {busy.delete(message.id); movements.delete(message.id);}
}
Hooks.on("renderChatMessageHTML", (message, html) => {
  if (!message.getFlag(ID,"proposal")) return;
  for (const button of html.querySelectorAll("[data-trap-decision]")) {
    button.disabled = !game.users.activeGM?.isSelf || message.getFlag(ID,"proposal").state !== "pending";
    button.addEventListener("click", async () => {
      for (const b of html.querySelectorAll("button")) b.disabled = true;
      try { await resolveTrap(message,button.dataset.trapDecision); }
      finally { for (const b of html.querySelectorAll("button")) b.disabled = !game.users.activeGM?.isSelf || message.getFlag(ID,"proposal").state !== "pending"; }
    });
  }
});
Hooks.on("deleteChatMessage", message => movements.delete(message.id));

function configurations(tile) {
  const configs = [];
  for (const region of tile.parent.regions) for (const b of region.behaviors) {
    if (b.disabled || ![tile.id,tile.uuid].includes(b.system?.tileId)) continue;
    if (b.type === `${ID}.floorPit`) configs.push({type:"pit",settings:{spikes:b.system.spikes,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility}});
    if (b.type === `${ID}.dartWall`) configs.push({type:"dart",settings:{wall:b.system.wallId ? {id:b.system.wallId.includes(".") ? b.system.wallId : tile.parent.walls.get(b.system.wallId)?.uuid} : null,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility}});
  }
  for (const a of tile.getFlag("monks-active-tiles","actions") ?? []) {
    if (a.action === `${ID}.pitTrap`) configs.push({type:"pit",settings:a.data ?? {}});
    if (a.action === `${ID}.dartWall`) configs.push({type:"dart",settings:a.data ?? {}});
  }
  return configs;
}
Hooks.on("renderTileHUD", (hud,html) => {
  const tile = hud.document;
  if (!game.user.isGM || !tile || !configurations(tile).length || html.querySelector("[data-trap-manage]")) return;
  const button = document.createElement("button");
  button.type="button"; button.className="control-icon"; button.dataset.trapManage="";
  button.title="Manage Trap"; button.setAttribute("aria-label",button.title);
  button.innerHTML='<i class="fa-solid fa-skull-crossbones" aria-hidden="true"></i>';
  button.addEventListener("click", async event => {
    event.preventDefault(); event.stopPropagation();
    await manageTrap(tile);
  });
  (html.querySelector(".col.left") ?? html).append(button);
});

async function manageTrap(tile) {
    try {
      if (!game.users.activeGM?.isSelf) return ui.notifications.warn("The active GM manages traps.");
      const disarmed = !!tile.getFlag(ID,"disarmed");
      const shown = !!tile.getFlag(ID,"revealed");
      const tokenOptions = [...tile.parent.tokens].filter(t => t.actor).map(t => `<label style="display:block"><input type="checkbox" name="affected" value="${escape(t.id)}"> ${escape(t.name)}</label>`).join("");
      const choice = await foundry.applications.api.DialogV2.wait({window:{title:"Manage Trap"},
        content:`<p>${disarmed ? "Disarmed" : "Armed"}. ${shown ? "Shown to players" : "Hidden from players"}.</p><p>Choose affected tokens for manual triggering. Each receives a GM confirmation card.</p>${tokenOptions}`,rejectClose:false,
        buttons:[{action:"trigger",label:"Trigger Manually",callback:(event,button) => ({tokens:[...button.form.querySelectorAll('input[name="affected"]:checked')].map(input => input.value)})},{action:"toggle",label:disarmed?"Rearm":"Disarm"},{action:"reset",label:"Reset Trap"},{action:"reveal",label:shown?"Hide Trap":"Show Trap"},{action:"cancel",label:"Cancel"}]});
      if (choice === "toggle") {
        if (disarmed && tile.getFlag(ID,"pitOpen")) await tile.setFlag(ID,"pitOpen",false);
        await tile.update({[`flags.${ID}.disarmed`]:!disarmed, ...(!disarmed ? {[`flags.${ID}.disarmGeneration`]:(tile.getFlag(ID,"disarmGeneration") ?? 0) + 1} : {})});
        ui.notifications.info(disarmed?"Trap rearmed.":"Trap disarmed.");
      } else if (choice === "reset") {
        await resetTrap(tile);
      } else if (choice === "reveal") {
        await tile.setFlag(ID,"revealed",!shown);
        ui.notifications.info(shown?"Trap hidden from players.":"Trap shown to players.");
      } else if (choice?.tokens) {
        if (tile.getFlag(ID,"disarmed")) return ui.notifications.warn("Rearm the trap before triggering it.");
        const tokens = choice.tokens.map(id => tile.parent.tokens.get(id)).filter(Boolean);
        if (!tokens.length) return ui.notifications.warn("Choose at least one affected token.");
        for (const config of configurations(tile)) await proposeTrap({tile,tokens,...config});
      }
    } catch(error) { console.error("Trap Animator | Manage trap failed",error); ui.notifications.error(error.message); }
}

export async function resetTrap(tile) {
  if (!game.users.activeGM?.isSelf) return;
  await tile.update({
    [`flags.${ID}.pitOpen`]:false,
    [`flags.${ID}.disarmed`]:false,
    [`flags.${ID}.disarmGeneration`]:(tile.getFlag(ID,"disarmGeneration") ?? 0) + 1
  });
  // Retire pending cards immediately, so reset really clears the encounter.
  for (const message of game.messages) {
    const p = message.getFlag(ID,"proposal");
    if (p?.tile !== tile.uuid || p.state !== "pending") continue;
    movements.delete(message.id);
    await message.update({[`flags.${ID}.proposal.state`]:"resolved",content:`<p><strong>${escape(p.name)}</strong>: Cancelled by Reset Trap.</p>`});
  }
  ui.notifications.info("Trap reset and rearmed.");
}
let mapView;
let mapMenu;
let menuAbort;
function closeMapMenu() {
  mapMenu?.remove(); mapMenu=undefined;
  menuAbort?.abort(); menuAbort=undefined;
}
function mapContextMenu(event) {
  closeMapMenu();
  if (!game.user.isGM || !canvas.ready) return;
  const point = canvas.canvasCoordinatesFromClient({x:event.clientX,y:event.clientY});
  const traps = trapEntries(canvas.scene,canvas.level).filter(entry => entry.tile.shape.testPoint(point));
  if (!traps.length) return;
  event.preventDefault(); event.stopPropagation();
  mapMenu=document.createElement("div");
  mapMenu.setAttribute("role","menu");
  Object.assign(mapMenu.style,{position:"fixed",zIndex:"100000",background:"#202020",color:"white",padding:"8px",border:"1px solid #aa8844",borderRadius:"4px",maxHeight:"80vh",overflowY:"auto",minWidth:"180px"});
  const scene=canvas.scene; const level=canvas.level;
  for (const {tile,types} of traps) {
    const label=document.createElement("div");label.textContent=tile.name || [...types].join(" / ");mapMenu.append(label);
    for (const [text,action] of [["Reset Trap",()=>resetTrap(tile)],["Manage Trap",()=>manageTrap(tile)]]) {
      const button=document.createElement("button");button.type="button";button.textContent=text;button.setAttribute("role","menuitem");
      button.disabled=!game.users.activeGM?.isSelf;
      button.addEventListener("click",async () => {
        closeMapMenu();
        if (!canvas.ready || canvas.scene !== scene || canvas.level !== level || scene.tiles.get(tile.id) !== tile) return;
        try {await action();} catch(error) {console.error("Trap Animator | Map action failed",error);ui.notifications.error(error.message);}
      });
      mapMenu.append(button);
    }
  }
  document.body.append(mapMenu);
  mapMenu.style.left=`${Math.max(0,Math.min(event.clientX,window.innerWidth-mapMenu.offsetWidth))}px`;
  mapMenu.style.top=`${Math.max(0,Math.min(event.clientY,window.innerHeight-mapMenu.offsetHeight))}px`;
  menuAbort=new AbortController();
  document.addEventListener("pointerdown",e=>{if (!mapMenu?.contains(e.target)) closeMapMenu();},{capture:true,signal:menuAbort.signal});
  document.addEventListener("keydown",e=>{if(e.key === "Escape") closeMapMenu();},{signal:menuAbort.signal});
  mapMenu.querySelector("button")?.focus();
}
Hooks.on("canvasReady",()=>{
  mapView?.removeEventListener("contextmenu",mapContextMenu,true);
  mapView=canvas.app.view;
  mapView.addEventListener("contextmenu",mapContextMenu,true);
});
Hooks.on("canvasTearDown",()=>{
  closeMapMenu();mapView?.removeEventListener("contextmenu",mapContextMenu,true);mapView=undefined;
});
Hooks.on("canvasPan",closeMapMenu);
