// Group only this module's Tiles tools. Keeping the existing control set
// preserves Foundry's active layer, level selection and native tools.
const GROUPS = {
  traps: [
    ["createTrap", "Create Trap"],
    ["resetAllTraps", "Reset All Traps"]
  ],
  tricks: [
    ["mapCapture", "Map Capture"],
    ["createTrick", "Pivot Wall"],
    ["retractingDoor", "Retracting Door"],
    ["createRotatingTorch", "Rotating Torch"]
  ]
};

export function groupSceneTools(tools, openMenu, isGM) {
  if (!tools) return;
  const menus={};
  for (const [group,entries] of Object.entries(GROUPS)) {
    menus[group]=entries.flatMap(([key,label])=>{
      const tool=tools[key];
      if (!tool) return [];
      delete tools[key];
      return [{label,icon:tool.icon,visible:tool.visible!==false,run:()=>tool.onChange?.(undefined,true)}];
    });
  }
  const order=Math.max(-1,...Object.values(tools).map(tool=>Number.isFinite(tool.order)?tool.order:-1))+1;
  for (const [index,group] of ["traps","tricks"].entries()) {
    if (!menus[group].length) continue;
    const title=group==="traps"?"Traps":"Tricks";
    tools["trapAnimator"+title]={
      name:"trapAnimator"+title,title,icon:group==="traps"?"fa-solid fa-skull-crossbones":"fa-solid fa-wand-magic-sparkles",
      order:order+index,button:true,visible:isGM,
      onChange:event=>{if (isGM) openMenu(title,menus[group].filter(item=>item.visible),event);}
    };
  }
}

let closeCurrent;
let currentTitle;

// Align the flyout with the top of the native tool column when available.
export function flyoutPosition(anchor, column, box, viewport) {
  const gap=4, margin=6;
  const right=anchor.right+gap;
  const left=anchor.left-box.width-gap;
  const x=right+box.width<=viewport.width-margin ? right : left>=margin ? left : right;
  const top=column && column.width<120 && column.height>anchor.height ? column.top : anchor.top;
  return {
    left:Math.max(margin,Math.min(x,viewport.width-box.width-margin)),
    top:Math.max(margin,Math.min(top,viewport.height-box.height-margin))
  };
}

// Scene levels live in Foundry's scene navigation. Move the rendered panel
// only while it overlaps our flyout, and restore its exact inline styles.
export function shiftNavigationForFlyout(nav, flyout, viewportWidth) {
  if (!nav?.getBoundingClientRect || !nav.style) return ()=>{};
  const n=nav.getBoundingClientRect(), f=flyout.getBoundingClientRect();
  if (n.right<=f.left || n.left>=f.right || n.bottom<=f.top || n.top>=f.bottom
    || n.width<=0 || n.height<=0) return ()=>{};
  const shift=Math.ceil(f.right+4-n.left);
  const saved=["translate","max-width"].map(key=>[key,nav.style.getPropertyValue(key),nav.style.getPropertyPriority(key)]);
  nav.style.setProperty("translate",shift+"px 0px");
  if (n.right+shift>viewportWidth-6) {
    nav.style.setProperty("max-width",Math.max(40,viewportWidth-n.left-shift-6)+"px");
  }
  return ()=>{
    for (const [key,value,priority] of saved) {
      if (value) nav.style.setProperty(key,value,priority);
      else nav.style.removeProperty(key);
    }
  };
}

function openMenu(title,items,event) {
  if (currentTitle===title) {closeCurrent?.(true);return;}
  closeCurrent?.();
  if (!items.length) return;
  const anchor=event?.target?.closest?.("button, [data-tool], li") ?? event?.currentTarget;
  const rect=anchor?.getBoundingClientRect?.() ?? {right:80,left:40,top:80,bottom:120};
  const menu=document.createElement("div");
  menu.className="ta-scene-menu";
  menu.setAttribute("role","group");
  menu.setAttribute("aria-label",title);
  const row=document.createElement("div");
  row.className="ta-scene-menu-actions";
  menu.append(row);
  const listeners=new AbortController();
  let restoreNavigation=()=>{};
  let navRender;
  let closed=false;
  const close=(restoreFocus=false)=>{
    if (closed) return;
    closed=true;
    listeners.abort();
    Hooks.off("canvasTearDown",teardown);
    if (navRender!=null) Hooks.off("renderSceneNavigation",navRender);
    restoreNavigation();
    menu.remove();
    if (closeCurrent===close) {closeCurrent=null;currentTitle=null;}
    if (restoreFocus) anchor?.focus?.();
  };
  closeCurrent=close;
  currentTitle=title;
  const teardown=Hooks.on("canvasTearDown",()=>close());
  for (const item of items) {
    const button=document.createElement("button");
    button.type="button";
    button.title=item.label;
    button.setAttribute("aria-label",item.label);
    const icon=document.createElement("i");
    icon.className=item.icon;
    icon.setAttribute("aria-hidden","true");
    button.append(icon);
    button.addEventListener("click",()=>{
      close();
      Promise.resolve().then(item.run).catch(error=>{
        console.error("Trap Animator | Scene menu",error);
        ui.notifications.error(error.message);
      });
    });
    row.append(button);
  }
  document.body.append(menu);
  // Use the browser's top layer where available, without changing canvas controls.
  if (typeof menu.showPopover==="function") {
    menu.setAttribute("popover","manual");
    menu.showPopover();
  }
  const column=anchor?.parentElement?.closest?.(".control-tools, .scene-control-tools, menu, ol, ul");
  const position=flyoutPosition(rect,column?.getBoundingClientRect?.(),menu.getBoundingClientRect(),
    {width:window.innerWidth,height:window.innerHeight});
  menu.style.left=position.left+"px";
  menu.style.top=position.top+"px";
  const shiftNavigation=()=>{
    restoreNavigation();
    restoreNavigation=shiftNavigationForFlyout(globalThis.ui?.nav?.element,menu,window.innerWidth);
  };
  shiftNavigation();
  navRender=Hooks.on("renderSceneNavigation",shiftNavigation);
  const options={capture:true,signal:listeners.signal};
  document.addEventListener("pointerdown",e=>{
    // Let navigation receive the complete click before moving it back.
    if (!menu.contains(e.target) && !anchor?.contains?.(e.target) && !globalThis.ui?.nav?.element?.contains(e.target)) close();
  },options);
  document.addEventListener("click",e=>{
    if (globalThis.ui?.nav?.element?.contains(e.target)) setTimeout(()=>close(),0);
  },options);
  document.addEventListener("keydown",e=>{
    if (e.key==="Escape") {e.preventDefault();e.stopImmediatePropagation();close(true);}
    else if (["ArrowUp","ArrowDown"].includes(e.key) && menu.contains(document.activeElement)) {
      e.preventDefault();
      const buttons=[...row.querySelectorAll("button")], i=buttons.indexOf(document.activeElement);
      buttons[(i+(e.key==="ArrowDown"?1:-1)+buttons.length)%buttons.length]?.focus();
    }
  },options);
  window.addEventListener("resize",()=>close(),{signal:listeners.signal});
  row.querySelector("button")?.focus();
}

Hooks.on("getSceneControlButtons",controls=>groupSceneTools(controls.tiles?.tools,openMenu,game.user.isGM));
