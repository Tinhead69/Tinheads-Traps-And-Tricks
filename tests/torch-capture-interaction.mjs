// Exercise the Map Capture event handlers without a running Foundry world.
import assert from "node:assert/strict";
import fs from "node:fs";
import vm from "node:vm";
import {reconstruct} from "../Scripts/floor-reconstruction.mjs";
globalThis.Hooks={on:()=>1,off:()=>{}};
const {viewport}=await import("../Scripts/map-capture.mjs");
import {drawTiltFrame,tiltBasis,suggestTiltGuide} from "../Scripts/torch-tilt.mjs";
const code=fs.readFileSync(new URL("../Scripts/rotating-torch.mjs",import.meta.url),"utf8");
class Element {
  constructor(){this.handlers={};this.dataset={};this.style={};this.value="";this.textContent="";this.isConnected=true;}
  addEventListener(type,fn){(this.handlers[type]??=[]).push(fn);}
  send(type,props={}) {
    const e={target:this,button:0,pointerId:1,preventDefault(){},stopPropagation(){},...props};
    for(const fn of this.handlers[type]??[]) fn(e);
  }
  replaceChildren(child){this.child=child;}
  setPointerCapture(){}
}
const w=200,h=120,pixels=new Uint8ClampedArray(w*h*4);
for(let i=0;i<pixels.length;i+=4) pixels.set([95,72,51,255],i);
for(let y=40;y<70;y++) for(let x=95;x<116;x++) pixels.set([255,230,75,255],4*(y*w+x));
const context2d=()=>new Proxy({
  getImageData:()=>({width:w,height:h,data:pixels}),
  createLinearGradient:()=>({addColorStop(){}})
},{get:(o,k)=>k in o?o[k]:(()=>{}),set:(o,k,v)=>(o[k]=v,true)});
class Canvas extends Element {
  constructor(){super();this.ctx=context2d();this.width=w;this.height=h;}
  getContext(){return this.ctx;}
  getBoundingClientRect(){return {left:0,top:0,width:this.width,height:this.height};}
}
const elements=new Map(),root={
  clientWidth:560,
  querySelector(sel){if(!elements.has(sel))elements.set(sel,new Element());return elements.get(sel);},
  querySelectorAll(){return ["outline","flame","finish","auto","plate","hinge","play","reset","zoom-in","zoom-out","fit"].map(n=>{
    const e=this.querySelector('[data-tool="'+n+'"]');e.dataset.tool=n;return e;
  });}
};
let close;
const sandbox={
  document:{createElement:tag=>tag==="canvas"?new Canvas():new Element()},
  window:{innerHeight:800},ImageData:class {constructor(data,width,height){Object.assign(this,{data,width,height});}},
  captureArtwork:()=>new Canvas(),reconstruct,viewport,drawTiltFrame,tiltBasis,suggestTiltGuide,
  trapDialog:()=>({}),performance,requestAnimationFrame:fn=>setTimeout(()=>fn(performance.now()),16),
  cancelAnimationFrame:clearTimeout,ui:{notifications:{warn:()=>{}}},
  foundry:{applications:{api:{DialogV2:{wait:opts=>new Promise(resolve=>{
    close=resolve;opts.render(null,{element:root});
  })}}}}
};
const helpers=code.slice(code.indexOf("export function insidePolygon"),code.indexOf("export function torchPose"))
  .replaceAll("export function","function");
const ui=code.slice(code.indexOf("function imageCanvas"),code.indexOf("async function upload"));
vm.runInNewContext(helpers+"\n"+ui+"\nthis.run=preview;",sandbox);
const pending=sandbox.run({x:100,y:60,width:w,height:h},[{x:75,y:30},{x:130,y:30},{x:130,y:80},{x:75,y:80}]);
const el=s=>root.querySelector(s),tool=n=>el('[data-tool="'+n+'"]').send("click");
const view=el("[data-torch-view]").child;
const scale=Math.min(view.width/w,view.height/h);
const pos=(x,y)=>({clientX:view.width/2+(x-w/2)*scale,clientY:view.height/2+(y-h/2)*scale});
const click=(x,y)=>{view.send("pointerdown",pos(x,y));view.send("pointerup",pos(x,y));};
tool("outline");
for(const p of [[75,30],[130,30],[130,80],[75,80]]) click(...p);
assert.match(el("[data-status]").textContent,/4 points/);
tool("flame"); // automatically finishes the original
view.send("pointerdown",pos(94,39));
for(const p of [[117,39],[117,71],[94,71],[94,39]]) view.send("pointermove",pos(...p));
view.send("pointerup",pos(94,39));
assert.match(el("[data-status]").textContent,/points/);
tool("plate");click(76,55); // automatically finishes the flame
tool("hinge");click(105,55);
tool("play");
await new Promise(r=>setTimeout(r,600));
assert.equal(el("[data-angle]").value,90);
assert.match(el("[data-steps]").textContent,/Flame: set.*Wall plate: set.*Hinge: set/);
assert.match(el("[data-status]").textContent,/90° sideways tilt/);
close(null);await pending;
console.log("Capture interaction passed: click/drag outline, auto-finish, plate, hinge, preview.");
