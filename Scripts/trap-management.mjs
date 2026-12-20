import { transferToLanding, landingTarget } from "./pit-landing.mjs";
import { trapDialog } from "./trap-dialog.mjs";
import { cancelWallSaves, announceTrap, cancelCoverSaves, cancelSave, endAnnouncement } from "./trap-chat.mjs";
import { removeUnusedSpell } from "./trap-maintenance.mjs";
import { fallPreview, restoreCover, validateCover } from "./pit-cover.mjs";
import { requestCheck, registerCheckOutcome } from "./trap-checks.mjs";
import { pitSettings, pitEffects, trapCard } from "./trap-cards.mjs";
import { trapEntries } from "./trap-markers.mjs";
import { requiresGroundContact } from "./trap-settings.mjs";
import { drawTrapArea, placeSpellArea } from "./trap-creation.mjs";
import { configureSpellTrap, privateSpellEntry, removeLegacySpellRegion, spellEffectGeometry, spellTrapPayload, storePrivateSpell, updateSpellBehavior } from "./spell-trap.mjs";
import { SLIDING_WALL, openSlidingWall, slidingWallIsClosed } from "./sliding-wall.mjs";
import { SUMMONING_TRAP, configureSummoningTrap, resetSummoningTrap, summoningSettings, summoningState } from "./summoning-trap.mjs";
import { canPlayFreeJB2a, publishTrapAnimation, trapJB2aVideo } from "./trap-effects.mjs";
const ID = "trap-animator";
const handlers = new Map();
const movements = new Map();
const busy = new Set();
const changing = new Set();

function unavailable(tile) {
  return changing.has(tile.uuid) || tile.getFlag(ID,"triggered") || tile.getFlag(ID,"disarmed");
}

function stale(tile, proposal) {
  return unavailable(tile) || (tile.getFlag(ID,"disarmGeneration") ?? 0) !== (proposal.generation ?? 0);
}

