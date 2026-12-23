import { pitMode, pitPanels, pitFragments, pitPoint } from "./pit-motion.mjs";
const ID = "trap-animator";
export const FLOOR_PIT = `${ID}.floorPit`;
const FLAG = "baseSnapshot";
const OPEN = "pitOpen";
const PIT_TEXTURE = `modules/${ID}/art/pit-depth.svg`;
const SPIKES_TEXTURE = `modules/${ID}/art/pit-spikes.svg`;
const MAX_IMAGE_EDGE = 2048;
const editing = new WeakSet();
const opening = new WeakSet();
const pits = new Map();

export function sceneDocumentById(collection, value) {
  const reference = value?.trim();
  if (!reference) return;
  const document = collection.get(reference.split(".").at(-1));
  return document && (reference === document.id || reference === document.uuid) ? document : undefined;
}

Hooks.on("renderTileHUD", (hud, html) => {
  const tile = hud.document;
  if (!game.user.isGM || !tile) return;
  const hasMonksPit = tile.getFlag("monks-active-tiles", "actions")?.some(action => action.action === `${ID}.pitTrap`);
  const hasPit = tile.getFlag(ID, FLAG) || hasMonksPit || tile.parent.regions.some((region) =>
    region.behaviors.some((behavior) => behavior.type === FLOOR_PIT
      && sceneDocumentById(tile.parent.tiles, behavior.system.tileId) === tile));
  if (!hasPit) return;
  if (html.querySelector("[data-trap-animator-capture]")) return;

  const button = document.createElement("button");
  button.type = "button";
  button.className = "control-icon";
  button.dataset.trapAnimatorCapture = "";
  const setLabel = () => {
    if (tile.getFlag(ID, OPEN)) {
      button.title = "Reset Floor Pit";
      button.innerHTML = '<i class="fa-solid fa-rotate-left" aria-hidden="true"></i>';
    } else {
      button.title = tile.getFlag(ID, FLAG) ? "Recapture Trap Base" : "Capture Trap Base";
      button.innerHTML = '<i class="fa-solid fa-camera" aria-hidden="true"></i>';
    }
    button.setAttribute("aria-label", button.title);
  };
  setLabel();
  button.addEventListener("click", async (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (editing.has(tile)) return;
    editing.add(tile);
    button.disabled = true;
    try {
      if (tile.getFlag(ID, OPEN)) {
        const {resetTrap} = await import("./trap-management.mjs");
        await resetTrap(tile);
      } else {
        const {previewPitCapture} = await import("./pit-map-capture.mjs");
        const capture = await previewPitCapture(hud.object, tile, tileFrame(tile));
        if (!capture) return;
        await saveSnapshot(hud.object, tile, capture);
        ui.notifications.info("Trap Animator saved the base image.");
      }
    } catch (error) {
      console.error("Trap Animator | Floor pit setup failed", error);
      ui.notifications.error(error.message || "Trap Animator could not update the floor pit.");
    } finally {
      editing.delete(tile);
      button.disabled = false;
      setLabel();
    }
  });
  const lockControl = html.querySelector('.control-icon[data-action="locked"]');
  if (lockControl) lockControl.after(button);
  else (html.querySelector(".col.left") ?? html).append(button);
});

Hooks.on("canvasReady", () => {
  for (const tile of canvas.scene.tiles) {
    if (tile.getFlag(ID, OPEN)) drawOpenPit(tile);
  }
});
Hooks.on("canvasTearDown", () => {
  for (const id of pits.keys()) clearPit(id);
});
Hooks.on("deleteTile", (tile) => {
  if (tile.parent === canvas.scene) clearPit(tile.id);
});
Hooks.on("updateTile", (tile, changes) => {
  if (!canvas.ready || tile.parent !== canvas.scene) return;
  const open = changes.flags?.[ID]?.[OPEN];
  if (!tile.getFlag(ID, OPEN) || !matchesFrame(tile, tile.getFlag(ID, FLAG)?.frame)) clearPit(tile.id);
  else if (open || changes.flags?.[ID]?.[FLAG]) drawOpenPit(tile, !!open);
});

export function tileFrame(tile) {
  const { x, y } = tile.shape.center;
  return {
    x, y,
    width: Math.abs(tile.width),
    height: Math.abs(tile.height),
    rotation: tile.rotation * Math.PI / 180,
    elevation: tile.elevation,
    sort: tile.sort
  };
}

function matchesFrame(tile, frame) {
  return Object.entries(tileFrame(tile)).every(([key, value]) => frame?.[key] === value);
}

