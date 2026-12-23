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
  const close=(restoreFocus=false)=>{
    listeners.abort();
    Hooks.off("canvasTearDown",teardown);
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
  const options={capture:true,signal:listeners.signal};
  document.addEventListener("pointerdown",e=>{if (!menu.contains(e.target) && !anchor?.contains?.(e.target)) close();},options);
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