async function retireCards(tile, reason, except, messages=game.messages) {
  for (const message of messages) {
    const p = message.getFlag(ID,"proposal");
    if (message.id === except || !message.author?.isGM || p?.tile !== tile.uuid || p.state !== "pending") continue;
    movements.delete(message.id);
    await updateTrapCard(message, `<p><strong>${escape(p.name)}</strong> — ${reason}.</p>`)
      .catch(error => console.warn("Trap Animator | Could not retire confirmation",error));
  }
}
const issuedProposals = new Set();
const escape = value => String(value ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
export const registerTrap = (type, handler) => handlers.set(type, handler);
const isGMMessage = message => message.author?.isGM === true && issuedProposals.has(message.id);

Hooks.on("createChatMessage", (message, _options, userId) => {
  if (message.getFlag(ID,"proposal") && message.author?.id === userId && game.users.get(userId)?.isGM) {
    issuedProposals.add(message.id);
  }
});

export async function proposeTrap({tile, tokens = [], type, settings = {}, movement, manual = false, targetMode, confirmed = false}) {
  if (!game.users.activeGM?.isSelf || unavailable(tile)) return;
  if (type === "pit" && tile.getFlag(ID, "pitOpen")) return;
  if (type === "pit" && settings.pitLanding) {
    try { landingTarget(settings.pitLanding); }
    catch(error) { return ui.notifications.warn(error.message); }
  }
  if (type === "pit" && settings.pitCover) {
    try {
      validateCover(tile,settings.pitCover);
      settings = {...settings,spikes:false,fall:fallPreview(tile.parent,tile.getFlag(ID,"baseSnapshot").levelId,tile.elevation,tile.shape.center)};
    } catch (error) { return ui.notifications.warn(error.message); }
  }
  if (type === "slidingWall" && slidingWallIsClosed(tile)) return;
  if (type === "summoningTrap" && ![undefined,"ready"].includes(summoningState(tile))) return;
  const generation = tile.getFlag(ID,"disarmGeneration") ?? 0;
  const spellArea = type === "spell" && settings.area;
  const noActor = manual && targetMode === "none";
  if (!noActor && type === "spell" && !spellArea && tokens.length !== 1) {
    return ui.notifications.warn("A creature-targeted spell glyph needs exactly one target token.");
  }
  const sharedTrap = spellArea || ["slidingWall","swingingBlade","wallPress","fallingCeiling","summoningTrap"].includes(type);
  const candidates = noActor || (manual && !tokens.length && (sharedTrap || type === "poisonGas")) ? [null] : new Set(tokens);
  for (const token of candidates) {
    if (stale(tile,{generation})) return;
    if (token && token.parent !== tile.parent) continue;
    if (!manual && requiresGroundContact(type, settings.activationMethod) && token.elevation !== tile.elevation) continue;
    const kind = type === "spell" ? settings.behaviorUuid : type;
    const areaTrap = type === "poisonGas" || sharedTrap;
    const key = noActor ? `${tile.uuid}:none:${kind}` : areaTrap ? `${tile.uuid}:${kind}` : `${tile.uuid}:${token.uuid}:${kind}`;
    if (busy.has(key)) continue;
    busy.add(key);
    try {
      const existing = game.messages.find(m => {
        const p = m.getFlag(ID, "proposal");
        return isGMMessage(m) && p?.key === key && p.state === "pending" && (p.generation ?? 0) === (tile.getFlag(ID,"disarmGeneration") ?? 0);
      });
      if (existing && !confirmed) continue;
      const name = type === "wallPress" ? "Wall Press" : type === "fallingCeiling" ? "Falling Ceiling" : type === "summoningTrap" ? "Summoning Trap" : type === "swingingBlade" ? "Swinging Blade" : type === "slidingWall" ? "Sliding Wall" : type === "spell" ? settings.spellName : type === "poisonGas" ? "Poison Gas" : type === "dart" ? "Dart Wall" : settings.spikes ? "Spiked Pit" : "Pit Trap";
      const proposal = {key, noActor, tile:tile.uuid, token:token?.uuid ?? null, type, settings, name, generation, state:"pending"};
      const message = await CONFIG.ChatMessage.documentClass.create({
        content: confirmed ? trapCard(name,"<p>Activating…</p>") : card(proposal, noActor ? "No actor" : token?.name ?? "Manual activation"),
        whisper: game.users.filter(u => u.isGM).map(u => u.id),
        flags: {[ID]:{proposal}}
      });
      if (message && stale(tile,proposal)) {
        await updateTrapCard(message,"<p>Cancelled. Trap state changed.</p>");
        return;
      }
      if (confirmed && message) return resolveTrap(message,"trigger");
      if (movement && message) movements.set(message.id, movement);
    } finally { busy.delete(key); }
  }
}
function card(p, name) {
  const description = p.type==="pit" && p.settings.pitCover ? pitEffects(p.settings).summary
    : p.noActor ? "Activate the trap without targeting creatures or requesting saves."
    : p.type === "pit" ? pitEffects(p.settings).summary
    : p.type === "poisonGas"
    ? "Triggering releases gas into the entire region. Every token inside can be affected."
    : p.type === "wallPress" ? "Both walls close on all creatures inside the region."
    : p.type === "fallingCeiling" ? "The ceiling drops on all creatures inside the region."
    : p.type === "swingingBlade" ? "Triggering sweeps the blade across the region and affects creatures inside."
    : p.type === "summoningTrap" ? "Triggering summons creatures into the configured spawn area."
    : p.type === "spell" && p.settings.area ? "Triggering affects tokens inside the spell’s effect area."
    : "Entered or crossed the trap area. The GM decides when to resolve it.";
  return trapCard(p.name,`<p><strong>${escape(name)}</strong></p><p>${description}</p>`,`
    <button type="button" data-trap-decision="trigger">Trigger Trap</button>
    <button type="button" data-trap-decision="ignore">Ignore</button>`);
}

async function updateTrapCard(message, content) {
  if (!game.messages.has(message.id)) return;
  try {
    await message.update({[`flags.${ID}.proposal.state`]:"resolved",content});
  } catch (error) {
    if (game.messages.has(message.id)) throw error;
  }
}

export async function resolveTrap(message, decision) {
  if (!game.users.activeGM?.isSelf || game.messages.get(message.id) !== message
    || !isGMMessage(message) || busy.has(message.id)) return;
  const p = message.getFlag(ID, "proposal");
  if (!p || p.state !== "pending" || !["trigger","ignore"].includes(decision)) return;
  busy.add(message.id);
  let claimed;
  try {
    const tile = await fromUuid(p.tile);
    const token = p.token ? await fromUuid(p.token) : null;
    const sourceRequired = !p.noActor && (p.type !== "poisonGas" || !!p.token) && !["slidingWall","swingingBlade","wallPress","fallingCeiling","summoningTrap"].includes(p.type) && !(p.type === "spell" && p.settings.area);
    const sourceName = p.noActor ? "No actor" : token?.name ?? "Manual activation";
    let pit;
    const resultCard = (status, buttons="") => trapCard(p.name,
      `<p><strong>${escape(sourceName)}</strong> · ${escape(status)}</p>${pit ? "<p>"+pit.summary+"</p>" : ""}`,buttons);
    let status = decision === "ignore" ? "Ignored" : "Triggered";
    if (decision === "trigger") {
      if (!tile || (sourceRequired && tile.parent !== token?.parent)) status = "Cancelled: tile or token removed";
      else if (stale(tile,p)) status = "Cancelled: trap already triggered, disarmed or reset";
      else {
        // Do not await movement inside the Region event: the engine is still processing it.
        const movement = movements.get(message.id) ?? token?.movement;
        await movement?.finished;
        await movement?.animation?.ended;
        await token?.object?.movementAnimationPromise;
        if (stale(tile,p)) status = "Cancelled: trap already triggered, disarmed or reset";
        else {
          if (tile.parent.tiles.get(tile.id) !== tile || (sourceRequired && tile.parent.tokens.get(token.id) !== token)) throw new Error("The trap or token was removed.");
          const candidates = configurations(tile).filter(config => config.type === p.type
            && (!p.settings?.behaviorUuid || p.settings.behaviorUuid === config.behavior?.uuid));
          if (candidates.length !== 1 || !handlers.has(p.type)) throw new Error("The trap configuration changed. Request a new confirmation.");
          const [{settings,behavior}] = candidates;
          if (p.type === "pit" && settings.pitCover) {
            settings.fall = fallPreview(tile.parent,tile.getFlag(ID,"baseSnapshot")?.levelId,tile.elevation,tile.shape.center);
            if (settings.pitCover!==p.settings.pitCover || settings.fall.distance!==p.settings.fall?.distance)
              throw new Error("Pit destination changed. Request a new confirmation.");
          }
          if (p.type === "pit" && (!p.noActor || settings.pitCover)) pit = pitEffects(settings);
          // Claim synchronously before awaiting the document write or any effects.
          if (!game.users.activeGM?.isSelf) return;
          claimed = tile.uuid;
          changing.add(claimed);
          await announceTrap(tile,p.noActor ? null : token);
          if (p.type === "pit" && settings.pitCover) {
            const proceed = await handlers.get("prepareCover")({tile,tokens:token ? [token] : [],settings});
            if (!proceed) {
              await cancelCoverSaves(tile);
              await updateTrapCard(message,resultCard("Cover kept closed"));
              return;
            }
            if (!game.users.activeGM?.isSelf || tile.parent.tiles.get(tile.id)!==tile
              || behavior.system.pitCover!==settings.pitCover) throw new Error("Trap changed while resolving the save.");
            validateCover(tile,settings.pitCover);
          }
          await tile.setFlag(ID,"triggered",true);
          await retireCards(tile,"Cancelled because the trap already triggered",message.id);
          await updateTrapCard(message,resultCard(status));
          const file = p.type !== "spell" && canPlayFreeJB2a() && trapJB2aVideo(tile,p.type);
          if (file) {
            await publishTrapAnimation(tile,{type:"jb2a",file,levels:Array.from(behavior?.parent?.levels ?? [])});
          }
          status = await handlers.get(p.type)({tile,noActor:p.noActor === true,tokens:token ? [token] : [],behavior,action:{data:settings}}) ?? status;
          if (pit?.spike && settings.requestSave !== false && token?.actor && game.system.id === "dnd5e" && game.messages.has(message.id)) {
            await message.update({
              [`flags.${ID}.spikePending`]:{...pitSettings(settings),spikes:true},
              content:resultCard(status,'<button type="button" data-spike-save>Fell? Request spike save</button>')
            });
          }
          if (p.type==="pit" && settings.pitLanding && token && !p.noActor && game.messages.has(message.id)) {
            await message.update({[`flags.${ID}.landingPending`]:{state:"pending",destination:settings.pitLanding},
              content:resultCard(status,'<button type="button" data-pit-land>GM: Move to landing</button>')});
            return;
          }
          if (status === "Triggered") return;
        }
      }
    }
    await updateTrapCard(message,resultCard(status));
  } catch (error) {
    console.error("Trap Animator | GM decision failed",error);
    ui.notifications.error("Trap resolution failed. "+error.message);
  } finally {
    if (claimed) { endAnnouncement(claimed); changing.delete(claimed); }
    busy.delete(message.id);
    movements.delete(message.id);
  }
}
Hooks.on("renderChatMessageHTML", (message, html) => {
  if (!message.getFlag(ID,"proposal")) return;
  const land=html.querySelector("[data-pit-land]");
  if (land) {
    land.disabled=!game.users.activeGM?.isSelf || !message.author?.isGM || message.getFlag(ID,"landingPending")?.state!=="pending";
    land.addEventListener("click",async()=>{
      if (!game.users.activeGM?.isSelf || !message.author?.isGM || busy.has(message.id)) return;
      const pending=message.getFlag(ID,"landingPending"), p=message.getFlag(ID,"proposal");
      if (pending?.state!=="pending") return;
      busy.add(message.id); land.disabled=true;
      let claimed=false;
      try {
        const tile=await fromUuid(p.tile), token=await fromUuid(p.token);
        if (!tile || !token?.actor || token.parent!==tile.parent || !tile.getFlag(ID,"triggered")
          || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==(p.generation ?? 0))
          throw new Error("The trap was reset or the token is missing.");
        landingTarget(pending.destination);
        const yes=await foundry.applications.api.DialogV2.confirm({
          window:{title:"Move fallen token"},defaultYes:false,
          content:"<p>Confirm the creature failed its save or was unable to save. Resolve any fall damage separately, then move it to the selected landing.</p>"
        });
        if (!yes) return;
        if (!game.users.activeGM?.isSelf || !tile.getFlag(ID,"triggered")
          || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==(p.generation ?? 0)
          || tile.parent.tokens.get(token.id)!==token)
          throw new Error("The trap or token changed while confirming the transfer.");
        await message.update({[`flags.${ID}.landingPending.state`]:"running"});
        claimed=true;
        const moved=await transferToLanding(token,pending.destination);
        await message.update({[`flags.${ID}.landingPending.state`]:"done",
          content:trapCard(p.name,"<p>"+escape(moved.name)+" moved to the landing.</p>")});
      } catch(error) {
        if (claimed) await message.update({[`flags.${ID}.landingPending.state`]:"error",
          content:trapCard(p.name,"<p>Transfer interrupted. Check both scenes before moving the token again.</p>")});
        ui.notifications.error(error.message);
      } finally {busy.delete(message.id); if (!claimed) land.disabled=false;}
    });
  }
  const spike = html.querySelector("[data-spike-save]");
  if (spike) {
    spike.disabled = !game.users.activeGM?.isSelf || !isGMMessage(message);
    spike.addEventListener("click",async () => {
      const p = message.getFlag(ID,"proposal");
      const settings = message.getFlag(ID,"spikePending");
      if (!settings || !isGMMessage(message) || !game.users.activeGM?.isSelf || busy.has(message.id)) return;
      busy.add(message.id);
      spike.disabled = true;
      try {
        const tile = await fromUuid(p.tile);
        const token = await fromUuid(p.token);
        if (!tile || !token?.actor || tile.parent !== token.parent || !tile.getFlag(ID,"triggered")
          || (tile.getFlag(ID,"disarmGeneration") ?? 0) !== p.generation)
          return ui.notifications.warn("The trap was reset or the token is missing.");
        await message.update({[`flags.${ID}.spikePending`]:null,
          content:trapCard(p.name,`<p>${escape(token.name)} · Spike save requested</p><p>${pitEffects(settings).summary}</p>`)});
        await handlers.get("pitSpikeSave")({tile,tokens:[token],action:{data:settings}});
      } finally { busy.delete(message.id); }
    });
  }
  for (const button of html.querySelectorAll("[data-trap-decision]")) {
    button.disabled = !isGMMessage(message) || !game.users.activeGM?.isSelf || message.getFlag(ID,"proposal").state !== "pending";
    button.addEventListener("click", async () => {
      for (const b of html.querySelectorAll("button")) b.disabled = true;
      try { await resolveTrap(message,button.dataset.trapDecision); }
      finally { for (const b of html.querySelectorAll("button")) b.disabled = !game.users.activeGM?.isSelf || message.getFlag(ID,"proposal").state !== "pending"; }
    });
  }
});
Hooks.on("deleteChatMessage", message => {
  movements.delete(message.id);
  issuedProposals.delete(message.id);
});

function configurations(tile) {
  const configs = [];
  for (const region of tile.parent.regions) for (const b of region.behaviors) {
    if (b.disabled || ![tile.id,tile.uuid].includes(b.system?.tileId)) continue;
    if (b.type === `${ID}.floorPit`) configs.push({behavior:b,type:"pit",settings:{behaviorUuid:b.uuid,...pitSettings(b.system),spikes:b.system.spikes,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility}});
    if (b.type === `${ID}.dartWall`) configs.push({behavior:b,type:"dart",settings:{behaviorUuid:b.uuid,wall:b.system.wallId ? {id:b.system.wallId.includes(".") ? b.system.wallId : tile.parent.walls.get(b.system.wallId)?.uuid} : null,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility}});
    if (b.type === `${ID}.poisonGas` && b.system.areaRole !== "cloud") configs.push({behavior:b,type:"poisonGas",settings:{behaviorUuid:b.uuid,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility}});
    if (b.type === `${ID}.spellTrap`) configs.push({behavior:b,type:"spell",settings:{
      behaviorUuid:b.uuid, spellName:spellTrapPayload(b).spell?.name,
      area:!!(b.system.payload?.effectGeometry || b.system.payload?.effectRegionId)
    }});
    if (b.type === SLIDING_WALL) configs.push({behavior:b,type:"slidingWall",settings:{
      behaviorUuid:b.uuid,barrier:b.system.barrier,diveMode:b.system.diveMode,diveFeet:b.system.diveFeet,diveMinimum:b.system.diveMinimum,levels:Array.from(region.levels ?? []),
      requestSave:b.system.requestSave ?? true,saveAbility:b.system.saveAbility ?? "dex",saveDC:b.system.saveDC ?? 15
    }});
    for (const type of ["swingingBlade","wallPress","fallingCeiling"]) if (b.type === `${ID}.${type}`) configs.push({behavior:b,type,settings:{
      behaviorUuid:b.uuid,requestSave:b.system.requestSave,saveDC:b.system.saveDC,saveAbility:b.system.saveAbility
    }});
    if (b.type === SUMMONING_TRAP) configs.push({behavior:b,type:"summoningTrap",settings:{behaviorUuid:b.uuid}});
  }
  for (const a of tile.getFlag("monks-active-tiles","actions") ?? []) {
    if (a.action === `${ID}.pitTrap`) configs.push({type:"pit",settings:a.data ?? {}});
    if (a.action === `${ID}.dartWall`) configs.push({type:"dart",settings:a.data ?? {}});
  }
  return configs;
}

async function editTrap(tile) {
  const targets = new Map();
  for (const {behavior} of configurations(tile)) {
    if (behavior) targets.set(behavior, behavior.name || behavior.region.name);
    else targets.set(tile, "Tile actions");
  }
  if (!targets.size) return ui.notifications.warn("This tile has no trap settings to edit.");
  const documents = [...targets.keys()];
  let document = documents[0];
  if (documents.length > 1) {
    const options = [...targets.values()].map((label, index) => `<option value="${index}">${escape(label)}</option>`).join("");
    const selected = await foundry.applications.api.DialogV2.wait({
      ...trapDialog(380),
      window:{title:"Edit Trap"}, rejectClose:false,
      content:`<div class="form-group"><label for="trap-config">Trap settings</label><select id="trap-config" name="target">${options}</select></div>`,
      buttons:[
        {action:"open", label:"Open Settings", callback:(_event, button) => Number(button.form.elements.target.value)},
        {action:"cancel", label:"Cancel", callback:() => null}
      ]
    });
    document = documents[selected];
    if (!document) return;
  }
  if (document.type === `${ID}.spellTrap`) return editSpellTrap(tile, document);
  if (document.type === SUMMONING_TRAP) return editSummoningTrap(tile, document);
  const sheet = document === tile
    ? tile.sheet
    : new foundry.applications.sheets.RegionBehaviorConfig({document});
  if (!sheet) return ui.notifications.warn("Foundry could not open the trap settings.");
  await sheet.render(true);
}

async function editSummoningTrap(tile, behavior) {
  const scene = tile.parent;
  const previous = behavior.system.summon ?? {};
  const choice = await configureSummoningTrap({...previous,activationMethod:behavior.system.activationMethod});
  if (!choice || scene.tiles.get(tile.id) !== tile) return;
  let spawn = previous.spawn;
  if (choice.reposition || !spawn) {
    if (!canvas.ready || canvas.scene !== scene) return ui.notifications.warn("View the trap’s scene to place the spawn area.");
    const level = canvas.level;
    const levels = Array.from(behavior.region.levels ?? []);
    if (levels.length && !levels.includes(level?.id)) return ui.notifications.warn("View the trap’s level to place the spawn area.");
    ui.notifications.info("Draw the area where the creatures should appear.");
    spawn = await drawTrapArea();
    if (!spawn || !canvas.ready || canvas.scene !== scene || canvas.level !== level || scene.tiles.get(tile.id) !== tile) return;
  }
  await behavior.update({"system.summon":summoningSettings({...choice,spawn}),"system.activationMethod":choice.activationMethod});
}

async function editSpellTrap(tile, behavior) {
  const scene = tile.parent;
  const previous = spellTrapPayload(behavior);
  const choice = await configureSpellTrap({...previous, activationMethod:behavior.system.activationMethod},{editing:true});
  if (!choice || scene.tiles.get(tile.id) !== tile) return;
  const oldRegion = scene.regions.get(previous?.effectRegionId);
  const oldEntry = privateSpellEntry(previous.journalId);
  if (choice.remove) {
    await updateSpellBehavior(behavior, behavior.system.activationMethod, {});
    if (oldRegion) await removeLegacySpellRegion(scene,oldRegion);
    if (oldEntry) await removeUnusedSpell(oldEntry.id);
    return;
  }
  const {spell,area,activationMethod,notes,reposition} = choice;
  const changedArea = !previous?.area || area.shape !== previous.area.shape || area.size !== previous.area.size
    || (area.position ?? "point") !== (previous.area.position ?? "point")
    || !!area.edgeOrigin !== !!previous.area.edgeOrigin
    || (area.shape === "line" && area.width !== previous.area.width);
  let geometry = area.shape === "none" ? null : spellEffectGeometry(previous,scene);
  if (area.shape !== "none" && (!geometry || changedArea || reposition)) {
    if (!canvas.ready || canvas.scene !== scene) return ui.notifications.warn("View the trap’s scene to place the effect area.");
    const level = canvas.level ?? null;
    const levels = Array.from(behavior.region.levels ?? []);
    if (levels.length && !levels.includes(level?.id)) return ui.notifications.warn("View the trap’s level to place the effect area.");
    const shape = await placeSpellArea(area,scene,tile.shape.center);
    if (!shape || !canvas.ready || canvas.scene !== scene || (canvas.level ?? null) !== level) return;
    geometry = {shapes:[shape],levels:level ? [level.id] : []};
  }
  let entry;
  try {
    entry = await storePrivateSpell(spell,notes);
    if (!entry) throw new Error("Foundry could not store the private spell.");
    await updateSpellBehavior(behavior, activationMethod, {journalId:entry.id,area,...(geometry ? {effectGeometry:geometry} : {})});
  } catch (error) {
    if (entry) await entry.delete();
    throw error;
  }
  if (oldRegion) await removeLegacySpellRegion(scene,oldRegion);
  if (oldEntry) await removeUnusedSpell(oldEntry.id);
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
      const triggered = !!tile.getFlag(ID,"triggered");
      const configs = configurations(tile);
      const area = configs.some(c => ["slidingWall","poisonGas","swingingBlade","wallPress","fallingCeiling"].includes(c.type)
        || (c.type === "spell" && c.settings.area));
      const selectable = configs.some(c => ["pit","dart"].includes(c.type) || (c.type === "spell" && !c.settings.area));
      const actors = [...tile.parent.tokens].filter(t => t.actor).sort((a,b) => a.name.localeCompare(b.name));
      const actorOptions = actors.map(t => {
        const label = actors.some(other => other !== t && other.name === t.name)
          ? t.name + " (" + t.x + ", " + t.y + ")" : t.name;
        return `<option value="${escape(t.id)}">${escape(label)}</option>`;
      }).join("");
      const wallNote = configs.some(config => config.type === "slidingWall")
        ? `<p>The passage is ${slidingWallIsClosed(tile) ? "closed. Reset Trap to reopen it." : "open. Choose All in area for wall saves or No actor to skip saves."}</p>` : "";
      const summonNote = configs.some(config => config.type === "summoningTrap")
        ? "<p>You can summon without selecting an actor. Reset Trap cancels a queued summon or rearms a spent trap.</p>" : "";
      const buttons = [];
      if (!disarmed && !triggered) {
        buttons.push({
          action:"trigger", label:"Trigger Manually",
          callback:(_event, button) => ({target:button.form.elements.affected?.value ?? "none"})
        }, {action:"disarm", label:"Disarm"});
      }
      buttons.push({action:"reset", label:"Reset Trap"}, {action:"cancel", label:"Cancel"});
      const actorPicker = `<div class="form-group"><label for="trap-target">Affected actor</label>
        <select id="trap-target" name="affected">
          <option value="none">No actor</option>
          ${area ? '<option value="area" '+(configs.some(c=>c.type==="slidingWall") ? "selected" : "")+'>All in area</option>' : ""}
          ${selectable ? actorOptions : ""}
        </select></div>`;
      const trapContent = triggered ? `<p><strong>Triggered.</strong> Use Reset Trap to rearm.</p>${wallNote}`
        : disarmed ? `<p>Disarmed. Use Reset Trap to arm it again.</p>${wallNote}`
        : `<p>Armed.</p>${wallNote}${summonNote}${actorPicker}`;
      const choice = await foundry.applications.api.DialogV2.wait({
        ...trapDialog(buttons.length>2 ? 500 : 360),
        window:{title:"Manage Trap"}, rejectClose:false, buttons,
        content:trapContent
      });
      if (choice === "disarm") {
        await disarmOutcome(tile,"disarm");
      } else if (choice === "reset") {
        await resetTrap(tile);
      } else if (choice?.target) {
        if (unavailable(tile)) return ui.notifications.warn("Reset the trap before triggering it.");
        const targetMode = choice.target;
        const token = ["none","area"].includes(targetMode) ? null : tile.parent.tokens.get(targetMode);
        if (!["none","area"].includes(targetMode) && !token?.actor) return ui.notifications.warn("The selected token is no longer available.");
        const tokens = token ? [token] : [];
        for (const config of configurations(tile)) {
          const isArea = ["slidingWall","poisonGas","swingingBlade","wallPress","fallingCeiling"].includes(config.type)
            || (config.type === "spell" && !!config.settings.area);
          if (targetMode !== "none" && isArea !== (targetMode === "area")) continue;
          if (config.type === "spell" && !config.settings.spellName) {
            ui.notifications.warn("Attach a spell using Edit Trap.");
            continue;
          }
          await proposeTrap({tile,tokens,...config,manual:true,targetMode});
        }
      }
    } catch(error) { console.error("Trap Animator | Manage trap failed",error); ui.notifications.error(error.message); }
}