export async function saveSnapshot(placeable, tile, capture = null) {
  if (!canvas.ready || canvas.scene !== tile.parent || placeable?.document !== tile) {
    throw new Error("Open the trap’s scene before capturing its base image.");
  }
  const frame = tileFrame(tile);
  const levelId = canvas.level?.id ?? null;
  if (!(frame.width > 0 && frame.height > 0)) {
    throw new Error("The trap tile needs a positive width and height.");
  }

  if (capture && !matchesFrame(tile, capture.frame)) throw new Error("The trap moved during preview. Capture it again.");
  const blob = capture ? await encodeSnapshot(capture.image) : await renderSnapshot(placeable, frame);
  const file = new File([blob], `${tile.id}-${foundry.utils.randomID()}.png`, { type: "image/png" });
  const FilePicker = foundry.applications.apps.FilePicker.implementation;
  const result = await FilePicker.uploadPersistent(ID, "", file, {}, { notify: false });
  if (!result?.path) throw new Error("Foundry could not save the trap base image.");
  if (!matchesFrame(tile, frame)) throw new Error("The trap tile moved during capture. Capture it again.");
  const motion=pitMode(capture?.motion ?? tile.getFlag(ID,FLAG)?.motion);
  await tile.setFlag(ID, FLAG, { src: result.path, levelId, frame, motion });
}

function renderSnapshot(placeable, frame) {
  return encodeSnapshot(captureArtwork(frame,placeable));
}

export function captureArtwork(frame,placeable = null,doorMeshes = []) {
  const { primary, app } = canvas;
  const scale = Math.min(1, MAX_IMAGE_EDGE / Math.max(frame.width, frame.height));
  const width = Math.max(1, Math.round(frame.width * scale));
  const height = Math.max(1, Math.round(frame.height * scale));
  // Map scene coordinates to the crop in the trigger tile's own, unrotated space.
  const transform = new PIXI.Matrix()
    .translate(-frame.x, -frame.y)
    .rotate(-frame.rotation)
    .scale(width / frame.width, height / frame.height)
    .translate(width / 2, height / 2);

  const artwork = new PIXI.Container();
  const target = PIXI.RenderTexture.create({ width, height, resolution: 1 });
  try {
    if (primary.sortDirty) primary.sortChildren();
    const tileMeshes = new Set(canvas.tiles.placeables
      .filter(({ document, occluded }) => !document.hidden && !occluded)
      .map(({ mesh }) => mesh));
    const doorArtwork=new Set(doorMeshes);
    const meshes = primary.children;
    const triggerIndex = placeable ? meshes.indexOf(placeable.mesh) : -1;
    for (const [index, mesh] of meshes.entries()) {
      const isTileArtwork = tileMeshes.has(mesh) && (mesh.elevation < frame.elevation
        || (mesh.elevation === frame.elevation && (triggerIndex >= 0 ? index <= triggerIndex : mesh.sort <= frame.sort)));
      if (mesh !== primary.background && !isTileArtwork && !doorArtwork.has(mesh)) continue;
      if (!mesh.visible || !mesh.renderable || !mesh.texture?.valid || mesh.alpha <= 0) continue;

      const sprite = new PIXI.Sprite(mesh.texture);
      sprite.anchor.copyFrom(mesh.anchor);
      sprite.position.copyFrom(mesh.position);
      sprite.pivot.copyFrom(mesh.pivot);
      sprite.scale.copyFrom(mesh.scale);
      sprite.skew.copyFrom(mesh.skew);
      sprite.rotation = mesh.rotation;
      sprite.alpha = mesh.alpha;
      sprite.tint = mesh.tint;
      artwork.addChild(sprite);
    }
    if (!artwork.children.length) throw new Error("There is no visible scene or tile artwork to capture.");
    const renderer = app.renderer;
    renderer.render(artwork, { renderTexture: target, transform, clear: true });
    return renderer.extract.canvas(target);
  } finally {
    target.destroy(true);
    artwork.destroy({ children: true });
  }
}

export function encodeSnapshot(image) {
  return new Promise((resolve,reject)=>image.toBlob(blob=>{
    if (blob) resolve(blob);
    else reject(new Error("Foundry could not encode the captured artwork."));
  },"image/png"));
}

export async function openFloorPit(tile, spikes = false, cover = "") {
  if (tile.getFlag(ID, OPEN) || opening.has(tile) || editing.has(tile)) return;
  const saved = tile.getFlag(ID, FLAG);
  if (!saved?.src || !matchesFrame(tile, saved.frame)) {
    ui.notifications.warn("Capture the floor pit’s base image before triggering it.");
    return;
  }
  opening.add(tile);
  try {
    await tile.setFlag(ID, OPEN, cover ? { spikes, cover } : { spikes });
  } finally {
    opening.delete(tile);
  }
}

