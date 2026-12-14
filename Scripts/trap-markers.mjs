import { FLOOR_PIT, sceneDocumentById } from "./tile-snapshot.mjs";

const ID = "trap-animator";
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

export function trapEntries(scene, level) {
  if (!game.user.isGM) return [];
  const traps = new Map();
  const add = (tile, type) => {
    if (!tile) return;
    const snapshotLevel = tile.getFlag(ID, "baseSnapshot")?.levelId;
    if (snapshotLevel != null && snapshotLevel !== level?.id) return;
    if (level && (tile.elevation < (level.elevation.bottom ?? -Infinity) || tile.elevation >= (level.elevation.top ?? Infinity))) return;
    const entry = traps.get(tile.id) ?? { tile, types: new Set() };
    entry.types.add(tile.getFlag(ID,"triggered") ? `${type} (Triggered)` : tile.getFlag(ID,"disarmed") ? `${type} (Disarmed)` : type);
    traps.set(tile.id, entry);
  };
  for (const region of scene.regions) {
    const levels = Array.from(region.levels ?? []);
    if (levels.length && !levels.includes(level?.id)) continue;
    for (const behavior of region.behaviors) {
      const tile = sceneDocumentById(scene.tiles, behavior.system?.tileId);
      if (behavior.type === FLOOR_PIT) add(tile, behavior.system.spikes ? "Spiked Pit" : "Pit Trap");
      if (behavior.type === `${ID}.dartWall`) add(tile, "Dart Wall");
      if (behavior.type === `${ID}.poisonGas`) add(tile, "Poison Gas");
      if (behavior.type === `${ID}.spellTrap`) add(tile, "Spell Glyph");
      if (behavior.type === `${ID}.slidingWall`) add(tile, "Sliding Wall");
      if (behavior.type === `${ID}.wallPress`) add(tile, "Wall Press");
      if (behavior.type === `${ID}.fallingCeiling`) add(tile, "Falling Ceiling");
      if (behavior.type === `${ID}.swingingBlade`) add(tile, "Swinging Blade");
      if (behavior.type === `${ID}.summoningTrap`) add(tile, "Summoning Trap");
    }
  }
  for (const tile of scene.tiles) {
    for (const action of tile.getFlag("monks-active-tiles", "actions") ?? []) {
      if (action.action === `${ID}.pitTrap`) add(tile, action.data?.spikes ? "Spiked Pit" : "Pit Trap");
      if (action.action === `${ID}.dartWall`) add(tile, "Dart Wall");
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
    if (entry.tile.shape.testPoint(point)) for (const type of entry.types) types.add(type);
  }
  if (!types.size) return hideTooltip();
  const zoom = canvas.stage.scale.x || 1;
  tooltipText.text = [...types].join(" / ");
  tooltipBackground.clear().beginFill(0x161616, 0.92)
    .drawRoundedRect(0, 0, tooltipText.width + 12, tooltipText.height + 8, 3).endFill();
  tooltip.scale.set(1 / zoom);
  tooltip.position.set(point.x + 12 / zoom, point.y + 12 / zoom);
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
  outline.clear().lineStyle(1 / zoom, 0xffaa33, 0.85);
  for (const { tile } of entries) {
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
