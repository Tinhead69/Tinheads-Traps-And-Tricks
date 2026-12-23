import { pickPitLanding, parseLanding, movePitLanding } from "./pit-landing.mjs";
import { trapDialog } from "./trap-dialog.mjs";
import { sendSave, postDamage } from "./trap-chat.mjs";
import { pitSettings, pitEffects, SPIKE_SAVES } from "./trap-cards.mjs";
import { ACTIVATION_METHODS, MOVEMENT_WALL_RESTRICTION, SAVE_ABILITIES, getSaveAbility, registerTrapSettings, requiresGroundContact, usesMidiQol } from "./trap-settings.mjs";
import { proposeTrap, registerTrap } from "./trap-management.mjs";
import { FLOOR_PIT, openFloorPit, sceneDocumentById } from "./tile-snapshot.mjs";
import { fillCoverChoices, releaseCover, validateCover } from "./pit-cover.mjs";
import "./trap-creation.mjs";
import "./pivot-wall.mjs";
import "./rotating-torch.mjs";
import "./trap-markers.mjs";
import { migrateSpellGlyphs, postSpellTrap, spellTrapPayload } from "./spell-trap.mjs";
import { SLIDING_WALL, closeSlidingWall } from "./sliding-wall.mjs";
import { SUMMONING_TRAP, triggerSummoningTrap } from "./summoning-trap.mjs";
import { playFreeJB2a, playLightningBolt, publishTrapAnimation } from "./trap-effects.mjs";
import "./scene-menus.mjs";

const ID = "trap-animator";
const DART_TEXTURE = `modules/${ID}/art/dart.svg`;
const DEFAULT_SAVE_DC = 15;
const DART_WIDTH_PIXELS = 96;
const areaTraps = {
  swingingBlade: {name:"Swinging Blade", icon:"fa-axe", damage:"slashing"},
  wallPress: {name:"Wall Press", icon:"fa-compress", damage:"bludgeoning"},
  fallingCeiling: {name:"Falling Ceiling", icon:"fa-arrow-down", damage:"bludgeoning"}
};
const GAS_DURATION_ROUNDS = 3;