Hooks.on("deleteTile",tile=>{
  if (!game.users.activeGM?.isSelf) return;
  const messages=groupRequests().get(tile.uuid);
  if (messages) return Promise.all([expireRequests(tile,messages),retireCards(tile,"Trap deleted",null,messages)]).catch(console.error);
});

let resetting=false;
Hooks.on("getSceneControlButtons",controls=>{
  const tools=controls.tiles?.tools;
  if (!tools) return;
  tools.resetAllTraps={
    name:"resetAllTraps",title:"Reset All Traps",icon:"fa-solid fa-arrows-rotate",
    order:Object.keys(tools).length,button:true,visible:game.user.isGM,
    onChange:()=>resetAllTraps().catch(e=>{console.error(e);ui.notifications.error(e.message);})
  };
});

async function resetAllTraps() {
  if (resetting || !canvas.ready) return;
  if (!game.users.activeGM?.isSelf) return ui.notifications.warn("Only the active GM can reset traps.");
  const scene=canvas.scene;
  const entries=trapEntries(scene,null,true);
  if (!entries.length) return ui.notifications.info("No traps on this scene.");
  resetting=true;
  try {
    const confirmed=await foundry.applications.api.DialogV2.confirm({
      ...trapDialog(420),
      window:{title:"Reset All Traps"},defaultYes:false,
      content:`<p>Reset <strong>${entries.length}</strong> ${entries.length===1?"trap":"traps"} on all levels of <strong>${escape(scene.name)}</strong>?</p>
        <p>This rearms disarmed and triggered traps, closes pits, reopens sliding walls and cancels pending requests, gas clouds and queued summons. Creatures already summoned remain.</p>`
    });
    if (!confirmed || canvas.scene!==scene) return;
    const requests=groupRequests();
    let count=0;
    for (const {tile} of entries) {
      if (scene.tiles.get(tile.id)!==tile) continue;
      try { if (await resetTrap(tile,true,requests.get(tile.uuid) ?? [])) count++; }
      catch (e) { console.error("Trap Animator | Reset failed",tile.uuid,e); }
    }
    const result=`Reset ${count} of ${entries.length} traps on ${scene.name}.`;
    if (count===entries.length) ui.notifications.info(result);
    else ui.notifications.warn(result+" Check busy or missing traps and the console.");
  } finally {resetting=false;}
}

