import assert from "node:assert/strict";

// Exercise the actual dialog listeners at the size of the reported capture.
const hooks={};
globalThis.Hooks={on(name,fn){(hooks[name]??=new Set()).add(fn);return fn;},off(name,fn){hooks[name].delete(fn);}};
const {previewCapture,previewOrientation}=await import("../Scripts/map-capture.mjs");
for (const direction of [1,-1]) {
  const layout=previewOrientation(150,660,direction*Math.PI/2);
  assert.deepEqual([layout.width,layout.height],[660,150]);
  assert.deepEqual(layout.local({x:330,y:75}),{x:75,y:330});
  assert.equal(layout.sides[0],direction===1?"right":"left");
  assert.equal(layout.local({x:300,y:75}).y,330+direction*30);
}
assert.deepEqual(previewOrientation(150,660,Math.PI).local({x:10,y:20}),{x:140,y:640});
const source={width:600,height:440,data:new Uint8ClampedArray(600*440*4).fill(255)};
const mesh={visible:true,renderable:true,texture:{valid:true},alpha:1};
const copy={copyFrom(){}};
let outline,disconnected=false,captureAngle,highlight;
globalThis.PIXI={
  Graphics:class {
    position={set(){}};
    clear(){return this;}
    lineStyle(){return this;}
    drawRect(...rect){outline=rect;}
    destroy(){}
  },
  Sprite:class {anchor=copy;position=copy;pivot=copy;scale=copy;skew=copy;},
  Matrix:class {translate(){return this;} rotate(angle){captureAngle=angle;return this;} scale(){return this;}},
  Container:class {children=[];addChild(item){this.children.push(item);}destroy(){}},
  RenderTexture:{create:()=>({destroy(){}})}
};
globalThis.canvas={
  stage:{scale:{x:1},addChild:g=>highlight=g,sortChildren(){}},
  tiles:{placeables:[]},primary:{background:mesh,children:[mesh]},
  app:{renderer:{render(){},extract:{canvas:()=>({...source,getContext:()=>({getImageData:()=>source})})}}}
};
globalThis.window={devicePixelRatio:2};
globalThis.ResizeObserver=class {observe(){} disconnect(){disconnected=true;}};
globalThis.ImageData=class {};
let guide,lastAngle;
const context={
  save(){},restore(){},setLineDash(){},beginPath(){},moveTo(x,y){guide=[x,y];},lineTo(x,y){guide.push(x,y);},stroke(){},
  setTransform(){},clearRect(){},translate(){},rotate(a){lastAngle=a;},scale(){},drawImage(){},strokeRect(){},putImageData(){}
};
class Control {
  constructor(dataset={}) {this.dataset=dataset;}
  style={};
  events={};
  addEventListener(key,fn){this.events[key]=fn;}
  setAttribute(){}
  reportValidity(){return true;}
  get valueAsNumber(){return Number(this.value);}
  fire(name,props={}) {
    this.events[name]({preventDefault(){},stopPropagation(){},pointerId:1,button:0,...props});
  }
}
globalThis.document={createElement:()=>Object.assign(new Control(),{
  ownerDocument:document,closest:()=>form,getContext:()=>context,setPointerCapture(){},
  toBlob(fn){fn(new Blob(["test"],{type:"image/png"}));},
  clientWidth:600,clientHeight:440,
  getBoundingClientRect:()=>({left:0,top:0,width:600,height:440})
})};
let view;
const host={ownerDocument:document,replaceChildren(v){view=v;}};
const zoom=new Control(),reset=new Control(),thickness=new Control(),offset=new Control();
const tabs=["original","wall","floor","composite"].map(mapTab=>new Control({mapTab}));
const buttons=[2,0].map(zoomFactor=>new Control({zoomFactor}));
const alignment=new Control(),customAngle=new Control(),sizeLabel={};
const actions=["open","closed","play"].map(pivotAction=>new Control({pivotAction}));
const direction=new Control(),seconds=new Control();
const form={
  elements:{direction,seconds,alignment,customAngle,thickness,offset,sampling:Object.assign(new Control(),{value:"auto",options:[{},{},{}]})},
  reportValidity:()=>true,
  querySelector:key=>({"[data-map-size]":sizeLabel,"[data-map-preview]":host,"[data-map-zoom]":zoom,"[data-map-reset]":reset}[key]??{}),
  querySelectorAll:key=>key==="[data-map-tab]"?tabs:key==="[data-pivot-action]"?actions:buttons
};
async function wait({render}) {
  render({}, {element:form});
  assert.deepEqual(outline,[-100,-20,200,40]);
  assert.deepEqual(guide,[200,220,400,220]);
  assert.equal(view.width,1200);
  const drag=(x,y,x2,y2,props={})=>{
    view.fire("pointerdown",{clientX:x,clientY:y,...props});
    view.fire("pointermove",{clientX:x2,clientY:y2});
    view.fire("pointerup",{clientX:x2,clientY:y2});
  };
  drag(300,203,300,203);
  assert.deepEqual(outline,[-100,-20,200,40]);
  drag(300,203,300,202);
  assert.equal(offset.valueAsNumber,-0.5);
  thickness.fire("change");
  assert.deepEqual(outline,[-100,-21,200,41]);
  assert.deepEqual(guide,[200,219.5,400,219.5]);
  buttons[0].fire("click");
  drag(240,160,360,280);
  assert.deepEqual(outline,[-30,-30,60,60]);
  for (const tab of tabs) tab.fire("click");
  assert.equal(zoom.textContent,"200%");
  drag(300,220,300,180,{shiftKey:true});
  tabs[0].fire("click");
  drag(260,160,340,240);
  assert.deepEqual(outline,[-20,-10,40,40]);
  view.fire("pointerdown",{clientX:300,clientY:200});
  view.fire("lostpointercapture");
  view.fire("wheel",{deltaY:-1,clientX:300,clientY:220});
  assert.equal(zoom.textContent,"250%");
  buttons[1].fire("click");
  assert.equal(zoom.textContent,"100%");
  reset.fire("click");
  assert.deepEqual(outline,[-100,-20,200,40]);
}
globalThis.foundry={applications:{api:{DialogV2:{wait}}}};
await previewCapture({width:200,x:0,y:0,rotation:0,elevation:0},100);
assert.ok(disconnected);
Object.assign(source,{width:750,height:660,data:new Uint8ClampedArray(750*660*4).fill(255)});
foundry.applications.api.DialogV2.wait=async ({render})=>{
  render({}, {element:form});
  assert.equal(form.elements.sampling.options[1].textContent,"A · right");
  assert.deepEqual(outline,[-75,-30,150,60]);
  // The tall preview fits 750 scene pixels into 440 screen pixels.
  view.fire("pointerdown",{clientX:318,clientY:220});
  view.fire("pointerup",{clientX:324.45,clientY:220});
  assert.deepEqual(outline,[-75,-41,150,71]);
  assert.deepEqual(guide,[300,324.5,450,324.5]);
};
await previewCapture({width:Math.hypot(150,3),x:0,y:0,rotation:Math.atan2(150,3),elevation:0},150);
assert.equal(captureAngle,-Math.PI/2);
assert.equal(highlight.rotation,Math.PI/2);
Object.assign(source,{width:900,height:660,data:new Uint8ClampedArray(900*660*4).fill(255)});
foundry.applications.api.DialogV2.wait=async ({render})=>{
  render({}, {element:form});
  assert.equal(form.elements.sampling.options[1].textContent,"A · above");
  assert.deepEqual(outline,[-150,-30,300,60]);
  assert.deepEqual(guide,[300,330,600,330]);
};
await previewCapture({width:Math.hypot(300,3),x:150,y:1.5,rotation:Math.atan2(3,300),elevation:0},150);
assert.ok(captureAngle===0);
assert.equal(highlight.rotation,0);
foundry.applications.api.DialogV2.wait=async ({render})=>{
  render({}, {element:form});
  assert.match(sizeLabel.textContent,/Detected 44.3° · Capture 45.0°/);
  assert.equal(captureAngle,-Math.PI/4);
  assert.equal(highlight.rotation,Math.PI/4);
  thickness.value=31;
  thickness.fire("change");
  const prior=outline.slice();
  for (const [mode,degrees] of [["exact",44.3],["vertical",90],["horizontal",0],["custom",22.5],["auto",45]]) {
    customAngle.value=22.5;
    alignment.value=mode;
    alignment.fire("change");
    assert.equal(customAngle.disabled,mode!=="custom");
    assert.ok(Math.abs(highlight.rotation-degrees*Math.PI/180)<1e-10);
    assert.equal(captureAngle,-highlight.rotation);
    assert.equal(outline[3],prior[3]);
  }
};
await previewCapture({width:300,x:0,y:0,rotation:44.3*Math.PI/180,elevation:0},150);
console.log("Preview zoom, pan, mask precision, tab switching, cancellation and cleanup passed");