Hooks.once("init", () => {
  registerTrapSettings();
  const { RegionBehaviorType } = foundry.data.regionBehaviors;
  const { BooleanField, NumberField, StringField } = foundry.data.fields;
  const { TOKEN_MOVE_IN, TOKEN_MOVE_WITHIN, TOKEN_TURN_END } = CONST.REGION_EVENTS;
  const dartWall = `${ID}.dartWall`;
  const poisonGas = `${ID}.poisonGas`;
  const spellTrap = `${ID}.spellTrap`;
  const tileField = () => new StringField({
    initial: "", label: "Trigger tile ID or UUID", hint: "Use the ID or UUID of a tile in this scene."
  });
  const activationField = initial => new StringField({
    initial, choices:ACTIVATION_METHODS, label:"Activation method",
    hint:"Pressure plates require floor contact. Motion sensors detect movement at any elevation within the trigger region."
  });
  function onLanding(type, onEntry) {
    return function (event) {
      if (!game.users.activeGM?.isSelf || !requiresGroundContact(type, this.activationMethod)) return;
      const tile = sceneDocumentById(this.scene.tiles, this.tileId);
      const {token, movement} = event.data;
      if (!tile || !movement?.origin || movement.origin.elevation === tile.elevation
        || token.elevation !== tile.elevation) return;
      return onEntry.call(this, event);
    };
  }

  async function proposePit({data:{token, movement}}) {
    if (!game.users.activeGM?.isSelf) return;
    const {spikes, requestSave, saveDC, saveAbility, activationMethod} = this;
    const tile = sceneDocumentById(this.scene.tiles, this.tileId);
    if (!tile) return;
    await proposeTrap({tile,tokens:[token],movement,type:"pit",
      settings:{behaviorUuid:this.parent.uuid,...pitSettings(this),spikes,requestSave,saveDC,saveAbility,activationMethod}});
  }

  class FloorPit extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId: tileField(),
        activationMethod: activationField("pressurePlate"),
        requestSave: new BooleanField({ initial: true, label: "Request saving throw (D&D 5e)" }),
        saveAbility: new StringField({ initial:"dex", choices:SAVE_ABILITIES, label:"Saving throw ability" }),
        saveDC: new NumberField({ initial: DEFAULT_SAVE_DC, min: 1, integer: true, label: "Save DC" }),
        pitCover:new StringField({initial:"",label:"Pit destination",hint:"Select only the dedicated pit cover. Its entire surface opens. D&D 5e handles the fall and damage."}),
        pitLanding:new StringField({initial:"",label:"Custom landing",hint:"Choose a destination using the picker.",
          validate:value=>{try {parseLanding(value);return true;} catch {return false;}}}),
        pitDepth:new NumberField({initial:10,min:1,integer:true,label:"Pit depth (ft)"}),
        spikeDamage:new StringField({initial:"2d6",label:"Extra piercing damage",hint:"For spiked pits only. Example: 2d6 or 1d8+3.",validate:value=>{try {pitSettings({spikeDamage:value});return true;} catch {return false;}}}),
        spikeSave:new StringField({initial:"none",choices:SPIKE_SAVES,label:"Spike save"}),
        spikeDC:new NumberField({initial:15,min:1,integer:true,label:"Spike save DC",hint:"Used only when a spike save is selected."}),
        spikes: new BooleanField({
          initial: false, label: "Spiked pit", hint: "Reveal spikes when the pit opens."
        })
      };
    }

    static events = {
      [TOKEN_MOVE_IN]: proposePit,
      [TOKEN_MOVE_WITHIN]: onLanding("pit", proposePit)
    };
  }

  class DartWall extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId: tileField(),
        wallId: new StringField({ initial: "", label: "Launch wall ID or UUID" }),
        activationMethod: activationField("motionSensor"),
        requestSave: new BooleanField({ initial: true, label: "Request saving throw (D&D 5e)" }),
        saveAbility: new StringField({ initial:"dex", choices:SAVE_ABILITIES, label:"Saving throw ability" }),
        saveDC: new NumberField({ initial: DEFAULT_SAVE_DC, min: 1, integer: true, label: "Save DC" })
      };
    }

    static events = {
      [TOKEN_MOVE_IN]: async function ({ data }) {
        if (!game.users.activeGM?.isSelf) return;
        const tile = sceneDocumentById(this.scene.tiles, this.tileId);
        if (!tile) return;
        const wall = sceneDocumentById(this.scene.walls, this.wallId);
        if (this.wallId.trim() && !wall) {
          ui.notifications.warn("Trap Animator could not find the Dart Wall's launch wall in this scene.");
          return;
        }
        await proposeTrap({tile, tokens:[data.token], movement:data.movement, type:"dart", settings:{behaviorUuid:this.parent.uuid,wall:wall && {id:wall.uuid},requestSave:this.requestSave,saveDC:this.saveDC,saveAbility:this.saveAbility,activationMethod:this.activationMethod}});
      }
    };
  }

  class PoisonGas extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId: tileField(),
        areaRole: new StringField({initial:"legacy", choices:{legacy:"Combined",trigger:"Trigger",cloud:"Cloud"},label:"Region role"}),
        activationMethod: activationField("motionSensor"),
        requestSave: new BooleanField({ initial: true, label: "Request saving throw (D&D 5e)" }),
        saveAbility: new StringField({ initial:"con", choices:SAVE_ABILITIES, label:"Saving throw ability" }),
        saveDC: new NumberField({ initial: DEFAULT_SAVE_DC, min: 1, integer: true, label: "Save DC" })
      };
    }

    static events = {
      [TOKEN_MOVE_IN]: async function ({data}) {
        if (!game.users.activeGM?.isSelf || this.areaRole === "cloud") return;
        const tile = sceneDocumentById(this.scene.tiles, this.tileId);
        const combat = gasCombat(this.scene);
        if (!tile || gasIsActive(tile, combat, combat?.round)) return;
        await proposeTrap({
          tile, tokens:[data.token], movement:data.movement, type:"poisonGas",
          settings:{behaviorUuid:this.parent.uuid,requestSave:this.requestSave,saveDC:this.saveDC,saveAbility:this.saveAbility,activationMethod:this.activationMethod}
        });
      },
      [TOKEN_TURN_END]: async function ({data}) {
        if (!game.users.activeGM?.isSelf || data.skipped || this.areaRole === "trigger") return;
        const tile = sceneDocumentById(this.scene.tiles, this.tileId);
        if (tile && gasIsActive(tile, data.combat, data.round)) {
          await requestGasSave(data.token, tile.getFlag(ID, "gasCloud").settings,tile);
        }
      }
    };
  }

  async function proposeSpell({data:{token,movement}}) {
    if (!game.users.activeGM?.isSelf || this.activationMethod === "manual") return;
    const {spell,effectRegionId,effectGeometry} = spellTrapPayload(this.parent);
    if (!spell) return;
    const tile = sceneDocumentById(this.scene.tiles, this.tileId);
    if (!tile) return;
    await proposeTrap({tile,tokens:[token],movement,type:"spell",settings:{
      activationMethod:this.activationMethod, behaviorUuid:this.parent.uuid,
      spellName:spell.name, area:!!(effectGeometry || effectRegionId)
    }});
  }

  class SpellTrap extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId:tileField(),
        activationMethod:new StringField({
          initial:"motionSensor", choices:{...ACTIVATION_METHODS, manual:"Manual only"}, label:"Activation method"
        }),
        payload:new foundry.data.fields.ObjectField({initial:{}})
      };
    }

    static events = {
      [TOKEN_MOVE_IN]: proposeSpell,
      [TOKEN_MOVE_WITHIN]: onLanding("spell", proposeSpell)
    };
  }

  async function proposeWall({data:{token,movement}}) {
    if (!game.users.activeGM?.isSelf) return;
    const tile = sceneDocumentById(this.scene.tiles,this.tileId);
    if (tile) await proposeTrap({tile,tokens:[token],movement,type:"slidingWall",settings:{
      behaviorUuid:this.parent.uuid,activationMethod:this.activationMethod
    }});
  }

  class SlidingWall extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId:tileField(),
        diveMode:new StringField({initial:"jump",choices:{jump:"Standing long jump",half:"Half walking speed",fixed:"Fixed distance",none:"None"},label:"Reaction on success"}),
        diveFeet:new NumberField({initial:5,min:1,integer:true,label:"Fixed distance (ft)"}),
        diveMinimum:new BooleanField({initial:false,label:"Minimum 5 ft standing jump"}),
        barrier:new StringField({initial:"",label:"Barrier endpoints",hint:"Enter x1,y1,x2,y2 in scene pixels. The wall slides from the first endpoint."}),
        requestSave:new BooleanField({initial:true,label:"Request saves along the wall"}),
        saveAbility:new StringField({initial:"dex",choices:SAVE_ABILITIES,label:"Saving throw ability"}),
        saveDC:new NumberField({initial:DEFAULT_SAVE_DC,min:1,integer:true,label:"Save DC"}),
        activationMethod:activationField("pressurePlate")
      };
    }

    static events = {
      [TOKEN_MOVE_IN]:proposeWall,
      [TOKEN_MOVE_WITHIN]:onLanding("slidingWall",proposeWall)
    };
  }

  for (const [type,info] of Object.entries(areaTraps)) {
    async function proposeArea({data:{token,movement}}) {
      if (!game.users.activeGM?.isSelf) return;
      const tile = sceneDocumentById(this.scene.tiles,this.tileId);
      if (tile) await proposeTrap({tile,tokens:[token],movement,type,settings:{
        behaviorUuid:this.parent.uuid,activationMethod:this.activationMethod
      }});
    }
    class AreaTrap extends RegionBehaviorType {
      static defineSchema() {
        return {
          tileId:tileField(),
          activationMethod:activationField("pressurePlate"),
          requestSave:new BooleanField({initial:true,label:"Request saving throw (D&D 5e)"}),
          saveAbility:new StringField({initial:"dex",choices:SAVE_ABILITIES,label:"Saving throw ability"}),
          saveDC:new NumberField({initial:DEFAULT_SAVE_DC,min:1,integer:true,label:"Save DC"})
        };
      }
      static events = {
        [TOKEN_MOVE_IN]:proposeArea,
        [TOKEN_MOVE_WITHIN]:onLanding(type,proposeArea)
      };
    }
    const key = ID + "." + type;
    CONFIG.RegionBehavior.dataModels[key] = AreaTrap;
    CONFIG.RegionBehavior.typeLabels[key] = info.name;
    CONFIG.RegionBehavior.typeIcons[key] = "fa-solid " + info.icon;
  }

  async function proposeSummon({data:{token,movement}}) {
    if (!game.users.activeGM?.isSelf) return;
    const tile = sceneDocumentById(this.scene.tiles,this.tileId);
    if (tile) await proposeTrap({tile,tokens:[token],movement,type:"summoningTrap",settings:{
      behaviorUuid:this.parent.uuid,activationMethod:this.activationMethod
    }});
  }
  class SummoningTrap extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId:tileField(),
        activationMethod:activationField("motionSensor"),
        summon:new foundry.data.fields.ObjectField({initial:{}})
      };
    }
    static events = {
      [TOKEN_MOVE_IN]:proposeSummon,
      [TOKEN_MOVE_WITHIN]:onLanding("summoningTrap",proposeSummon)
    };
  }

  DartWall.events[TOKEN_MOVE_WITHIN] = onLanding("dart", DartWall.events[TOKEN_MOVE_IN]);
  PoisonGas.events[TOKEN_MOVE_WITHIN] = onLanding("poisonGas", PoisonGas.events[TOKEN_MOVE_IN]);

  Object.assign(CONFIG.RegionBehavior.dataModels, { [FLOOR_PIT]: FloorPit, [dartWall]: DartWall, [poisonGas]: PoisonGas, [spellTrap]:SpellTrap });
  Object.assign(CONFIG.RegionBehavior.typeLabels, { [FLOOR_PIT]: "Floor Pit", [dartWall]: "Dart Wall", [poisonGas]: "Poison Gas", [spellTrap]:"Spell Glyph" });
  Object.assign(CONFIG.RegionBehavior.typeIcons, { [FLOOR_PIT]: "fa-solid fa-square-caret-down", [dartWall]: "fa-solid fa-arrow-right", [poisonGas]: "fa-solid fa-cloud", [spellTrap]:"fa-solid fa-wand-sparkles" });
  CONFIG.RegionBehavior.dataModels[SLIDING_WALL] = SlidingWall;
  CONFIG.RegionBehavior.typeLabels[SLIDING_WALL] = "Sliding Wall";
  CONFIG.RegionBehavior.typeIcons[SLIDING_WALL] = "fa-solid fa-bars-staggered";
  CONFIG.RegionBehavior.dataModels[SUMMONING_TRAP] = SummoningTrap;
  CONFIG.RegionBehavior.typeLabels[SUMMONING_TRAP] = "Summoning Trap";
  CONFIG.RegionBehavior.typeIcons[SUMMONING_TRAP] = "fa-solid fa-hat-wizard";
});