// Index chat once for a scene reset, even when a dungeon has many traps.
function groupRequests() {
  const requests=new Map();
  for (const m of game.messages) {
    if (!m.author?.isGM) continue;
    const record=m.getFlag(ID,"check")?.record;
    const uuid=m.getFlag(ID,"proposal")?.tile ?? m.getFlag(ID,"job")?.tile ?? m.getFlag(ID,"saveTile")
      ?? (record ? game.messages.get(record)?.getFlag(ID,"job")?.tile : null);
    if (!uuid) continue;
    if (!requests.has(uuid)) requests.set(uuid,[]);
    requests.get(uuid).push(m);
  }
  return requests;
}

async function expireRequests(tile,messages) {
  const jobs=new Set();
  for (const m of messages) {
    if (!m.author?.isGM) continue;
    const job=m.getFlag(ID,"job");
    if (job?.tile===tile.uuid && !m.getFlag(ID,"completed")) jobs.add(m.id);
  }
  for (const m of messages) {
    if (!m.author?.isGM) continue;
    const update={};
    if (m.getFlag(ID,"wallSaves") && m.getFlag(ID,"saveTile")===tile.uuid) { await cancelWallSaves(m); continue; }
    if (jobs.has(m.id)) update[`flags.${ID}.completed`]=true;
    else if (jobs.has(m.getFlag(ID,"check")?.record)) update[`flags.${ID}.check`]=null;
    else if (m.getFlag(ID,"proposal")?.tile===tile.uuid && m.getFlag(ID,"spikePending")) update[`flags.${ID}.spikePending`]=null;
    else if (m.getFlag(ID,"saveTile")===tile.uuid && m.getFlag(ID,"saveToken")) {
      if (m.getFlag(ID,"saveRequest")) { await cancelSave(m); continue; }
      update[`flags.${ID}.saveToken`]=null;
    }
    else continue;
    const content=m.content?.replace(/<button\b[^>]*data-(?:trap-check|resolve-disarm|spike-save|trap-animator-save|trap-save-roll)\b[^>]*>[\s\S]*?<\/button>/gi,"") ?? "";
    await m.update({...update,content:content.replace("Awaiting roll","Cancelled")+"<p><em>Request expired.</em></p>"});
  }
}

