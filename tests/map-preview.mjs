import assert from "node:assert/strict";

// Exercise the actual dialog listeners at the size of the reported capture.
globalThis.Hooks={on(){},off(){}};
const {previewCapture,previewOrientation}=await import("../Scripts/map-capture.mjs");
for (const direction of [1,-1]) {
  const layout=previewOrientation(150,660,direction*Math.PI/2);
  assert.deepEqual([layout.width,layout.height],[660,150]);
  assert.deepEqual(layout.local({x:330,y:75}),{x:75,y:330});
  assert.equal(layout.sides[0],direction===1?"right":"left");
  assert.equal(layout.local({x:300,y:75}).y,330+direction*30);
}
assert.deepEqual(previewOrientation(150,660,Math.PI).local({x:10,y:20}),{x:140,y:640});
const source={width:200,height:440,data:new Uint8ClampedArray(200*440*4).fill(255)};
const mesh={visible:true,renderable:true,texture:{valid:true},alpha:1};
const copy={copyFrom(){}};
let outline,disconnected=false;
globalThis.PIXI={
  Graphics:class {
    position={set(){}};
    clear(){return this;}
    lineStyle(){return this;}
    drawRect(...rect){outline=rect;}
    destroy(){}
  },
  Sprite:class {anchor=copy;position=copy;pivot=copy;scale=copy;skew=copy;},
  Matrix:class {translate(){return this;} rotate(){return this;} scale(){return this;}},
  Container:class {children=[];addChild(item){this.children.push(item);}destroy(){}},
  RenderTexture:{create:()=>({destroy(){}})}
};
globalThis.canvas={
  stage:{scale:{x:1},addChild:g=>g,sortChildren(){}},
  tiles:{placeables:[]},primary:{background:mesh,children:[mesh]},
  app:{renderer:{render(){},extract:{canvas:()=>({...source,getContext:()=>({getImageData:()=>source})})}}}
};
globalThis.window={devicePixelRatio:2};
globalThis.ResizeObserver=class {observe(){} disconnect(){disconnected=true;}};
globalThis.ImageData=class {};
let guide;
const context={
  save(){},restore(){},setLineDash(){},beginPath(){},moveTo(x,y){guide=[x,y];},lineTo(x,y){guide.push(x,y);},stroke(){},
  setTransform(){},clearRect(){},translate(){},rotate(){},scale(){},drawImage(){},strokeRect(){},putImageData(){}
};
class Control {
  constructor(dataset={}) {this.dataset=dataset;}
  style={};
  events={};
  addEventListener(key,fn){this.events[key]=fn;}
  setAttribute(){}
  get valueAsNumber(){return Number(this.value);}
  fire(name,props={}) {
    this.events[name]({preventDefault(){},stopPropagation(){},pointerId:1,button:0,...props});
  }
}
globalThis.document={createElement:()=>Object.assign(new Control(),{
  ownerDocument:document,closest:()=>form,getContext:()=>context,setPointerCapture(){},
  clientWidth:600,clientHeight:440,
  getBoundingClientRect:()=>({left:0,top:0,width:600,height:440})
})};
let view;
const host={ownerDocument:document,replaceChildren(v){view=v;}};
const zoom=new Control(),reset=new Control(),thickness=new Control(),offset=new Control();
const tabs=["original","wall","floor","composite"].map(mapTab=>new Control({mapTab}));
const buttons=[2,0].map(zoomFactor=>new Control({zoomFactor}));
const form={
  elements:{thickness,offset,sampling:Object.assign(new Control(),{value:"auto",options:[{},{},{}]})},
  reportValidity:()=>true,
  querySelector:key=>({"[data-map-preview]":host,"[data-map-zoom]":zoom,"[data-map-reset]":reset}[key]??{}),
  querySelectorAll:key=>key==="[data-map-tab]"?tabs:buttons
};
async function wait({render}) {
  render({}, {element:form});
  assert.deepEqual(outline,[-100,-20,200,40]);
  assert.deepEqual(guide,[0,220,200,220]);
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
  assert.deepEqual(guide,[0,219.5,200,219.5]);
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
Object.assign(source,{width:150,height:660,data:new Uint8ClampedArray(150*660*4).fill(255)});
foundry.applications.api.DialogV2.wait=async ({render})=>{
  render({}, {element:form});
  assert.equal(form.elements.sampling.options[1].textContent,"A · right");
  assert.deepEqual(outline,[-75,-30,150,60]);
  // At 600/660 scale, 10 screen pixels moves the right edge by 11 scene pixels.
  view.fire("pointerdown",{clientX:327,clientY:220});
  view.fire("pointerup",{clientX:337,clientY:220});
  assert.deepEqual(outline,[-75,-41,150,71]);
  assert.deepEqual(guide,[0,324.5,150,324.5]);
};
await previewCapture({width:150,x:0,y:0,rotation:Math.PI/2,elevation:0},150);
console.log("Preview zoom, pan, mask precision, tab switching, cancellation and cleanup passed");