Hooks.on("renderRegionBehaviorConfig", (app,html) => {
  if (app.document?.type !== FLOOR_PIT) return;
  const field = name => html.querySelector('[name="system.'+name+'"]');
  const spikes = field("spikes"), save = field("spikeSave");
  if (!spikes || !save) return;
  const input = field("pitCover");
  const cover = document.createElement("select");
  if (input) {
    const scene = app.document.parent.parent;
    const tile = sceneDocumentById(scene.tiles,app.document.system.tileId);
    cover.name = input.name;
    fillCoverChoices(cover,scene,tile?.getFlag(ID,"baseSnapshot")?.levelId ?? canvas.level?.id,
      tile?.elevation ?? canvas.level?.elevation.bottom,app.document.system.pitCover);
    input.replaceWith(cover);
  }
  const landing=field("pitLanding");
  if (landing) {
    const row=landing.closest(".form-group");
    landing.type="hidden";
    const choose=document.createElement("button"), clear=document.createElement("button"), label=document.createElement("span");
    choose.type=clear.type="button"; choose.textContent="Choose landing"; clear.textContent="Clear";
    const describe=()=>{label.textContent=landing.value ? "Custom landing selected" : "No custom landing"; clear.disabled=!landing.value;};
    choose.addEventListener("click",async()=>{
      try {
        const value=await pickPitLanding(landing.value);
        if (value) {landing.value=value; cover.value=""; describe(); refresh();}
      } catch(error) {ui.notifications.error(error.message);}
    });
    clear.addEventListener("click",()=>{landing.value="";describe();refresh();});
    row.append(label,choose,clear); describe();
  }
  const refresh = () => {
    if (cover.value && landing) landing.value="";
    const depth = field("pitDepth")?.closest(".form-group");
    if (depth) depth.style.display = cover.value ? "none" : "";
    const spikeToggle = spikes.closest(".form-group");
    if (spikeToggle) spikeToggle.style.display = cover.value ? "none" : "";
    if (cover.value) spikes.checked = false;
    for (const key of ["spikeSave","spikeDamage","spikeDC"]) {
      const row = field(key)?.closest(".form-group");
      if (row) row.style.display = spikes.checked && (key !== "spikeDC" || save.value !== "none") ? "" : "none";
    }
  };
  spikes.addEventListener("change",refresh);
  cover.addEventListener("change",refresh);
  save.addEventListener("change",refresh);
  refresh();
});

