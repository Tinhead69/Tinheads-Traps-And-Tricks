import { trapDialog } from "./trap-dialog.mjs";
const ID = "trap-animator";
const STATE = "summonState";
const jobs = new Map();
const imports = new Map();
export const SUMMONING_TRAP = `${ID}.summoningTrap`;

async function creatureChoices() {
  const choices = [...game.actors].filter(actor => actor.type === "npc")
    .map(actor => ({uuid:actor.uuid,name:actor.name,source:"World Actors"}));
  const packs = [...game.packs].filter(pack => pack.documentName === "Actor");
  const results = await Promise.allSettled(packs.map(pack => pack.getIndex({fields:["type"]})));
  for (const [index,result] of results.entries()) {
    if (result.status !== "fulfilled") continue;
    const pack = packs[index];
    for (const actor of result.value) {
      if (actor.type === "npc") choices.push({
        uuid:actor.uuid ?? `Compendium.${pack.collection}.Actor.${actor._id}`,name:actor.name,source:pack.title
      });
    }
  }
  return choices.sort((a,b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}

export async function configureSummoningTrap(existing = {}) {
  let creature = existing.actorUuid ? await fromUuid(existing.actorUuid) : null;
  let index;
  let searchId = 0;
  return foundry.applications.api.DialogV2.wait({
    ...trapDialog(450),
    window:{title:existing.actorUuid ? "Edit Summoning Trap" : "Choose Summoned Creature"},
    rejectClose:false,
    content:`<div class="trap-spell-drop" data-creature-drop><img data-creature-icon width="32" height="32" alt="" hidden><span data-creature-name></span></div>
      <div class="form-group"><label for="summon-search">Find a creature</label><input type="search" id="summon-search" placeholder="Search world actors and compendiums"></div>
      <div data-creature-results></div>
      <div class="form-group"><label>Number to summon</label><input type="number" name="count" min="1" step="1" required></div>
      <div class="form-group"><label>Summon when</label><select name="delay"><option value="0">Immediately</option><option value="1">Start of the next combat round</option></select></div>
      ${existing.actorUuid ? `<div class="form-group"><label>Activation method</label><select name="method">${Object.entries(ACTIVATION_METHODS).map(([key,label]) =>
        `<option value="${key}" ${key === existing.activationMethod ? "selected" : ""}>${label}</option>`).join("")}</select></div>` : ""}
      ${existing.actorUuid ? '<div class="form-group"><label><input type="checkbox" name="reposition"> Redraw spawn area</label></div>' : ""}`,
    render:(_event,dialog) => {
      const root = dialog.element;
      const drop = root.querySelector("[data-creature-drop]");
      const name = root.querySelector("[data-creature-name]");
      const image = root.querySelector("[data-creature-icon]");
      const input = root.querySelector("#summon-search");
      const results = root.querySelector("[data-creature-results]");
      root.querySelector('[name="count"]').value = existing.count ?? 1;
      root.querySelector('[name="delay"]').value = String(existing.delay ?? 0);
      const renderCreature = () => {
        name.textContent = creature?.name ?? "Drop an NPC actor here";
        image.hidden = !creature?.img;
        if (creature?.img) image.src = creature.img;
      };
      const select = async uuid => {
        const actor = await fromUuid(uuid);
        if (actor?.documentName !== "Actor" || actor.type !== "npc") return ui.notifications.warn("Choose an NPC actor.");
        creature = actor;
        input.value = "";
        results.replaceChildren();
        renderCreature();
      };
      drop.addEventListener("dragover",event => event.preventDefault());
      drop.addEventListener("drop",event => {
        event.preventDefault();
        event.stopPropagation();
        const data = foundry.applications.ux.TextEditor.implementation.getDragEventData(event);
        if (data.type === "Actor" && data.uuid) select(data.uuid).catch(error => ui.notifications.warn(error.message));
        else ui.notifications.warn("Drop an NPC actor from Actors or a compendium.");
      });
      input.addEventListener("input",async () => {
        const id = ++searchId;
        const query = input.value.trim().toLowerCase();
        results.replaceChildren();
        if (!query) return;
        try {
          index ??= creatureChoices();
          const choices = await index;
          if (id !== searchId) return;
          const matches = choices.filter(actor => actor.name.toLowerCase().includes(query)).slice(0,60);
          if (!matches.length) {
            results.textContent = "No matching creatures.";
            return;
          }
          const picker = document.createElement("select");
          picker.setAttribute("aria-label","Matching creatures");
          picker.append(new Option("Choose a creature…",""));
          for (const actor of matches) picker.append(new Option(`${actor.name} · ${actor.source}`,actor.uuid));
          picker.addEventListener("change",() => {
            if (picker.value) select(picker.value).catch(error => ui.notifications.warn(error.message));
          });
          results.append(picker);
        } catch (error) {
          index = undefined;
          if (id === searchId) results.textContent = error.message;
        }
      });
      renderCreature();
    },
    buttons:[
      {action:"save",label:existing.actorUuid ? "Save" : "Continue",default:true,callback:(_event,button) => {
        if (!creature || !button.form.reportValidity()) throw new Error("Choose a creature and enter a valid count.");
        const {count,delay,reposition,method} = button.form.elements;
        return {actorUuid:creature.uuid,count:Number(count.value),delay:Number(delay.value),
          reposition:!!reposition?.checked,activationMethod:method?.value};
      }},
      {action:"cancel",label:"Cancel",callback:()=>null}
    ]
  });
}

export function summoningSettings({actorUuid,count,delay,spawn} = {}) {
  if (typeof actorUuid !== "string" || !actorUuid || !Number.isSafeInteger(count) || count < 1
    || ![0,1].includes(delay) || !spawn || ![spawn.x,spawn.y,spawn.width,spawn.height].every(Number.isFinite)
    || spawn.width <= 0 || spawn.height <= 0) throw new Error("Choose a creature, a valid count, and a spawn area.");
  return {actorUuid,count,delay,spawn};
}

export function summoningState(tile) {
  return tile.getFlag(ID,STATE)?.status;
}

async function worldCreature(uuid) {
  const existing = game.actors.find(actor => actor.uuid === uuid || actor.getFlag(ID,"summonSource") === uuid);
  if (existing) return existing;
  if (imports.has(uuid)) return imports.get(uuid);
  const pending = (async () => {
    const source = await fromUuid(uuid);
    if (source?.documentName !== "Actor" || source.type !== "npc") throw new Error("The selected NPC is no longer available.");
    if (!source.pack) return source;
    const data = source.toObject();
    delete data._id;
    delete data.folder;
    data.ownership = {default:CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE};
    data.flags ??= {};
    data.flags[ID] = {...data.flags[ID],summonSource:uuid};
    const actor = await CONFIG.Actor.documentClass.create(data);
    if (!actor) throw new Error("Foundry could not import the summoned creature.");
    return actor;
  })();
  imports.set(uuid,pending);
  try { return await pending; }
  finally { imports.delete(uuid); }
}

async function spawnCreatures(tile, config, levels) {
  const actor = await worldCreature(config.actorUuid);
  const scene = tile.parent;
  if (scene.tiles.get(tile.id) !== tile) return [];
  const {x,y,width,height} = config.spawn;
  const region = new CONFIG.Region.documentClass({
    name:"Summoning Trap Spawn Area",levels,
    shapes:[{type:"polygon",points:[x,y,x+width,y,x+width,y+height,x,y+height]}]
  },{parent:scene});
  const prototype = (await actor.getTokenDocument({actorId:actor.id,actorLink:false},{parent:scene})).toObject();
  delete prototype._id;
  return region.spawnTokens(Array.from({length:config.count},() => foundry.utils.deepClone(prototype)),{
    create:true,avoidOccupied:true,level:levels[0],snap:true
  });
}

async function resolveSummoning(tile, config, levels) {
  if (jobs.has(tile.uuid)) return "Summoning in progress";
  const job = (async () => {
    try {
      await tile.setFlag(ID,STATE,{status:"spawning"});
      const tokens = await spawnCreatures(tile,config,levels);
      if (tile.parent.tiles.get(tile.id) === tile) {
        await tile.setFlag(ID,STATE,{status:tokens.length ? "spent" : "ready"});
      }
      return tokens.length ? `Summoned ${tokens.length} of ${config.count}` : "Summoning blocked: no space in the spawn area";
    } catch (error) {
      // Keep an interrupted summon spent until reset so a retry cannot duplicate partially created tokens.
      if (tile.parent.tiles.get(tile.id) === tile) await tile.setFlag(ID,STATE,{status:"spent"});
      throw error;
    }
  })();
  jobs.set(tile.uuid,job);
  try { return await job; }
  finally { jobs.delete(tile.uuid); }
}

export async function triggerSummoningTrap({tile,behavior}) {
  if (!game.users.activeGM?.isSelf) return;
  const state = summoningState(tile);
  if (state && state !== "ready") return "Summoning trap already activated";
  const config = summoningSettings(behavior.system.summon);
  const levels = Array.from(behavior.region.levels ?? []);
  const combat = game.combat;
  if (!config.delay || !combat?.started || (combat.scene && combat.scene.id !== tile.parent.id)) {
    return resolveSummoning(tile,config,levels);
  }
  await tile.setFlag(ID,STATE,{status:"queued",combatId:combat.id,round:combat.round+1,config,levels});
  return `Summoning at the start of round ${combat.round+1}`;
}

export async function resetSummoningTrap(tile) {
  try { await jobs.get(tile.uuid); }
  catch { /* Reset after a failed summon as well. */ }
  if (tile.getFlag(ID,STATE)) await tile.unsetFlag(ID,STATE);
}

async function runQueuedSummons(combat) {
  if (!game.users.activeGM?.isSelf || !combat?.started) return;
  for (const scene of combat.scene ? [combat.scene] : game.scenes) {
    for (const tile of scene.tiles) {
      const state = tile.getFlag(ID,STATE);
      if (state?.status !== "queued" || state.combatId !== combat.id || combat.round < state.round
        || tile.getFlag(ID,"disarmed") || jobs.has(tile.uuid)) continue;
      try {
        const result = await resolveSummoning(tile,state.config,state.levels);
        ui.notifications.info(`Summoning Trap: ${result}`);
      } catch (error) {
        console.error("Trap Animator | Delayed summon failed",error);
        ui.notifications.error("The delayed summoning trap could not complete.");
      }
    }
  }
}

Hooks.on("updateCombat",(combat,changes) => {
  if (changes.round !== undefined) void runQueuedSummons(combat);
});
Hooks.once("ready",() => { void runQueuedSummons(game.combat); });
import { ACTIVATION_METHODS } from "./trap-settings.mjs";