// Run the real editor, persistence and floor hooks with simulated Foundry documents.
const {configure,syncFloor,pivotLayout}=await import("../Scripts/pivot-wall.mjs");
globalThis.CONST={WALL_DOOR_TYPES:{SECRET:2}};
globalThis.game={user:{isGM:true}};
globalThis.ui={notifications:{info(){},warn(){}}};
const scene=canvas.scene={grid:{size:150},walls:[]};
canvas.level={id:"upper",elevation:{base:-30}};
canvas.ready=true;
const original={type:"swing",texture:"previous.png",duration:500};
let saved,updates=0,uploads=0,fail=false,action="close",frameFn;
const wall={id:"wall1",parent:scene,c:[100,200,400,200],door:2,levels:["upper"],animation:original,
  getFlag:()=>saved,toObject:()=>({animation:wall.animation}),
  async update(changes){
    updates++;
    assert.deepEqual(Object.keys(changes).sort(),["animation",saved && action==="remove" ?
      "flags.trap-animator.-=pivotWall":"flags.trap-animator.pivotWall"]);
    saved=changes["flags.trap-animator.pivotWall"];
    this.animation=changes.animation;
  }};
scene.walls.push(wall);
scene.walls.get=id=>id===wall.id ? wall : undefined;
foundry.utils={randomID:()=>String(uploads)};
foundry.applications.apps={FilePicker:{implementation:{uploadPersistent:async (_id,_folder,file)=>{
  uploads++;
  if (fail && file.name.endsWith("-floor.png")) throw new Error("upload failed");
  return {path:file.name};
}}}};
const added=[];
canvas.primary.addChild=m=>added.push(m);
foundry.canvas={loadTexture:async src=>({src,valid:true}),groups:{PrimaryCanvasGroup:{SORT_LAYERS:{TILES:500}}},
  primary:{PrimarySpriteMesh:class {
    anchor={set(){}};
    position={set:(x,y)=>this.xy=[x,y]};
    resize(w,h){this.size=[w,h];}
    destroy(){this.destroyed=true;}
  }}};