Hooks.once("setupTileActions", (tiles) => {
  tiles.registerTileGroup(ID, "Trap Animator");
  tiles.registerTileAction(ID, "pitTrap", {
    name: "Pit Trap",
    ctrls: [
      {id:"pitDepth",name:"Pit depth (ft)",type:"number",min:1,step:1,defvalue:10},
      {id:"spikeDamage",name:"Extra piercing damage",type:"text",defvalue:"2d6"},
      {id:"spikeSave",name:"Spike save",type:"list",list:()=>SPIKE_SAVES,defvalue:"none"},
      {id:"spikeDC",name:"Spike save DC (if applicable)",type:"number",min:1,step:1,defvalue:15},
      { id: "spikes", name: "Spiked pit", type: "checkbox", defvalue: false,
        help: "Reveal spikes when the captured floor cover opens." },
      { id:"activationMethod", name:"Activation method", type:"list", list:() => ACTIVATION_METHODS, defvalue:"pressurePlate" },
      { id:"requestSave", name:"Request saving throw", type:"checkbox", defvalue:true },
      { id:"saveAbility", name:"Saving throw ability", type:"list", list:() => SAVE_ABILITIES, defvalue:"dex" },
      { id:"saveDC", name:"Save DC", type:"number", min:1, step:1, defvalue:DEFAULT_SAVE_DC }
    ],
    fn: args => proposeTrap({...args,type:"pit",settings:args.action.data ?? {}}),
    content: async () => '<span class="action-style">Pit Trap</span>'
  });
  tiles.registerTileAction(ID, "dartWall", {
    name: "Dart Wall",
    ctrls: [
      {
        id: "wall",
        name: "Launch Wall",
        type: "select",
        subtype: "entity",
        options: { show: [] },
        defaultType: "walls",
        restrict: (entity) => entity instanceof foundry.canvas.placeables.Wall,
        placeholder: "Select a wall on the scene",
        help: "The volley starts at the midpoint of this wall segment."
      },
      { id: "originX", name: "Launch X", type: "number", defvalue: "",
        help: "Used when no wall is selected. Leave both coordinates blank to fire from the midpoint of the tile’s left edge." },
      { id: "originY", name: "Launch Y", type: "number", defvalue: "" },
      { id:"activationMethod", name:"Activation method", type:"list", list:() => ACTIVATION_METHODS, defvalue:"motionSensor" },
      { id: "requestSave", name: "Request saving throw", type: "checkbox", defvalue: true,
        conditional: () => game.system.id === "dnd5e" },
      { id:"saveAbility", name:"Saving throw ability", type:"list", list:() => SAVE_ABILITIES, defvalue:"dex",
        conditional: () => game.system.id === "dnd5e" },
      { id: "saveDC", name: "Save DC", type: "number", min: 1, step: 1, defvalue: DEFAULT_SAVE_DC,
        conditional: () => game.system.id === "dnd5e" }
    ],
    fn: args => proposeTrap({...args,type:"dart",settings:args.action.data ?? {}}),
    content: async () => '<span class="action-style">Dart Wall</span>'
  });
});

Hooks.once("ready", () => {
  if (game.users.activeGM?.isSelf) {
    migrateSpellGlyphs().catch(error => {
      console.error("Trap Animator | Could not migrate spell glyphs", error);
      ui.notifications.error("Trap Animator could not migrate all spell glyphs.");
    });
    constrainExistingGasRegions().catch(error => {
      console.error("Trap Animator | Could not constrain existing gas regions", error);
      ui.notifications.error("Trap Animator could not apply wall constraints to all existing gas regions.");
    });
  }
});

Hooks.on("updateTile", (tile, changes, _options, userId) => {
  const effect = changes.flags?.[ID]?.animation;
  if (!effect?.id || !game.users.get(userId)?.isGM) return;
  void playOnViewedScene({...effect, sceneId:tile.parent.id,tileId:tile.id});
});

async function constrainExistingGasRegions() {
  for (const scene of game.scenes) {
    const updates = [];
    for (const region of scene.regions) {
      if (region.restriction?.enabled && region.restriction.type === MOVEMENT_WALL_RESTRICTION.type) continue;
      const isGasArea = [...region.behaviors].some(behavior =>
        behavior.type === `${ID}.poisonGas` && behavior.system.areaRole !== "trigger");
      if (isGasArea) updates.push({_id:region.id, restriction:{...MOVEMENT_WALL_RESTRICTION}});
    }
    if (updates.length) await scene.updateEmbeddedDocuments("Region", updates);
  }
}

