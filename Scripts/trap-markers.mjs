import { ACTIVATION_METHODS } from "./trap-settings.mjs";
import { FLOOR_PIT, sceneDocumentById } from "./tile-snapshot.mjs";

const ID = "trap-animator";
const trapNames = {
  dartWall:"Dart Wall", poisonGas:"Poison Gas", spellTrap:"Spell Glyph",
  slidingWall:"Sliding Wall", wallPress:"Wall Press", fallingCeiling:"Falling Ceiling",
  swingingBlade:"Swinging Blade", summoningTrap:"Summoning Trap"
};
const pressureTraps=new Set(["Pit Trap","Spiked Pit","Sliding Wall","Wall Press","Falling Ceiling","Swinging Blade"]);
let display;
let outline;
let tooltip;
let tooltipBackground;
let tooltipText;
let view;
let entries = [];
let ready = false;
let pending = false;
let pointerOnCanvas = false;

export function trapState(tile) {
  return tile.getFlag(ID,"triggered") ? "Triggered" : tile.getFlag(ID,"disarmed") ? "Disarmed" : "Armed";
}

export function trapEntries(scene, level, allLevels=false) {
  if (!game.user.isGM) return [];
  const traps = new Map();
  const add = (tile, type, method) => {
    if (!tile) return;
    const snapshotLevel = tile.getFlag(ID, "baseSnapshot")?.levelId;
    if (!allLevels && snapshotLevel != null && snapshotLevel !== level?.id) return;
    if (!allLevels && level && (tile.elevation < (level.elevation.bottom ?? -Infinity) || tile.elevation >= (level.elevation.top ?? Infinity))) return;
    const entry = traps.get(tile.id) ?? { tile, types: new Set(), methods:new Set() };
    entry.types.add(type);
    const fallback = pressureTraps.has(type) ? "pressurePlate" : "motionSensor";
    entry.methods.add(method === "manual" ? "Manual only" : ACTIVATION_METHODS[method ?? fallback] ?? "Custom");
    traps.set(tile.id, entry);
  };
  for (const region of scene.regions) {
    const levels = Array.from(region.levels ?? []);
    if (!allLevels && levels.length && !levels.includes(level?.id)) continue;
    for (const behavior of region.behaviors) {
      const tile = sceneDocumentById(scene.tiles, behavior.system?.tileId);
      if (!behavior.type.startsWith(ID+".")) continue;
      const key=behavior.type.slice(ID.length+1);
      const name=behavior.type===FLOOR_PIT ? (behavior.system.spikes && !behavior.system.pitCover ? "Spiked Pit" : "Pit Trap") : trapNames[key];
      if (name) add(tile,name,behavior.system.activationMethod);
    }
  }
  for (const tile of scene.tiles) {
    for (const action of tile.getFlag("monks-active-tiles", "actions") ?? []) {
      if (action.action === `${ID}.pitTrap`) add(tile, action.data?.spikes ? "Spiked Pit" : "Pit Trap", action.data?.activationMethod);
      if (action.action === `${ID}.dartWall`) add(tile, "Dart Wall", action.data?.activationMethod);
    }
  }
  return [...traps.values()];
}

function clearDisplay() {
  if (view) view.removeEventListener("pointerleave", onPointerLeave);
  view = undefined;
  if (display && !display.destroyed) display.destroy({ children: true });
  display = outline = tooltip = tooltipBackground = tooltipText = undefined;
  entries = [];
}

function hideTooltip() {
  if (tooltip && !tooltip.destroyed) tooltip.visible = false;
}

function onPointerLeave() {
  pointerOnCanvas = false;
  hideTooltip();
}