function clearPit(id) {
  const pit = pits.get(id);
  if (!pit) return;
  pits.delete(id);
  for (const mesh of [...(pit.transient ?? []), pit.spikes, pit.hole]) {
    if (mesh && !mesh.destroyed) mesh.destroy();
  }
}

async function drawOpenPit(tile, animate = false) {
  const saved = tile.getFlag(ID, FLAG);
  if (!saved?.src || saved.levelId !== (canvas.level?.id ?? null) || !matchesFrame(tile, saved.frame)) return;
  clearPit(tile.id);
  const pit = {};
  pits.set(tile.id, pit);
  const { primary } = canvas;
  const spiked = tile.getFlag(ID, OPEN)?.spikes;
  try {
    const [hole, cover, spikes] = await Promise.all([
      foundry.canvas.loadTexture(PIT_TEXTURE),
      animate ? foundry.canvas.loadTexture(saved.src).catch(() => null) : null,
      spiked ? foundry.canvas.loadTexture(SPIKES_TEXTURE).catch(() => null) : null
    ]);
    if (pits.get(tile.id) !== pit || primary.destroyed) return;
    if (!hole?.valid) throw new Error("The floor pit texture could not be loaded.");
    pit.hole = addPitMesh(primary, hole, saved.frame);
    if (spikes?.valid) pit.spikes = addPitMesh(primary, spikes, saved.frame, 2);
    if (!cover?.valid) return;

    await animateCapturedCover(primary,pit,cover,saved.frame,pitMode(saved.motion));
  } catch (error) {
    if (!pit.hole && pits.get(tile.id) === pit) clearPit(tile.id);
    console.error("Trap Animator | Floor pit display failed", error);
  }
}

function addPitMesh(primary, texture, frame, zIndex = 1) {
  const mesh = new foundry.canvas.primary.PrimarySpriteMesh({ texture });
  try {
    mesh.eventMode = "none";
    mesh.anchor.set(0.5);
    mesh.resize(frame.width, frame.height);
    mesh.position.set(frame.x, frame.y);
    mesh.rotation = frame.rotation;
    mesh.elevation = frame.elevation;
    mesh.sortLayer = foundry.canvas.groups.PrimaryCanvasGroup.SORT_LAYERS.TILES;
    mesh.sort = frame.sort;
    mesh.zIndex = zIndex;
    primary.addChild(mesh);
    return mesh;
  } catch (error) {
    mesh.destroy();
    throw error;
  }
}


// Project each captured panel around its hinge. Crumbling uses a mask over
// the stationary artwork, with the same fragment geometry as the preview.
async function animateCapturedCover(primary,pit,texture,frame,mode) {
  const meshes=pit.transient=[];
  const textures=[];
  let mask;
  const state={progress:0};
  try {
    let redraw;
    if (mode==="crumble") {
      const panel=addPitMesh(primary,texture,frame,3);
      meshes.push(panel);
      mask=new PIXI.Graphics();
      mask.eventMode="none";
      primary.addChild(mask);
      meshes.push(mask);
      panel.mask=mask;
      redraw=()=>{
        if (mask.destroyed) return;
        mask.clear().beginFill(0xffffff);
        for (const triangle of pitFragments(state.progress))
          mask.drawPolygon(triangle.flatMap(([u,v])=>pitPoint(frame,u,v)));
        mask.endFill();
      };
    } else {
      const panels=pitPanels(mode,0);
      for (const {source:s} of panels) {
        const f=texture.frame;
        const part=new PIXI.Texture(texture.baseTexture,new PIXI.Rectangle(
          f.x+s.x*f.width,f.y+s.y*f.height,s.w*f.width,s.h*f.height));
        textures.push(part);
        meshes.push(addPitMesh(primary,part,frame,3));
      }
      redraw=()=>{
        const panels=pitPanels(mode,state.progress);
        for (const [i,{dest:d}] of panels.entries()) {
          const mesh=meshes[i];
          if (mesh.destroyed) continue;
          const [x,y]=pitPoint(frame,d.x+d.w/2,d.y+d.h/2);
          mesh.visible=d.w>0 && d.h>0;
          if (!mesh.visible) continue;
          mesh.resize(frame.width*d.w,frame.height*d.h);
          mesh.position.set(x,y);
        }
      };
    }
    redraw();
    await foundry.canvas.animation.CanvasAnimation.animate([
      {parent:state,attribute:"progress",to:1}
    ],{duration:450,easing:foundry.canvas.animation.CanvasAnimation.easeInOutCosine,ontick:redraw});
  } finally {
    for (const mesh of meshes) if (!mesh.destroyed) {
      mesh.mask=null;
      mesh.destroy();
    }
    for (const part of textures) part.destroy(false);
    if (pit.transient===meshes) pit.transient=[];
  }
}