Hooks.on("renderChatMessageHTML", (message, html) => {
  const tokenUuid = message.getFlag(ID, "saveToken");
  const dc = getSaveDC(message.getFlag(ID, "saveDC"));
  const button = html.querySelector("[data-trap-animator-save]");
  if (!tokenUuid || !button || game.system.id !== "dnd5e") return;

  button.addEventListener("click", async () => {
    button.disabled = true;
    try {
      const token = await fromUuid(tokenUuid);
      const actor = token?.actor;
      if (!actor?.isOwner || typeof actor.rollSavingThrow !== "function") {
        ui.notifications.warn("You need ownership of the triggering character to roll this save.");
        return;
      }
      await actor.rollSavingThrow({ ability: getSaveAbility(message.getFlag(ID,"saveAbility")), target: dc });
    } catch (error) {
      console.error("Trap Animator | Saving throw failed", error);
      ui.notifications.error("The trap saving throw could not be rolled.");
    } finally {
      button.disabled = false;
    }
  });
});

async function triggerDartWall({ tile, tokens = [], action, noActor }) {
  const scene = tile.parent;
  const gridSize = scene.dimensions.size;
  const settings = action.data ?? {};
  const wallUuid = settings.wall?.id;
  const wall = wallUuid ? scene.walls.get(wallUuid.split(".").at(-1)) : null;
  if (wallUuid && wall?.uuid !== wallUuid) {
    ui.notifications.warn("Trap Animator could not find the launch wall. Reopen the Dart Wall action and select a wall on this scene.");
    return;
  }
  const x = parseCoordinate(settings.originX);
  const y = parseCoordinate(settings.originY);
  // Foundry's tile position is its anchor. The shape supplies the actual scene center.
  const tileCenter = tile.shape.center;
  const halfWidth = Math.abs(tile.width) / 2;
  const rotation = tile.rotation * Math.PI / 180;
  const fallback = Number.isFinite(x) && Number.isFinite(y)
    ? { x, y }
    : {
      x: tileCenter.x - halfWidth * Math.cos(rotation),
      y: tileCenter.y - halfWidth * Math.sin(rotation)
    };

  let launch = fallback;
  let wallSpread;
  if (wall) {
    const [x0, y0, x1, y1] = wall.c;
    const dx = x1 - x0;
    const dy = y1 - y0;
    const length = Math.hypot(dx, dy);
    const spread = length ? Math.min(gridSize * 0.14 / length, 0.5) : 0;
    launch = { x: x0 + dx / 2, y: y0 + dy / 2 };
    wallSpread = { x: dx * spread, y: dy * spread };
  }

  if (noActor) {
    await publishTrapAnimation(tile, {sceneId:scene.id, origin:launch, wallSpread,
      target:{x:tileCenter.x,y:tileCenter.y,elevation:tile.elevation ?? 0},
      noActor:true,levels:Array.from(tile.levels ?? [])});
    return;
  }
  for (const token of new Set(tokens)) {
    if (!(token instanceof CONFIG.Token.documentClass) || token.parent !== scene) continue;
    const center = token.getCenterPoint();
    const target = center;
    const effect = { sceneId: scene.id, tokenId: token.id, origin: launch, target, wallSpread };
    await publishTrapAnimation(tile, effect);

    if (game.system.id === "dnd5e" && (settings.requestSave ?? true)) {
      await requestSavingThrow(token, getSaveDC(settings.saveDC), "Dart Wall", settings.saveAbility,null,tile);
    }
  }
}

function parseCoordinate(value) {
  if (value == null || String(value).trim() === "") return NaN;
  return Number(value);
}

function getSaveDC(value) {
  const dc = typeof value === "string" ? Number(value) : value;
  return Number.isSafeInteger(dc) && dc > 0 ? dc : DEFAULT_SAVE_DC;
}

async function requestSavingThrow(token, dc, name = "Dart Wall", saveAbility = "dex", damage = null, tile = null, options = {}) {
  const ability = getSaveAbility(saveAbility);
  const parts = damage ? [damage].flat() : [];
  if (!token.actor?.system.abilities?.[ability]) return;
  const midi = !options.wall && usesMidiQol() && typeof globalThis.MidiQOL?.completeActivityUse==="function"
    ? ()=>requestMidiSave(token,name,ability,dc) : null;
  return sendSave(token,tile,name,ability,dc,parts,midi,options);
}

// Midi-QOL handles saves and owner prompts. Leave damage out of the activity
// so no automatic damage is applied before the GM approves the public card.
async function requestMidiSave(token, name, ability, dc) {
    const midi = globalThis.MidiQOL;
    const activityId = foundry.utils.randomID();
    const item = new CONFIG.Item.documentClass({
      _id:foundry.utils.randomID(), name, type:"feat",
      system:{activities:{[activityId]:{
        _id:activityId, name, type:"save",
        target:{affects:{type:"creature",count:"1"}},
        save:{ability:[ability],dc:{calculation:"",formula:String(dc)}}
      }}}
    },{parent:token.actor});
    const activity = item.system.activities.get(activityId);
    return midi.completeActivityUse(activity,{
      consume:false,
      create:{measuredTemplate:false},
      midiOptions:{
        targetUuids:[token.uuid],
        ignoreUserTargets:true,
        workflowOptions:{targetConfirmation:"none",noOnUseMacro:true}
      }
    },{configure:false},{create:true});
}