globalThis.requestAnimationFrame=fn=>{frameFn=fn;return 123;};
globalThis.cancelAnimationFrame=()=>{frameFn=null;};
foundry.applications.api.DialogV2.wait=async ({render,buttons})=>{
  render({}, {element:form});
  if (!saved) {
    thickness.value=31;
    offset.value=2.5;
    thickness.fire("change");
  } else {
    assert.equal(thickness.valueAsNumber,31);
    assert.equal(offset.valueAsNumber,2.5);
    assert.equal(direction.value,"-1");
  }
  direction.value="-1";
  seconds.value=1.5;
  actions[0].fire("click");
  assert.equal(lastAngle,-Math.PI/2);
  actions[1].fire("click");
  assert.equal(lastAngle,0);
  actions[2].fire("click");
  frameFn(performance.now()+1600);
  assert.equal(lastAngle,-Math.PI/2);
  return buttons.find(b=>b.action===action).callback();
};
const setup=()=>configure(wall,scene,"upper");
await setup();
assert.equal(uploads,0);
assert.equal(frameFn,null);
action="save";
fail=true;
await assert.rejects(setup,/upload failed/);
assert.equal(updates,0);
fail=false;
await setup();
assert.equal(wall.animation.type,"swivel");
assert.equal(wall.animation.direction,-1);
assert.equal(wall.animation.duration,1500);
assert.deepEqual(saved.original,original);
assert.equal(saved.floor.y,202.5);
await syncFloor(wall);
assert.deepEqual(added[0].xy,[250,202.5]);
assert.deepEqual(added[0].size,[300,31]);
assert.equal(added[0].elevation,-30);
wall.object={doorMeshes:new Set([{elevation:-30,sortLayer:500,sort:12,zIndex:4}])};
for (const fn of hooks.refreshWall) fn({document:wall});
assert.equal(added[0].sort,12);
assert.equal(added[0].zIndex,3);
wall.ds=1;
await syncFloor(wall);
assert.equal(added.length,1);
await setup();
assert.deepEqual(saved.original,original);
await syncFloor(wall);
assert.ok(added[0].destroyed);
assert.equal(added.length,2);
for (const fn of hooks.canvasTearDown) fn();
assert.ok(added[1].destroyed);
canvas.level.id="lower";
await syncFloor(wall);
assert.equal(added.length,2);
canvas.level.id="upper";
canvas.scene.tiles=[];
for (const fn of hooks.canvasReady) fn();
await Promise.resolve();
assert.equal(added.length,3);
wall.c[0]+=1;
await syncFloor(wall);
assert.ok(added[2].destroyed);
wall.c[0]-=1;
await syncFloor(wall);
assert.equal(added.length,4);
action="remove";
await setup();
await syncFloor(wall);
assert.ok(added[3].destroyed);
assert.equal(saved,undefined);
assert.deepEqual(wall.animation,original);
const vertical=pivotLayout({width:300,rotation:Math.PI/2},{
  source,frame:{x:100,y:200,width:900,height:660,rotation:Math.PI/2,elevation:0},
  mask:{left:310,right:590,top:317,bottom:348}});
assert.deepEqual([vertical.floor.x,vertical.floor.y,vertical.depth],[97.5,200,36]);
console.log("Pivot preview, cancellation, upload failure, save, edit, level filtering, reload and removal passed");

// The retracting editor uses the same capture and saves a native slide.
context.rect=()=>{};
context.clip=()=>{};
direction.options=[{},{}];
foundry.applications.api.DialogV2.wait=async ({render,buttons})=>{
  render({}, {element:form});
  assert.equal(direction.options[0].textContent,"Right");
  assert.equal(direction.options[1].textContent,"Left");
  direction.value="-1";
  seconds.value=2;
  actions[0].fire("click");
  actions[1].fire("click");
  return buttons.find(b=>b.action==="save").callback();
};
wall.ds=0;
wall.object={doorMeshes:new Set([{texture:{valid:true}}])};
await configure(wall,scene,"upper","retract");
assert.equal(wall.animation.type,"slide");
assert.equal(wall.animation.direction,-1);
assert.equal(saved.mode,"retract");
assert.ok(saved.clipDepth>0);
assert.deepEqual(saved.original,original);
console.log("Retracting door editor and persistence passed");
