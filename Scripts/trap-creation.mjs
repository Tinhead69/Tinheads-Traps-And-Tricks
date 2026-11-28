import { FLOOR_PIT, saveSnapshot } from "./tile-snapshot.mjs";

const ID = "trap-animator";
let cancelPlacement;

Hooks.on("getSceneControlButtons", controls => {
  if (!controls.tiles) return;
  controls.tiles.tools.createTrap = {
    name: "createTrap",
    title: "Create Trap",
    icon: "fa-solid fa-skull-crossbones",
    order: Object.keys(controls.tiles.tools).length,
    button: true,
    visible: game.user.isGM,
    onChange: () => createTrap().catch(error => {
      console.error("Trap Animator | Could not create trap", error);
      ui.notifications.error(error.message || "Trap Animator could not create the trap.");
    })
  };
});

Hooks.on("canvasTearDown", () => cancelPlacement?.());

async function createTrap() {
  if (!game.user.isGM || !canvas.ready) return;
  cancelPlacement?.();
  const scene = canvas.scene;
  const level = canvas.level;
  const type = await foundry.applications.api.DialogV2.wait({
    window: { title: "Create Trap" },
    content: "<p>Choose a trap, then drag its area on the map. Press Escape to cancel placement.</p>",
    rejectClose: false,
    buttons: [
      { action: "pit", label: "Pit Trap", default: true },
      { action: "spikedPit", label: "Spiked Pit" },
      { action: "dart", label: "Dart Wall" },
      { action: "cancel", label: "Cancel" }
    ]
  });
  if (!["pit", "spikedPit", "dart"].includes(type) || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  canvas.tiles.activate();
  ui.notifications.info("Drag the trap area on the map. Escape cancels placement.");
  const bounds = await drawTrapArea();
  if (!bounds || !canvas.ready || canvas.scene !== scene || canvas.level !== level) return;
  const { tile } = await createTrapDocuments(scene, bounds, type, level);
  tile.object?.control({ releaseOthers: true });
  ui.notifications.info("Trap created. Move a token into its region to test it. Edit the region behavior for trap options.");
}

export function drawTrapArea() {
  const stage = canvas.stage;
  const rect = canvas.dimensions.rect;
  const overlay = new PIXI.Graphics();
  overlay.eventMode = "static";
  overlay.cursor = "crosshair";
  overlay.hitArea = new PIXI.Rectangle(rect.x, rect.y, rect.width, rect.height);
  overlay.zIndex = Number.MAX_SAFE_INTEGER;
  stage.addChild(overlay);
  stage.sortChildren();

  return new Promise(resolve => {
    let origin;
    const finish = bounds => {
      window.removeEventListener("keydown", onKeyDown, true);
      if (!overlay.destroyed) overlay.destroy();
      if (cancelPlacement === cancel) cancelPlacement = undefined;
      resolve(bounds);
    };
    const cancel = () => finish(null);
    const onKeyDown = event => {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopImmediatePropagation();
      cancel();
    };
    const pointAt = event => {
      const point = event.getLocalPosition(stage);
      return { x: Math.round(point.x), y: Math.round(point.y) };
    };
    const areaAt = point => ({
      x: Math.min(origin.x, point.x), y: Math.min(origin.y, point.y),
      width: Math.abs(point.x - origin.x), height: Math.abs(point.y - origin.y)
    });
    cancelPlacement = cancel;
    window.addEventListener("keydown", onKeyDown, true);
    overlay.on("pointerdown", event => {
      event.stopPropagation();
      if (event.button === 2) return cancel();
      if (event.button === 0) origin = pointAt(event);
    });
    overlay.on("pointermove", event => {
      if (!origin) return;
      event.stopPropagation();
      const area = areaAt(pointAt(event));
      overlay.clear().lineStyle(2 / stage.scale.x, 0xffaa33, 1).beginFill(0xffaa33, 0.15)
        .drawRect(area.x, area.y, area.width, area.height).endFill();
    });
    const drop = event => {
      if (!origin) return;
      event.stopPropagation();
      const area = areaAt(pointAt(event));
      finish(area.width > 0 && area.height > 0 ? area : null);
    };
    overlay.on("pointerup", drop);
    overlay.on("pointerupoutside", drop);
  });
}

export async function createTrapDocuments(scene, bounds, type, level = null) {
  if (!game.user.isGM) throw new Error("Only the GM can create traps.");
  if (!["pit", "spikedPit", "dart"].includes(type)) throw new Error("Choose a trap type.");
  if (![bounds.x, bounds.y, bounds.width, bounds.height].every(Number.isFinite) || bounds.width <= 0 || bounds.height <= 0) {
    throw new Error("Draw a trap with a positive width and height.");
  }
  const name = type === "dart" ? "Dart Wall" : type === "spikedPit" ? "Spiked Pit" : "Pit Trap";
  let tile;
  let region;
  try {
    [tile] = await scene.createEmbeddedDocuments("Tile", [{
      name, x: bounds.x + bounds.width / 2, y: bounds.y + bounds.height / 2,
      width: bounds.width, height: bounds.height, anchorX: 0.5, anchorY: 0.5,
      rotation: 0, elevation: level?.elevation.bottom ?? 0,
      texture: { src: `modules/${ID}/art/transparent.svg`, fit: "fill" }
    }]);
    if (!tile) throw new Error("Foundry could not create the trap tile.");
    if (type !== "dart") {
      if (!tile.object) throw new Error("Foundry could not display the new trap tile.");
      await tile.object.draw();
      await saveSnapshot(tile.object, tile);
    }
    if (!canvas.ready || canvas.scene !== scene || (canvas.level ?? null) !== level) {
      throw new Error("The viewed scene or level changed during trap creation. Create the trap again on the desired floor.");
    }
    [region] = await scene.createEmbeddedDocuments("Region", [{
      name,
      shapes: [tile.shape.toObject()],
      levels: level ? [level.id] : [],
      behaviors: [{
        name,
        type: type === "dart" ? `${ID}.dartWall` : FLOOR_PIT,
        system: type === "dart"
          ? { tileId: tile.uuid, wallId: "", requestSave: true, saveDC: 15 }
          : { tileId: tile.uuid, spikes: type === "spikedPit" }
      }]
    }]);
    if (!region) throw new Error("Foundry could not create the trap region.");
    return { tile, region };
  } catch (error) {
    if (region) await region.delete();
    if (tile) await tile.delete();
    throw error;
  }
}