async function playOnViewedScene(effect) {
  if (!canvas.ready || !effect || canvas.scene.id !== effect.sceneId) return;
  if (effect.type === "lightningBolt") {
    try { await playLightningBolt(effect); }
    catch (error) { console.error("Trap Animator | Lightning Bolt animation failed",error); }
    return;
  }
  if (effect.type === "jb2a") {
    try { await playFreeJB2a(effect); }
    catch (error) { console.error("Trap Animator | JB2A animation failed", error); }
    return;
  }
  if (effect.type === "wallPress" || effect.type === "fallingCeiling") {
    try { await playCrush(effect); }
    catch (error) { console.error("Trap Animator | Crush animation failed",error); }
    return;
  }
  if (effect.type === "swingingBlade") {
    try { await playSwingingBlade(effect); }
    catch (error) { console.error("Trap Animator | Blade animation failed",error); }
    return;
  }
  if (effect.type === "poisonGas") {
    try { await playGasCloud(effect); }
    catch (error) { console.error("Trap Animator | Gas animation failed", error); }
    return;
  }
  const { origin, target, tokenId, wallSpread } = effect;
  const token = tokenId ? canvas.scene.tokens.get(tokenId) : null;
  if (!token && !effect.noActor) return;
  if (effect.noActor && effect.levels?.length && !effect.levels.includes(canvas.level?.id)) return;
  const scene = canvas.scene;
  const level = canvas.level;
  await token?.object?.movementAnimationPromise;
  if (!canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  if (token && !game.user.isGM && (token.hidden || (!token.isOwner && !token.object?.isVisible))) return;
  if (![origin?.x, origin?.y, target?.x, target?.y, target?.elevation].every(Number.isFinite)) return;

  const spread = [wallSpread?.x, wallSpread?.y].every(Number.isFinite) ? wallSpread : undefined;
  playVolley(origin, target, canvas.dimensions.size, spread).catch((error) => {
    console.error("Trap Animator | Dart volley failed", error);
  });
}

async function playCrush({tileId,levels,type}) {
  if (levels.length && !levels.includes(canvas.level?.id)) return;
  const tile = canvas.scene.tiles.get(tileId);
  if (!tile) return;
  const root = new PIXI.Container();
  const {x,y} = tile.shape.center;
  root.position.set(x,y);
  root.eventMode = "none";
  const vertical = Math.abs(tile.width) > Math.abs(tile.height);
  root.rotation = tile.rotation * Math.PI / 180 + (vertical ? Math.PI/2 : 0);
  const w = Math.abs(vertical ? tile.height : tile.width);
  const h = Math.abs(vertical ? tile.width : tile.height);
  if (!w || !h) return;
  function slab(width) {
    const g = new PIXI.Graphics();
    const edge = Math.min(width,h)*0.06;
    g.lineStyle(2,0x242329).beginFill(0x57565b).drawRect(-width/2,-h/2,width,h).endFill();
    const rows = Math.min(24,Math.ceil(h/60));
    const cols = Math.min(12,Math.ceil(width/90));
    const dx = (width-2*edge)/cols, dy = (h-2*edge)/rows;
    for (let i=0;i<cols;i++) for (let j=0;j<rows;j++) {
      const left = -width/2+edge+i*dx, top = -h/2+edge+j*dy;
      g.lineStyle(2,0x38363a).beginFill((i+j)%2 ? 0x898680 : 0x99948c)
        .drawRect(left,top,dx,dy).endFill();
      g.lineStyle(1,0xd9d3c6).moveTo(left,top+dy).lineTo(left,top).lineTo(left+dx,top);
    }
    root.addChild(g);
    return g;
  }
  const animation = foundry.canvas.animation.CanvasAnimation;
  try {
    canvas.primary.addChild(root);
    if (type === "wallPress") {
      const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(-w/2,-h/2,w,h).endFill();
      root.addChild(mask);
      const walls = [-1,1].map(side => {
        const parent = slab(w/2);
        parent.mask = mask;
        parent.x = side*w*0.70;
        return {parent,attribute:"x",to:side*w/4};
      });
      await animation.animate(walls,{duration:950,easing:animation.easeInOutCosine});
    } else {
      const stone = slab(w);
      stone.scale.set(1.35);
      stone.alpha = 0.12;
      await animation.animate([{parent:stone,attribute:"alpha",to:1},
        ...["x","y"].map(attribute => ({parent:stone.scale,attribute,to:1}))],
        {duration:650,easing:t=>t*t});
    }
    if (!root.destroyed) await animation.animate([{parent:root,attribute:"alpha",to:0}],{duration:450});
  } finally { if (!root.destroyed) root.destroy({children:true}); }
}

async function playSwingingBlade({tileId,levels}) {
  if (levels.length && !levels.includes(canvas.level?.id)) return;
  const tile = canvas.scene.tiles.get(tileId);
  if (!tile) return;
  const {x,y} = tile.shape.center;
  const wide = Math.abs(tile.width) >= Math.abs(tile.height);
  const length = Math.max(Math.abs(tile.width),Math.abs(tile.height));
  const breadth = Math.min(Math.abs(tile.width),Math.abs(tile.height));
  if (!length || !breadth) return;
  const root = new PIXI.Container();
  root.position.set(x,y);
  root.rotation = tile.rotation * Math.PI / 180 + (wide ? 0 : Math.PI/2);
  root.eventMode = "none";
  const mask = new PIXI.Graphics().beginFill(0xffffff).drawRect(-length/2,-breadth/2,length,breadth).endFill();
  const blade = new PIXI.Graphics();
  blade.lineStyle(2,0x353843).beginFill(0xb6c4d4)
    .drawPolygon([-4,-breadth/2,5,-breadth/2,10,breadth/3,0,breadth/2,-10,breadth/3]).endFill();
  blade.lineStyle(2,0xeef4ff).moveTo(1,-breadth/3).lineTo(4,breadth/4);
  blade.x = -length/2;
  blade.rotation = 0.35;
  blade.mask = mask;
  root.addChild(mask,blade);
  try {
    canvas.primary.addChild(root);
    await foundry.canvas.animation.CanvasAnimation.animate([
      {parent:blade,attribute:"x",to:length/2},
      {parent:blade,attribute:"rotation",to:-0.35}
    ],{duration:700,easing:foundry.canvas.animation.CanvasAnimation.easeInOutCosine});
  } finally { if (!root.destroyed) root.destroy({children:true}); }
}

async function playGasCloud({tileId, regionIds}) {
  const tile = canvas.scene.tiles.get(tileId);
  if (!tile) return;
  const regions = regionIds.map(id => canvas.scene.regions.get(id)).filter(region => {
    if (!region) return false;
    const levels = Array.from(region.levels ?? []);
    return !levels.length || levels.includes(canvas.level?.id);
  });
  if (!regions.length) return;
  const {x, y} = tile.shape.center;
  const mask = new PIXI.Graphics();
  let radius = 0;
  mask.beginFill(0xffffff);
  for (const {triangulation:{indices, vertices}} of regions) {
    for (let i = 0; i < vertices.length; i += 2) {
      radius = Math.max(radius, Math.hypot(vertices[i] - x, vertices[i + 1] - y));
    }
    for (let i = 0; i < indices.length; i += 3) {
      const a = 2 * indices[i], b = 2 * indices[i + 1], c = 2 * indices[i + 2];
      mask.drawPolygon([vertices[a], vertices[a + 1], vertices[b], vertices[b + 1], vertices[c], vertices[c + 1]]);
    }
  }
  mask.endFill();
  if (!radius) {
    mask.destroy();
    return;
  }

  const image = document.createElement("canvas");
  image.width = image.height = 128;
  const context = image.getContext("2d");
  const gradient = context.createRadialGradient(64, 64, 0, 64, 64, 64);
  gradient.addColorStop(0, "rgba(185, 211, 106, 0.85)");
  gradient.addColorStop(0.5, "rgba(119, 157, 60, 0.60)");
  gradient.addColorStop(1, "rgba(96, 128, 54, 0)");
  context.fillStyle = gradient;
  context.fillRect(0, 0, 128, 128);
  const texture = PIXI.Texture.from(image);
  const effect = new PIXI.Container();
  const cloud = new PIXI.Container();
  effect.eventMode = "none";
  cloud.position.set(x, y);
  cloud.scale.set(0.04);
  cloud.alpha = 0.2;
  effect.addChild(mask, cloud);
  cloud.mask = mask;
  const {CanvasAnimation} = foundry.canvas.animation;

  try {
    for (let i = 0; i < 13; i++) {
      const puff = new PIXI.Sprite(texture);
      puff.anchor.set(0.5);
      const angle = i * 2.39996;
      const distance = radius * 0.62 * Math.sqrt(i / 12);
      puff.position.set(Math.cos(angle) * distance, Math.sin(angle) * distance);
      puff.width = puff.height = radius * (i === 0 ? 2 : 0.85);
      cloud.addChild(puff);
    }
    canvas.primary.addChild(effect);
    await CanvasAnimation.animate([
      {parent:cloud.scale, attribute:"x", to:1},
      {parent:cloud.scale, attribute:"y", to:1},
      {parent:cloud, attribute:"alpha", to:0.85}
    ], {duration:1200});
    if (!cloud.destroyed) {
      await CanvasAnimation.animate([{parent:cloud, attribute:"alpha", to:0}], {duration:1800});
    }
  } finally {
    if (!effect.destroyed) effect.destroy({children:true});
    texture.destroy(true);
  }
}

async function playVolley(origin, target, gridSize, wallSpread) {
  const dx = target.x - origin.x;
  const dy = target.y - origin.y;
  const distance = Math.hypot(dx, dy);
  if (!Number.isFinite(distance) || distance < 1) return;

  const scene = canvas.scene;
  const level = canvas.level;
  const layer = canvas.interface;
  const texture = await foundry.canvas.loadTexture(DART_TEXTURE);
  if (!texture?.width) throw new Error("Dart texture could not be loaded.");

  const spreadX = -dy / distance * gridSize * 0.14;
  const spreadY = dx / distance * gridSize * 0.14;
  const duration = Math.min(650, Math.max(180, 110 * distance / gridSize));
  const { CanvasAnimation } = foundry.canvas.animation;

  const canPlay = () => canvas.ready && canvas.scene === scene && canvas.level === level
    && canvas.interface === layer && !layer.destroyed;
  if (!canPlay()) return;

  await Promise.all([-1, 0, 1].map(async (lane, index) => {
    if (index) await new Promise(resolve => setTimeout(resolve, index * 70));
    if (!canPlay()) return;

    const startX = origin.x + lane * (wallSpread?.x ?? spreadX);
    const startY = origin.y + lane * (wallSpread?.y ?? spreadY);
    const endX = target.x + lane * spreadX * 0.35;
    const endY = target.y + lane * spreadY * 0.35;
    const dart = new PIXI.Sprite(texture);
    dart.eventMode = "none";
    dart.anchor.set(0.5);
    dart.scale.set(DART_WIDTH_PIXELS / texture.width);
    dart.position.set(startX, startY);
    dart.rotation = Math.atan2(endY - startY, endX - startX);

    // The interface group renders above Foundry's wall, lighting, and fog effects.
    try {
      layer.addChild(dart);
      await CanvasAnimation.animate([
        { parent: dart, attribute: "x", to: endX },
        { parent: dart, attribute: "y", to: endY }
      ], { duration, easing: t => t });
    } finally {
      if (!dart.destroyed) dart.destroy();
    }
  }));
}

function gasCombat(scene) {
  const combat = game.combat;
  return combat?.started && (!combat.scene || combat.scene.id === scene.id) ? combat : undefined;
}

function gasIsActive(tile, combat, round) {
  const cloud = tile.getFlag(ID, "gasCloud");
  return !!combat && !!cloud && !tile.getFlag(ID, "disarmed")
    && cloud.generation === (tile.getFlag(ID, "disarmGeneration") ?? 0)
    && cloud.combatId === combat.id && round >= cloud.startRound
    && round < cloud.startRound + GAS_DURATION_ROUNDS;
}

async function requestGasSave(token, settings,tile) {
  if (game.system.id === "dnd5e" && (settings.requestSave ?? true)) {
    await requestSavingThrow(token, getSaveDC(settings.saveDC), "Poison Gas", settings.saveAbility ?? "con",null,tile);
  }
}

registerTrap("poisonGas", async ({tile, action, noActor}) => {
  const combat = gasCombat(tile.parent);
  if (gasIsActive(tile, combat, combat?.round)) return;
  const targets = new Set();
  const regionIds = [];
  for (const region of tile.parent.regions) {
    const matchesTrap = [...region.behaviors].some(behavior =>
      !behavior.disabled && behavior.type === `${ID}.poisonGas`
      && behavior.system.areaRole !== "trigger"
      && [tile.id, tile.uuid].includes(behavior.system.tileId));
    if (matchesTrap) {
      regionIds.push(region.id);
      for (const token of region.tokens) targets.add(token);
    }
  }
  const settings = action.data;
  if (combat && !noActor) {
    await tile.setFlag(ID, "gasCloud", {
      combatId:combat.id, startRound:combat.round,
      generation:tile.getFlag(ID, "disarmGeneration") ?? 0, settings
    });
  }
  if (regionIds.length) {
    const effect = {type:"poisonGas", sceneId:tile.parent.id, tileId:tile.id, regionIds};
    await publishTrapAnimation(tile, effect);
  }
  if (!noActor) for (const token of targets) await requestGasSave(token, settings,tile);
});

registerTrap("dart", triggerDartWall);
registerTrap("spell", postSpellTrap);
registerTrap("slidingWall", context=>closeSlidingWall(context,(token,settings,tile)=>
  requestSavingThrow(token,getSaveDC(settings.saveDC),"Sliding Wall",settings.saveAbility ?? "dex",null,tile,{wall:true,dive:{mode:settings.diveMode ?? "jump",feet:settings.diveFeet ?? 5,minimum:!!settings.diveMinimum,barrier:settings.barrier}})));
registerTrap("summoningTrap", triggerSummoningTrap);
for (const [type,info] of Object.entries(areaTraps)) registerTrap(type, async ({tile,behavior,action,noActor}) => {
  const region = behavior.region;
  const levels = Array.from(region.levels ?? []);
  const targets = noActor ? [] : [...region.tokens].filter(token => token.actor);
  await publishTrapAnimation(tile,{type,levels});
  const settings = action.data;
  if (game.system.id === "dnd5e" && (settings.requestSave ?? true)) {
    for (const token of targets) await requestSavingThrow(token,getSaveDC(settings.saveDC),info.name,settings.saveAbility,
      {formula:"2d6",type:info.damage},tile);
  }
});
registerTrap("prepareCover", async ({tile,tokens,settings}) => {
  validateCover(tile,settings.pitCover);
  if (!tokens.length || !settings.requestSave) return true;
  const effects = pitEffects(settings);
  for (const token of tokens) {
    await requestSavingThrow(token,getSaveDC(settings.saveDC),"Pit cover",settings.saveAbility,effects.damage,tile);
  }
  return foundry.applications.api.DialogV2.wait({
    ...trapDialog(390),
    window:{title:"Resolve the pit save"},modal:false,rejectClose:false,
    content:"<p>Resolve the save and move anyone who escaped clear of the cover. Opening it removes support for everyone still on it. The GM can then click Falling to resolve each fall.</p>",
    buttons:[
      {action:"open",label:"Open cover",callback:()=>true},
      {action:"cancel",label:"Keep closed",default:true,callback:()=>false}
    ]
  });
});
registerTrap("pit", async ({tile,tokens,action}) => {
  const cover = action.data.pitCover;
  if (cover) {
    await openFloorPit(tile,false,cover);
    if (tile.getFlag(ID,"pitOpen")?.cover !== cover) throw new Error("Reset the pit and capture its base before triggering again.");
    await releaseCover(tile,cover);
    return;
  }
  if (!tile.getFlag(ID,"pitOpen")) await openFloorPit(tile, action.data.spikes ?? false);
  if (game.system.id !== "dnd5e") return;
  const settings = action.data;
  const effects = pitEffects(settings);
  for (const token of tokens) {
    if (settings.requestSave ?? true) {
      await requestSavingThrow(token,getSaveDC(settings.saveDC),(settings.spikes ? "Spiked Pit" : "Pit Trap")+" · "+effects.pitDepth+" ft",settings.saveAbility,effects.damage,tile,{pitLanding:settings.pitLanding});
    } else {
      let target=token;
      if (settings.pitLanding) {
        try { target=await movePitLanding(token,settings.pitLanding,tile.uuid,tile.getFlag(ID,"disarmGeneration") ?? 0); }
        catch (error) { ui.notifications.error(error.message); }
      }
      await postDamage(target,effects.damage);
      if (effects.spike) await requestSavingThrow(token,effects.spikeDC,"Pit Spikes",effects.spikeSave,effects.spike,tile);
    }
  }
});

registerTrap("pitSpikeSave", async ({tile,tokens,action}) => {
  const effects = pitEffects(action.data);
  if (effects.spike) await requestSavingThrow(tokens[0],effects.spikeDC,"Pit Spikes",effects.spikeSave,effects.spike,tile);
});
