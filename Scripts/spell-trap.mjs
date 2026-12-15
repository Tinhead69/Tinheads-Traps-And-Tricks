import { trapDialog } from "./trap-dialog.mjs";
import { trapCard } from "./trap-cards.mjs";
import { MOVEMENT_WALL_RESTRICTION, usesMidiQol } from "./trap-settings.mjs";
import { canPlayFreeJB2a, lightningBoltAnimation, playGlyphWithAutomatedAnimations, publishTrapAnimation, spellTrapAnimation } from "./trap-effects.mjs";

const escape = value => String(value ?? "").replace(/[&<>"']/g, character =>
  ({"&":"&amp;", "<":"&lt;", ">":"&gt;", '"':"&quot;", "'":"&#39;"})[character]);

const areaTypes = {none:"Triggering token", circle:"Circle", cone:"Cone", line:"Line", square:"Square"};
const areaForTemplate = {
  circle:"circle", sphere:"circle", radius:"circle", cylinder:"circle", emanation:"circle",
  cone:"cone", line:"line", ray:"line", cube:"square", square:"square"
};
const ID = "trap-animator";
let casterCreation;
const automationProviders = {
  "chris-premades":"CPR",
  "gambits-premades":"Gambit"
};

function isThunderwave(spell) {
  return spell?.system?.identifier?.toLowerCase() === "thunderwave"
    || /^thunderwave(?:\s*\(|$)/i.test(spell?.name?.trim() ?? "");
}

function automationProvider(item, packId) {
  const source = item._stats?.compendiumSource ?? item.flags?.core?.sourceId;
  const packageId = (packId ?? item.pack ?? source?.match(/^Compendium\.([^.]+)\./)?.[1])?.split(".")[0];
  if (Object.hasOwn(automationProviders, packageId)) return packageId;
  if (item.flags?.["chris-premades"]?.info?.identifier) return "chris-premades";
  if (item.flags?.["gambits-premades"]?.gpsUuid) return "gambits-premades";
}

function automationLabel(item, packId) {
  const provider = automationProvider(item, packId);
  if (provider) return automationProviders[provider];
  const activities = Object.values(item.system?.activities ?? {});
  if (item.flags?.["midi-qol"]?.onUseMacroName || activities.some(activity =>
    ["attack","damage","save","heal","check","summon","enchant","transform","teleport","forward"].includes(activity.type)
    || activity.effects?.length || activity.flags?.["midi-qol"]?.onUseMacroName)) return "Midi-QOL";
}

export function privateSpellEntry(id) {
  if (!id || !game.user.isGM) return;
  const entry = game.journal.get(id);
  if (entry?.getFlag(ID,"spellTrap")) return entry;
}

export function spellTrapPayload(behavior) {
  const payload = behavior?.system?.payload ?? {};
  const privateData = privateSpellEntry(payload.journalId)?.getFlag(ID,"spellTrap");
  return {...payload, ...privateData};
}

export function storePrivateSpell(spell, notes = "") {
  if (!game.user.isGM) throw new Error("Only a GM can store trap spells.");
  return CONFIG.JournalEntry.documentClass.create({
    name:"Trap Animator · Private Spell",
    ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE},
    flags:{[ID]:{spellTrap:{spell,notes}}}
  });
}

export function updateSpellBehavior(behavior, activationMethod, payload) {
  return behavior.update({system:{tileId:behavior.system.tileId, activationMethod, payload}}, {diff:false, recursive:false});
}

export function spellEffectGeometry(payload, scene) {
  if (payload?.effectGeometry) return payload.effectGeometry;
  const legacy = payload?.effectRegionId && scene.regions.get(payload.effectRegionId);
  if (!legacy) return null;
  const {shapes,levels,elevation,restriction} = legacy.toObject();
  return {shapes,levels,elevation,restriction};
}

function constrainSpellGeometry(geometry, area) {
  const constrained = foundry.utils.deepClone(geometry);
  constrained.restriction = {...MOVEMENT_WALL_RESTRICTION};
  const [shape] = constrained.shapes;
  if (shape?.type !== "polygon" || shape.origin || !shape.points?.length) return constrained;
  const points = shape.points;
  if (area?.shape === "cone") shape.origin = {x:points[0],y:points[1]};
  if (area?.shape === "line") shape.origin = {
    x:(points[0]+points.at(-2))/2, y:(points[1]+points.at(-1))/2
  };
  return constrained;
}

export async function removeLegacySpellRegion(scene, region) {
  if (!region || !/^(Spell (?:Trap|Glyph) Effect|.+ · Spell Trap Effect)$/.test(region.name)
    || [...region.behaviors].length) return;
  for (const source of scene.regions) {
    if ([...source.behaviors].some(behavior =>
      behavior.type === `${ID}.spellTrap` && behavior.system.payload?.effectRegionId === region.id)) return;
  }
  await region.delete();
}

export async function migrateSpellGlyphs() {
  for (const scene of game.scenes) {
    for (const region of scene.regions) {
      for (const behavior of region.behaviors) {
        if (behavior.type !== `${ID}.spellTrap`) continue;
        const payload = behavior.system.payload ?? {};
        const {spell,notes,journalId,effectRegionId,...stored} = payload;
        const legacy = effectRegionId && scene.regions.get(effectRegionId);
        if (!spell && notes === undefined && !legacy) continue;
        const entry = spell ? await storePrivateSpell(spell,notes) : null;
        if (spell && !entry) throw new Error("Foundry could not store the private spell.");
        const area = legacy ? {effectGeometry:spellEffectGeometry(payload,scene)}
          : effectRegionId ? {effectRegionId} : {};
        try {
          await updateSpellBehavior(behavior, behavior.system.activationMethod, {...stored,...area,journalId:entry?.id ?? journalId ?? ""});
        } catch (error) {
          if (entry) await entry.delete();
          throw error;
        }
        if (legacy) await removeLegacySpellRegion(scene,legacy);
      }
    }
  }
}

function placementHint(shape, centered, edgeOrigin, editing) {
  if (shape === "none") return "This spell targets the triggering token. There is no template to place.";
  const first = editing
    ? "To place the template again, tick Reposition effect area and click Save Spell Glyph."
    : "Click Continue, then draw the glyph’s trigger area on the map.";
  if (centered && !edgeOrigin && ["circle","square"].includes(shape)) {
    return first + " The template centres on the glyph automatically.";
  }
  let step;
  if (shape === "line") step = centered
    ? "Move the pointer to aim the line from the glyph, then click to confirm."
    : "Click the starting point, move the pointer to aim the line, then click again to confirm. You can also drag from start to finish.";
  else if (edgeOrigin || (shape === "cone" && centered)) step = "Click in the direction the spell should travel from the glyph.";
  else if (shape === "cone") step = "Press and hold at the cone’s tip, drag to aim, then release to confirm.";
  else step = "Click the map where you want the centre of the template.";
  return first + " " + step + " Press Escape to cancel placement.";
}

function isLightningBolt(spell) {
  return [spell?.system?.identifier,spell?.name].some(value => /^lightning[\s-]*bolt$/i.test(value?.trim() ?? ""));
}

function defaultsForSpell(spell, sceneUnits) {
  const getTemplate = target => target?.template ?? target;
  const itemTemplate = getTemplate(spell.system?.target);
  const activities = Object.values(spell.system?.activities ?? {});
  const hasArea = template => Object.hasOwn(areaForTemplate, template?.type);
  const override = activities.find(activity => activity.target?.override && hasArea(getTemplate(activity.target)));
  const activityArea = activities.find(activity => activity.target?.override !== false && hasArea(getTemplate(activity.target)));
  let template = override ? getTemplate(override.target)
    : hasArea(itemTemplate) ? itemTemplate : getTemplate(activityArea?.target);
  if (isLightningBolt(spell)) {
    const line = [template,itemTemplate,...activities.map(a => getTemplate(a.target))]
      .find(t => ["line","ray"].includes(t?.type));
    template = {type:"line",units:line?.units || "ft",size:line?.size || line?.value,width:line?.width};
  }
  const unitInMeters = {ft:0.3048, feet:0.3048, foot:0.3048, m:1, meter:1, meters:1, metre:1, metres:1, mi:1609.344, km:1000};
  const from = unitInMeters[String(template?.units ?? "").trim().toLowerCase()];
  const to = unitInMeters[String(sceneUnits ?? "").trim().toLowerCase()];
  const toSceneUnits = value => {
    const number = Number(value);
    if (!Number.isFinite(number) || number <= 0) return "";
    return from && to && from !== to ? Number((number * from / to).toPrecision(10)) : number;
  };
  const feet = n => to ? Number((n * 0.3048 / to).toPrecision(10)) : n;
  if (isLightningBolt(spell)) return {shape:"line",size:toSceneUnits(template.size) || feet(100),
    width:toSceneUnits(template.width) || feet(5)};
  const shape = hasArea(template) ? areaForTemplate[template.type] : "none";
  return {
    shape,
    size: shape === "none" ? 15 : toSceneUnits(template.size || template.value),
    width: toSceneUnits(template?.width) || 5
  };
}

async function spellChoices() {
  const choices = [...game.items].filter(item => item.type === "spell")
    .map(item => ({uuid:item.uuid, name:item.name, source:"World Items", automation:automationLabel(item.toObject())}));
  const packs = [...game.packs].filter(pack => pack.documentName === "Item");
  const indexes = await Promise.allSettled(packs.map(pack => pack.getIndex({fields:[
    "type", "system.activities", "flags.chris-premades.info.identifier", "flags.gambits-premades.gpsUuid",
    "flags.midi-qol.onUseMacroName", "_stats.compendiumSource"
  ]})));
  for (const [index, result] of indexes.entries()) {
    if (result.status !== "fulfilled") continue;
    const pack = packs[index];
    for (const item of result.value) {
      if (item.type === "spell") choices.push({
        uuid:item.uuid ?? `Compendium.${pack.collection}.Item.${item._id}`, name:item.name, source:pack.title,
        automation:automationLabel(item, pack.collection)
      });
    }
  }
  return choices.sort((a,b) => a.name.localeCompare(b.name) || a.source.localeCompare(b.source));
}

export function configureSpellTrap(existing = {}, {editing = false} = {}) {
  let spell = existing.spell ?? null;
  let choices;
  let loading = false;
  const sceneUnits = canvas.scene?.grid?.units;
  const initial = isLightningBolt(spell) && existing.area?.shape !== "line"
    ? defaultsForSpell(spell,sceneUnits) : existing.area ?? defaultsForSpell(spell ?? {}, sceneUnits);
  const position = existing.area ? existing.area.position ?? "point" : "tile";
  const options = Object.entries(areaTypes).map(([value,label]) =>
    `<option value="${value}" ${value === initial.shape ? "selected" : ""}>${label}</option>`).join("");
  const methods = [["motionSensor","Motion sensor"], ["pressurePlate","Pressure plate"], ["manual","Manual only"]];
  return foundry.applications.api.DialogV2.wait({
    ...trapDialog(500),
    window:{title:editing ? "Edit Spell Glyph" : "Choose Trap Spell"}, rejectClose:false,
    content:`<div class="trap-spell-drop" data-spell-drop tabindex="0">
      <img data-spell-icon alt="" width="32" height="32" hidden><span data-spell-name></span>
      <span data-spell-automation hidden></span>
      <button type="button" data-spell-replace hidden>Replace Spell</button>
    </div>
    <div class="form-group"><label for="trap-spell-search">Find a spell</label><input id="trap-spell-search" type="search" placeholder="Search world items and compendiums"></div>
    <div data-spell-results></div>
    <div class="form-group"><label>Activation method</label><select name="method">${methods.map(([value,label]) =>
      `<option value="${value}" ${value === existing.activationMethod ? "selected" : ""}>${label}</option>`).join("")}</select></div>
    <div class="form-group"><label>Effect area</label><select name="shape">${options}</select></div>
    <div class="form-group" data-area-position><label for="trap-area-position">Area origin</label>
      <select id="trap-area-position" name="areaPosition">
        <option value="tile" ${position === "tile" ? "selected" : ""}>Start at glyph centre</option>
        <option value="point" ${position === "point" ? "selected" : ""}>Pick a point</option>
      </select>
    </div>
    <div class="ta-dimensions">
      <div class="form-group" data-spell-size><label>Size (scene units)</label><input name="size" type="number" min="0.01" step="any" required value="${escape(initial.size)}"></div>
      <div class="form-group" data-spell-width><label>Line width (scene units)</label><input name="width" type="number" min="0.01" step="any" required value="${escape(initial.width)}"></div>
    </div>
    ${editing ? '<div class="form-group" data-spell-position><label><input name="reposition" type="checkbox"> Reposition effect area</label></div>' : ""}
    <p class="hint" data-placement-hint aria-live="polite"></p>
    <div class="form-group"><label for="trap-spell-notes">GM notes</label><textarea id="trap-spell-notes" name="notes" rows="2">${escape(existing.notes)}</textarea></div>`,
    render:(_event, dialog) => {
      const root = dialog.element;
      const drop = root.querySelector("[data-spell-drop]");
      const name = root.querySelector("[data-spell-name]");
      const icon = root.querySelector("[data-spell-icon]");
      const automation = root.querySelector("[data-spell-automation]");
      const replace = root.querySelector("[data-spell-replace]");
      const search = root.querySelector("#trap-spell-search");
      const results = root.querySelector("[data-spell-results]");
      const shape = root.querySelector('[name="shape"]');
      const size = root.querySelector('[name="size"]');
      const width = root.querySelector('[name="width"]');
      const areaPosition = root.querySelector('[name="areaPosition"]');
      const refreshHint = () => {
        const hint = root.querySelector("[data-placement-hint]");
        hint.hidden = !spell;
        if (spell) hint.textContent = placementHint(shape.value, areaPosition.value === "tile",
          shape.value === "square" && isThunderwave(spell), editing);
      };
      areaPosition.addEventListener("change", refreshHint);
      const refreshArea = () => {
        refreshHint();
        size.disabled = shape.value === "none";
        width.disabled = shape.value !== "line";
        root.querySelector("[data-spell-size]").style.display = size.disabled ? "none" : "";
        root.querySelector("[data-spell-width]").style.display = width.disabled ? "none" : "";
        const fixedOrigin = shape.value === "square" && isThunderwave(spell);
        areaPosition.disabled = size.disabled || fixedOrigin;
        root.querySelector("[data-area-position]").style.display = areaPosition.disabled ? "none" : "";
        const position = root.querySelector("[data-spell-position]");
        if (position) {
          position.hidden = size.disabled;
          position.querySelector("input").checked = shape.value === "line" && isLightningBolt(spell);
        }
      };
      const refreshSpell = () => {
        name.textContent = spell?.name ?? "Drop a spell here";
        replace.hidden = !spell;
        icon.hidden = !spell?.img;
        if (spell?.img) icon.src = spell.img;
        const label = spell && automationLabel(spell);
        automation.hidden = !label;
        automation.textContent = label ? `★ ${label} automation` : "";
      };
      replace.addEventListener("click", () => search.focus());
      const select = async uuid => {
        try {
          const item = await fromUuid(uuid);
          if (item?.documentName !== "Item" || item.type !== "spell") throw new Error("Choose an Item of type Spell.");
          spell = item.toObject();
          if (item.uuid?.startsWith("Compendium.")) {
            spell._stats ??= {};
            spell._stats.compendiumSource = item.uuid;
          }
          const defaults = defaultsForSpell(spell, sceneUnits);
          shape.value = defaults.shape;
          size.value = defaults.size;
          width.value = defaults.width;
          search.value = "";
          results.replaceChildren();
          refreshSpell();
          refreshArea();
        } catch (error) { ui.notifications.warn(error.message); }
      };
      drop.addEventListener("dragover", event => event.preventDefault());
      drop.addEventListener("drop", event => {
        event.preventDefault();
        event.stopPropagation();
        let data;
        try { data = JSON.parse(event.dataTransfer.getData("text/plain")); }
        catch { return ui.notifications.warn("Drop a spell from Items or a compendium."); }
        if (data?.type === "Item" && data.uuid) void select(data.uuid);
        else ui.notifications.warn("Drop a spell from Items or a compendium.");
      });
      search.addEventListener("input", async () => {
        const showMatches = () => {
          const query = search.value.trim().toLowerCase();
          results.replaceChildren();
          if (!query) return;
          const matches = choices.filter(entry => entry.name.toLowerCase().includes(query)).slice(0, 60);
          if (!matches.length) {
            results.textContent = "No matching spells.";
            return;
          }
          const picker = document.createElement("select");
          picker.setAttribute("aria-label","Matching spells");
          picker.append(new Option("Choose a matching spell…",""));
          for (const entry of matches) {
            const label = entry.automation ? `★ ${entry.name} · ${entry.automation} automation · ${entry.source}` : `${entry.name} · ${entry.source}`;
            picker.append(new Option(label,entry.uuid));
          }
          picker.addEventListener("change", () => { if (picker.value) void select(picker.value); });
          results.append(picker);
        };
        if (choices) return showMatches();
        if (loading || !search.value.trim()) return;
        loading = true;
        results.textContent = "Loading spell index…";
        try { choices = await spellChoices(); showMatches(); }
        catch (error) { results.textContent = error.message; }
        finally { loading = false; }
      });
      shape.addEventListener("change",refreshArea);
      refreshSpell();
      refreshArea();
    },
    buttons:[
      {action:"save", label:editing ? "Save Spell Glyph" : "Continue", default:true, callback:(_event, button) => {
        if (!spell) throw new Error("Choose a spell first.");
        const {method,shape,size,width,notes,reposition,areaPosition} = button.form.elements;
        if (!button.form.reportValidity()) throw new Error("Enter valid area dimensions.");
        const edgeOrigin = shape.value === "square" && isThunderwave(spell);
        return {spell, activationMethod:method.value, notes:notes.value.trim(), reposition:!!reposition?.checked,
          area:{shape:shape.value, size:Number(size.value), width:Number(width.value),
            position:edgeOrigin ? "tile" : areaPosition.value, edgeOrigin}};
      }},
      ...(editing && spell ? [{action:"remove", label:"Remove Spell", callback:() => ({remove:true})}] : []),
      {action:"cancel", label:"Cancel", callback:() => null}
    ]
  });
}

export function spellAreaShape(area, origin, pointer, pixelsPerUnit) {
  const size = area.size * pixelsPerUnit;
  if (!(size > 0)) throw new Error("Enter a positive spell area size.");
  const {x,y} = origin;
  if (area.shape === "circle") return {type:"circle",x,y,radius:size,gridBased:false};
  if (area.shape === "square") {
    const half = size / 2;
    if (area.edgeOrigin) {
      const direction = Math.atan2(pointer.y-y,pointer.x-x);
      const dx = Math.cos(direction) * size;
      const dy = Math.sin(direction) * size;
      const sideX = -Math.sin(direction) * half;
      const sideY = Math.cos(direction) * half;
      return {type:"polygon",origin:{x,y},points:[
        x+sideX,y+sideY,x-sideX,y-sideY,
        x+dx-sideX,y+dy-sideY,x+dx+sideX,y+dy+sideY
      ]};
    }
    return {type:"polygon", origin:{x,y}, points:[x-half,y-half,x+half,y-half,x+half,y+half,x-half,y+half]};
  }
  const angle = Math.atan2(pointer.y-y,pointer.x-x);
  const along = (length,theta) => [x+length*Math.cos(theta),y+length*Math.sin(theta)];
  if (area.shape === "cone") {
    const halfAngle = Math.atan(0.5);
    const points = [x,y];
    for (let i=0; i<=12; i++) points.push(...along(size,angle-halfAngle+2*halfAngle*i/12));
    return {type:"polygon",origin:{x,y},points};
  }
  const halfWidth = area.width * pixelsPerUnit / 2;
  if (!(halfWidth > 0)) throw new Error("Enter a positive spell line width.");
  const [endX,endY] = along(size,angle);
  const dx = -Math.sin(angle)*halfWidth;
  const dy = Math.cos(angle)*halfWidth;
  return {type:"polygon",origin:{x,y},points:[x+dx,y+dy,endX+dx,endY+dy,endX-dx,endY-dy,x-dx,y-dy]};
}

async function trapCaster() {
  const existing = game.actors.find(actor => actor.getFlag(ID,"spellCaster"));
  if (existing) return existing;
  casterCreation ??= Promise.resolve().then(() => CONFIG.Actor.documentClass.create({
    name:"Spell Glyph", type:"npc",
    ownership:{default:CONST.DOCUMENT_OWNERSHIP_LEVELS.NONE},
    system:{
      details:{cr:5}, abilities:{int:{value:18}},
      attributes:{spellcasting:"int", hp:{value:1,max:1}}
    },
    flags:{[ID]:{spellCaster:true}}
  })).finally(() => { casterCreation = undefined; });
  return casterCreation;
}

async function runSpellAutomation(spell, targets, geometry, scene, {hideTemplateOnMap = false} = {}) {
  if (!game.users.activeGM?.isSelf || !usesMidiQol()) return;
  const midi = globalThis.MidiQOL ?? game.modules.get("midi-qol")?.api;
  if (typeof midi?.completeActivityUse !== "function" && typeof midi?.completeItemUse !== "function") return "api-unavailable";
  const provider = automationProvider(spell);
  if (provider && !game.modules.get(provider)?.active) return "provider-inactive";

  const caster = await trapCaster();
  if (!caster) throw new Error("Foundry could not create the spell trap actor.");
  const source = foundry.utils.deepClone(spell);
  source._id = foundry.utils.randomID();
  source.flags ??= {};
  source.flags["midi-qol"] ??= {};
  source.flags["midi-qol"].syntheticItem = true;
  source.system ??= {};
  // The stored spell is released by the glyph and has no slot on its automation actor.
  source.system.method = "atwill";
  source.system.prepared = 1;
  if (source.system.preparation) source.system.preparation = {...source.system.preparation, mode:"atwill", prepared:true};
  const item = new CONFIG.Item.documentClass(source,{parent:caster});
  item.prepareFinalAttributes?.();
  const activities = [...(item.system.activities ?? [])].filter(activity => activity.canUse);
  if (!activities.length) return "no-activity";
  const useActivity = activities.length === 1 && typeof midi.completeActivityUse === "function";
  if (!useActivity && typeof midi.completeItemUse !== "function") return "api-unavailable";
  if (geometry && !targets.length && activities.every(activity => activity.save)) return "no-targets";
  const isInstant = source.system.duration?.units === "inst"
    || [source.system.identifier,source.name].some(value => value?.trim().toLowerCase() === "fireball");
  let template;
  if (geometry) {
    // Midi-QOL waits for an area template even with automatic template creation disabled.
    // Give it a per-cast Region so undo and spell macros can never remove the glyph's saved footprint.
    const {LAYER,GAMEMASTER} = CONST.REGION_VISIBILITY;
    [template] = await scene.createEmbeddedDocuments("Region", [{
      ...foundry.utils.deepClone(geometry),name:spell.name,visibility:hideTemplateOnMap ? LAYER : GAMEMASTER
    }]);
    if (!template) throw new Error("Foundry could not create the glyph’s Midi-QOL template.");
  }
  const targetUuids = targets.map(token => token.uuid);
  const usage = {
    consume:false,
    create:{measuredTemplate:false},
    concentration:{begin:false},
    midiOptions:{
      spellLevel:Number(source.system.level) || 0,
      targetUuids,
      ignoreUserTargets:true,
      // Midi-QOL's area workflow starts from this snapshot instead of the direct-target list.
      workflowOptions:{targetConfirmation:"none",noConcentrationCheck:true,ignoreUserTargets:true,
        preSelectedTargetUuids:targetUuids,
        ...(template ? {templateUuid:template.uuid} : {})}
    }
  };
  const dialog = {configure:false};
  const message = {create:true};
  const hookName = "midi-qol.targetingComplete";
  const hook = geometry ? Hooks.on(hookName, workflow => {
    if (workflow.item?.uuid !== item.uuid || typeof workflow.setTargets !== "function") return;
    // Keep the glyph's Region targets when Midi-QOL finishes template targeting.
    workflow.setTargets(new Set(targets));
    workflow.workflowOptions.ignoreUserTargets = true;
  }) : null;
  let workflow;
  try {
    template?.updateShapeConstraints({save:true});
    workflow = useActivity
      ? await midi.completeActivityUse(activities[0],usage,dialog,message)
      : await midi.completeItemUse(item,{...usage,chooseActivity:activities.length > 1},dialog,message);
  } finally {
    if (hook !== null) Hooks.off(hookName,hook);
    if (template && (isInstant || !workflow || workflow.aborted || workflow.outcome === "invalid")
      && scene.regions.get(template.id) === template) {
      try { await template.delete(); }
      catch (error) {
        if (scene.regions.get(template.id) === template) {
          console.warn("Trap Animator | Could not remove the temporary spell Region",error);
        }
      }
    }
  }
  if (!workflow || (!useActivity && !workflow.activity)) return "unconfirmed";
  if (workflow.outcome === "manualSaves") return "manual-saves";
  return !workflow.aborted && workflow.outcome !== "invalid" ? "complete" : "unconfirmed";
}

export async function postSpellTrap({tile,tokens,action,behavior = null,noActor}) {
  behavior ??= await fromUuid(action.data.behaviorUuid);
  const payload = spellTrapPayload(behavior);
  const {spell,effectRegionId,notes} = payload;
  if (!behavior || behavior.disabled || behavior.scene !== tile.parent
    || ![tile.id,tile.uuid].includes(behavior.system.tileId)) return ui.notifications.warn("The spell trap configuration is no longer available.");
  if (!spell) return ui.notifications.warn("This trap has no spell attached.");
  const scene = tile.parent;
  const storedGeometry = spellEffectGeometry(payload,scene);
  if (effectRegionId && !storedGeometry) return ui.notifications.warn("The glyph’s effect area is missing. Use Edit Trap to place it again.");
  const geometry = storedGeometry ? constrainSpellGeometry(storedGeometry,payload.area) : null;
  const region = geometry ? new CONFIG.Region.documentClass({
    ...foundry.utils.deepClone(geometry), name:spell.name || "Spell Glyph Effect"
  },{parent:scene}) : null;
  region?.updateShapeConstraints();
  const levels = new Set(geometry?.levels ?? []);
  const targets = noActor ? [] : region ? [...scene.tokens].filter(token => {
    const levelId = token.level?.id ?? token.level;
    if (!token.actor || (levels.size && levelId && !levels.has(levelId))) return false;
    return token.testInsideRegion(region) || region.testPoint(token.getCenterPoint());
  })
    : tokens[0]?.actor ? [tokens[0]] : [];
  if (!noActor && !region && !targets.length) return ui.notifications.warn("This spell glyph needs one triggering token.");
  const visualLevels = Array.from(behavior.parent?.levels ?? []);
  const lightning = (!payload.area?.shape || payload.area.shape === "line")
    && lightningBoltAnimation(tile,spell,geometry,visualLevels);
  if (lightning) {
    await publishTrapAnimation(tile,lightning);
  } else if ((noActor || !await playGlyphWithAutomatedAnimations({tile,spell,tokens,targets,region})) && canPlayFreeJB2a()) {
    await publishTrapAnimation(tile,spellTrapAnimation(tile,spell,geometry,visualLevels));
  }
  if (noActor) return "Glyph triggered without targets";
  let automation;
  try { automation = await runSpellAutomation(spell,targets,geometry,scene,{hideTemplateOnMap:!!lightning}); }
  catch (error) {
    console.error("Trap Animator | Spell automation failed", error);
    automation = "unconfirmed";
  }
  if (automation === "complete" && !notes) return "Spell workflow completed";
  const description = spell.system?.description?.value ?? "";
  const content = await foundry.applications.ux.TextEditor.implementation.enrichHTML(description);
  const names = targets.map(token => escape(token.name)).join(", ") || "None";
  await CONFIG.ChatMessage.documentClass.create({
    content:trapCard(spell.name,`<p><strong>Targets:</strong> ${names}</p>${!automation
      ? "<p>Resolve this spell manually. Midi-QOL automation is inactive for traps.</p>" : automation === "unconfirmed"
      ? "<p>Midi-QOL did not confirm completion. Check the workflow before applying the spell manually.</p>"
      : automation === "api-unavailable" ? "<p>Midi-QOL’s spell workflow API is unavailable.</p>"
      : automation === "no-activity" ? "<p>The saved spell has no usable activity for Midi-QOL.</p>"
      : automation === "no-targets" ? "<p>No creatures were inside the glyph’s effect area, so no saves were requested.</p>"
      : automation === "manual-saves" ? "<p>Midi-QOL is set to handle saves manually. Use the save controls on its spell card.</p>"
      : automation === "provider-inactive" ? `<p>${automationProviders[automationProvider(spell)]} is inactive. Resolve this spell manually.</p>`
      : automation === "complete" ? "<p>Midi-QOL completed the spell workflow.</p>" : ""}${automation === "complete" ? "" : content}${notes ? `<p><strong>GM notes:</strong> ${escape(notes).replace(/\n/g,"<br>")}</p>` : ""}`),
    whisper:game.users.filter(user => user.isGM).map(user => user.id)
  });
  if (automation === "complete") return "Spell workflow completed";
  if (automation === "no-targets") return "No targets in the effect area";
  if (automation === "manual-saves") return "Awaiting manual saves on the Midi-QOL spell card";
  if (automation === "unconfirmed") return "Spell workflow unconfirmed. Check the spell card before retrying";
  return "Manual spell resolution required. See the spell card";
}