export async function resetTrap(tile,quiet=false,messages=game.messages) {
  if (!game.users.activeGM?.isSelf) return;
  if (changing.has(tile.uuid)) {
    if (!quiet) ui.notifications.warn("Wait for the trap to finish before resetting it.");
    return false;
  }
  changing.add(tile.uuid);
  try {
    await restoreCover(tile);
    await openSlidingWall(tile);
    await resetSummoningTrap(tile);
    await expireRequests(tile,messages);
    await tile.update({
      [`flags.${ID}.-=gasCloud`]:null,
      [`flags.${ID}.pitOpen`]:false,
      [`flags.${ID}.triggered`]:false,
      [`flags.${ID}.disarmed`]:false,
      [`flags.${ID}.disarmGeneration`]:(tile.getFlag(ID,"disarmGeneration") ?? 0) + 1
    });
    await retireCards(tile,"Cancelled by Reset Trap",null,messages);
    if (!quiet) ui.notifications.info("Trap reset and rearmed.");
    return true;
  } finally { changing.delete(tile.uuid); }
}
registerCheckOutcome(disarmOutcome);
async function disarmOutcome(tile,action,token,epoch=tile.getFlag(ID,"disarmGeneration") ?? 0) {
  if (unavailable(tile)) return ui.notifications.warn("This trap is no longer armed.");
  if (action === "disarm") {
    changing.add(tile.uuid);
    try {
      await tile.update({
        [`flags.${ID}.disarmed`]:true,
        [`flags.${ID}.disarmGeneration`]:(tile.getFlag(ID,"disarmGeneration") ?? 0)+1
      });
      await retireCards(tile,"Cancelled because the trap was disarmed");
      ui.notifications.info("Trap disarmed.");
    } finally {changing.delete(tile.uuid);}
    return;
  }
  const configs=configurations(tile);
  if (!configs.length) return ui.notifications.warn("No trap configuration found.");
  let config=configs[0];
  if (configs.length>1) {
    const index=await foundry.applications.api.DialogV2.wait({
      ...trapDialog(410),
      window:{title:"Choose trap to trigger"},rejectClose:false,
      buttons:configs.map((c,i)=>({action:"trap"+i,label:c.settings.spellName || c.behavior?.name || c.type,callback:()=>i}))
    });
    if (!Number.isInteger(index)) return;
    if (!game.users.activeGM?.isSelf || unavailable(tile) || (tile.getFlag(ID,"disarmGeneration") ?? 0)!==epoch
      || tile.parent.tiles.get(tile.id)!==tile || tile.parent.tokens.get(token.id)!==token)
      return ui.notifications.warn("Trap or token changed during selection. No action taken.");
    config=configs[index];
  }
  if (config.type==="spell" && !config.settings.spellName) return ui.notifications.warn("Attach a spell using Edit Trap.");
  await proposeTrap({tile,tokens:[token],...config,manual:true,confirmed:true});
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
  if (canvas.activeLayer === canvas.tokens && canvas.tokens.placeables.some(token =>
    token.visible && token.bounds.contains(point.x,point.y))) return;
  const traps = trapEntries(canvas.scene,canvas.level).filter(entry => entry.tile.shape.testPoint(point));
  if (!traps.length) return;
  event.preventDefault(); event.stopPropagation();
  mapMenu=document.createElement("div");
  mapMenu.className="trap-animator-map-menu";
  mapMenu.setAttribute("role","menu");
  mapMenu.setAttribute("aria-label","Trap actions");
  const scene=canvas.scene; const level=canvas.level;
  for (const {tile,types} of traps) {
    const group=document.createElement("div");
    group.setAttribute("role","group");
    const name=tile.name || [...types].join(" / ");
    group.setAttribute("aria-label",name);
    const leftBar=document.createElement("div");
    const rightBar=document.createElement("div");
    group.append(leftBar,rightBar);
    const actions=[
      ["Manage Trap","sliders",()=>manageTrap(tile)],
      ["Edit Trap","pen-to-square",()=>editTrap(tile)],
      ["Investigate Trap","magnifying-glass",()=>requestCheck(tile,false)],
      ["Disarm Trap","screwdriver-wrench",()=>requestCheck(tile,true)],
      ["Reset Trap","rotate-left",()=>resetTrap(tile)]
    ];
    for (const [text,icon,action] of actions) {
      const button=document.createElement("button");
      button.type="button";
      button.setAttribute("role","menuitem");
      button.setAttribute("aria-label",text);
      button.title=traps.length > 1 ? `${text} · ${name}` : text;
      const glyph=document.createElement("i");
      glyph.className=`fa-solid fa-${icon}`;
      glyph.setAttribute("aria-hidden","true");
      button.append(glyph);
      button.disabled=!game.users.activeGM?.isSelf || (text==="Disarm Trap" && !!unavailable(tile));
      button.addEventListener("click",async () => {
        closeMapMenu();
        if (!canvas.ready || canvas.scene !== scene || canvas.level !== level || scene.tiles.get(tile.id) !== tile) return;
        try {await action();} catch(error) {console.error("Trap Animator | Map action failed",error);ui.notifications.error(error.message);}
      });
      (leftBar.childElementCount<2 ? leftBar : rightBar).append(button);
    }
    mapMenu.append(group);
  }
  document.body.append(mapMenu);
  const bounds = traps.map(({tile}) => tile.shape.bounds);
  const centerY = traps[0].tile.shape.center.y;
  const right = canvas.clientCoordinatesFromCanvas({x:Math.max(...bounds.map(rect => rect.right)), y:centerY});
  const left = canvas.clientCoordinatesFromCanvas({x:Math.min(...bounds.map(rect => rect.left)), y:centerY});
  const margin=6, bar=36, gap=8;
  const maxX=Math.max(margin,window.innerWidth-margin-bar);
  const start=Math.max(margin,Math.min(left.x-gap-bar,maxX-bar-gap));
  const end=Math.min(maxX,Math.max(right.x+gap,start+bar+gap));
  mapMenu.style.left=`${start}px`;
  mapMenu.style.width=`${end-start+bar}px`;
  const height=mapMenu.offsetHeight;
  mapMenu.style.top=`${Math.max(0,Math.min(right.y-height/2,window.innerHeight-height))}px`;
  menuAbort=new AbortController();
  document.addEventListener("pointerdown",e=>{if (!mapMenu?.contains(e.target)) closeMapMenu();},{capture:true,signal:menuAbort.signal});
  document.addEventListener("keydown",e=>{
    if (e.key === "Escape") closeMapMenu();
  },{signal:menuAbort.signal});
  window.addEventListener("resize",closeMapMenu,{signal:menuAbort.signal});
  mapMenu.addEventListener("keydown",e=>{
    if (e.key !== "ArrowDown" && e.key !== "ArrowUp") return;
    const items=[...mapMenu.querySelectorAll("button:enabled")];
    if (!items.length) return;
    e.preventDefault();
    const index=items.indexOf(document.activeElement);
    const offset=e.key === "ArrowDown" ? 1 : -1;
    items[(index + offset + items.length) % items.length].focus();
  });
  mapMenu.querySelector("button:enabled")?.focus();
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
