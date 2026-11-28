import { SAVE_ABILITIES, getSaveAbility } from "./trap-settings.mjs";
import { proposeTrap, registerTrap } from "./trap-management.mjs";
import { FLOOR_PIT, openFloorPit, sceneDocumentById } from "./tile-snapshot.mjs";
import "./trap-creation.mjs";
import "./trap-markers.mjs";

const ID = "trap-animator";
const CHANNEL = `module.${ID}`;
const DART_TEXTURE = `modules/${ID}/art/dart.svg`;
const DEFAULT_SAVE_DC = 15;
const DART_WIDTH_PIXELS = 96;

Hooks.once("init", () => {
  const { RegionBehaviorType } = foundry.data.regionBehaviors;
  const { BooleanField, NumberField, StringField } = foundry.data.fields;
  const { TOKEN_MOVE_IN } = CONST.REGION_EVENTS;
  const dartWall = `${ID}.dartWall`;
  const tileField = () => new StringField({
    initial: "", label: "Trigger tile ID or UUID", hint: "Use the ID or UUID of a tile in this scene."
  });

  class FloorPit extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId: tileField(),
        requestSave: new BooleanField({ initial: true, label: "Request saving throw (D&D 5e)" }),
        saveAbility: new StringField({ initial:"dex", choices:SAVE_ABILITIES, label:"Saving throw ability" }),
        saveDC: new NumberField({ initial: DEFAULT_SAVE_DC, min: 1, integer: true, label: "Save DC" }),
        spikes: new BooleanField({
          initial: false, label: "Spiked pit", hint: "Reveal spikes when the pit opens."
        })
      };
    }

    static events = {
      [TOKEN_MOVE_IN]: async function ({data}) {
        if (!game.users.activeGM?.isSelf) return;
        const tile = sceneDocumentById(this.scene.tiles, this.tileId);
        if (tile) await proposeTrap({tile, tokens:[data.token], movement:data.movement, type:"pit", settings:{spikes:this.spikes,requestSave:this.requestSave,saveDC:this.saveDC,saveAbility:this.saveAbility}});
      }
    };
  }

  class DartWall extends RegionBehaviorType {
    static defineSchema() {
      return {
        tileId: tileField(),
        wallId: new StringField({ initial: "", label: "Launch wall ID or UUID" }),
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
        await proposeTrap({tile, tokens:[data.token], movement:data.movement, type:"dart", settings:{wall:wall && {id:wall.uuid},requestSave:this.requestSave,saveDC:this.saveDC,saveAbility:this.saveAbility}});
      }
    };
  }

  Object.assign(CONFIG.RegionBehavior.dataModels, { [FLOOR_PIT]: FloorPit, [dartWall]: DartWall });
  Object.assign(CONFIG.RegionBehavior.typeLabels, { [FLOOR_PIT]: "Floor Pit", [dartWall]: "Dart Wall" });
  Object.assign(CONFIG.RegionBehavior.typeIcons, { [FLOOR_PIT]: "fa-solid fa-square-caret-down", [dartWall]: "fa-solid fa-arrow-right" });
});

Hooks.once("setupTileActions", (tiles) => {
  tiles.registerTileGroup(ID, "Trap Animator");
  tiles.registerTileAction(ID, "pitTrap", {
    name: "Pit Trap",
    ctrls: [
      { id: "spikes", name: "Spiked pit", type: "checkbox", defvalue: false,
        help: "Reveal spikes when the captured floor cover opens." },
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
  game.socket.on(CHANNEL, playOnViewedScene);
});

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

async function triggerDartWall({ tile, tokens = [], action }) {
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

  for (const token of new Set(tokens)) {
    if (!(token instanceof CONFIG.Token.documentClass) || token.parent !== scene) continue;
    const center = token.getCenterPoint();
    const target = center;
    const effect = { sceneId: scene.id, tokenId: token.id, origin: launch, target, wallSpread };
    game.socket.emit(CHANNEL, effect);
    playOnViewedScene(effect);

    if (game.system.id === "dnd5e" && (settings.requestSave ?? true)) {
      await requestSavingThrow(token, getSaveDC(settings.saveDC), "Dart Wall", settings.saveAbility);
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

async function requestSavingThrow(token, dc, name = "Dart Wall", saveAbility = "dex") {
  const ability = getSaveAbility(saveAbility);
  const abilityName = SAVE_ABILITIES[ability];
  const actor = token.actor;
  if (typeof actor?.rollSavingThrow !== "function" || !actor.system.abilities?.[ability]) return;
  const whisper = game.users
    .filter((user) => user.isGM || actor.testUserPermission(user, "OWNER"))
    .map((user) => user.id);
  if (!whisper.length) return;

  const ChatMessage = CONFIG.ChatMessage.documentClass;
  await ChatMessage.create({
    speaker: ChatMessage.getSpeaker({ scene: token.parent, token, actor, alias: token.name }),
    content: `<p><strong>${name}</strong> &middot; Make a DC ${dc} ${abilityName} saving throw.</p>
      <button type="button" data-trap-animator-save>Roll ${abilityName} Save</button>`,
    whisper,
    flags: { [ID]: { saveToken: token.uuid, saveDC: dc, saveAbility: ability } }
  });
}

async function playOnViewedScene(effect) {
  if (!canvas.ready || !effect || canvas.scene.id !== effect.sceneId) return;
  const { origin, target, tokenId, wallSpread } = effect;
  const token = canvas.scene.tokens.get(tokenId);
  if (!token) return;
  const scene = canvas.scene;
  const level = canvas.level;
  await token.object?.movementAnimationPromise;
  if (!canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  if (!game.user.isGM && (token.hidden || (!token.isOwner && !token.object?.isVisible))) return;
  if (![origin?.x, origin?.y, target?.x, target?.y, target?.elevation].every(Number.isFinite)) return;

  const spread = [wallSpread?.x, wallSpread?.y].every(Number.isFinite) ? wallSpread : undefined;
  playVolley(origin, target, canvas.dimensions.size, spread).catch((error) => {
    console.error("Trap Animator | Dart volley failed", error);
  });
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

registerTrap("dart", triggerDartWall);
registerTrap("pit", async ({tile,tokens,action}) => {
  if (!tile.getFlag(ID,"pitOpen")) await openFloorPit(tile, action.data.spikes ?? false);
  if (game.system.id === "dnd5e" && (action.data.requestSave ?? true)) {
    for (const token of tokens) await requestSavingThrow(token,getSaveDC(action.data.saveDC),action.data.spikes ? "Spiked Pit" : "Pit Trap",action.data.saveAbility);
  }
});