function updateHover() {
  if (!pointerOnCanvas || !ready || !canvas.ready || !display || display.destroyed) return hideTooltip();
  const point = canvas.mousePosition;
  const types = new Set();
  for (const entry of entries) {
    if (!entry.tile.shape.testPoint(point)) continue;
    const label=[...entry.types].join(" / ");
    const name=entry.tile.name;
    types.add((name && name!==label ? name+" · " : "")+label+"\n"+[...entry.methods].join(" / ")+" · "+trapState(entry.tile));
  }
  if (!types.size) return hideTooltip();
  const zoom = canvas.stage.scale.x || 1;
  tooltipText.text = [...types].join("\n");
  tooltipBackground.clear().beginFill(0x161616, 0.92)
    .drawRoundedRect(0, 0, tooltipText.width + 12, tooltipText.height + 8, 3).endFill();
  tooltip.scale.set(1 / zoom);
  const cursor=canvas.clientCoordinatesFromCanvas(point);
  const width=tooltipText.width+12, height=tooltipText.height+8;
  const dx=cursor.x+width+12>window.innerWidth ? -width-12 : 12;
  const dy=cursor.y+height+12>window.innerHeight ? -height-12 : 12;
  tooltip.position.set(point.x+Math.max(dx,4-cursor.x)/zoom,point.y+Math.max(dy,4-cursor.y)/zoom);
  tooltip.visible = true;
}

export function refreshTrapMarkers() {
  if (!ready || !canvas.ready) return clearDisplay();
  entries = trapEntries(canvas.scene, canvas.level);
  if (!entries.length) return clearDisplay();
  if (!display || display.destroyed || display.parent !== canvas.stage) {
    clearDisplay();
    entries = trapEntries(canvas.scene, canvas.level);
    display = new PIXI.Container();
    display.eventMode = "none";
    display.zIndex = Number.MAX_SAFE_INTEGER;
    outline = new PIXI.Graphics();
    tooltip = new PIXI.Container();
    tooltipBackground = new PIXI.Graphics();
    tooltipText = new PIXI.Text("", { fontFamily: "sans-serif", fontSize: 12, fill: 0xffffff });
    tooltipText.position.set(6, 4);
    tooltip.addChild(tooltipBackground, tooltipText);
    tooltip.visible = false;
    display.addChild(outline, tooltip);
    canvas.stage.addChild(display);
    canvas.stage.sortChildren();
    view = canvas.app.view;
    view.addEventListener("pointerleave", onPointerLeave);
  }
  const zoom = canvas.stage.scale.x || 1;
  outline.clear();
  for (const { tile } of entries) {
    outline.lineStyle(1 / zoom, {Armed:0xffaa33,Triggered:0xff5757,Disarmed:0x51d88a}[trapState(tile)], 0.9);
    const center = tile.shape.center;
    const halfWidth = Math.abs(tile.width) / 2;
    const halfHeight = Math.abs(tile.height) / 2;
    const angle = tile.rotation * Math.PI / 180;
    const points = [[-halfWidth, -halfHeight], [halfWidth, -halfHeight],
      [halfWidth, halfHeight], [-halfWidth, halfHeight]].flatMap(([x, y]) => [
      center.x + x * Math.cos(angle) - y * Math.sin(angle),
      center.y + x * Math.sin(angle) + y * Math.cos(angle)
    ]);
    outline.drawPolygon(points);
  }
  updateHover();
}

function scheduleRefresh() {
  if (pending) return;
  pending = true;
  queueMicrotask(() => {
    pending = false;
    refreshTrapMarkers();
  });
}

Hooks.on("canvasReady", () => { ready = true; scheduleRefresh(); });
Hooks.once("canvasReady", () => canvas.registerMouseMoveHandler(() => {
  pointerOnCanvas = true;
  updateHover();
}, 0, canvas, true));
Hooks.on("canvasTearDown", () => { ready = false; pointerOnCanvas = false; clearDisplay(); });
for (const hook of ["refreshTile", "createTile", "updateTile", "deleteTile", "createRegion", "updateRegion", "deleteRegion",
  "createRegionBehavior", "updateRegionBehavior", "deleteRegionBehavior", "canvasPan", "updateUser"]) {
  Hooks.on(hook, scheduleRefresh);
}
