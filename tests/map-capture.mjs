import assert from "node:assert/strict";
import {reconstruct} from "../Scripts/floor-reconstruction.mjs";
import {mountPreview} from "../Scripts/trap-dialog.mjs";
// v14 leaves the container but removes inline canvases. Re-rendering must
// replace the old drawing surface so listeners never accumulate.
const host={
  ownerDocument:{createElement(tag){assert.equal(tag,"canvas");return {style:{},getContext:type=>type};}},
  replaceChildren(child){this.child=child;}
};
const root={querySelector:selector=>selector==="[data-map-preview]" ? host : null};
const view=mountPreview(root,"[data-map-preview]",200,440);
assert.equal(host.child,view);
assert.equal(view.getContext("2d"),"2d");
assert.deepEqual([view.width,view.height],[200,440]);
assert.notEqual(mountPreview(root,"[data-map-preview]",200,440),view);
assert.throws(()=>mountPreview(root,"[missing]",200,440),/container/);
globalThis.Hooks={on(){}};
const {captureFrame}=await import("../Scripts/map-capture.mjs");

const door={width:410,x:300,y:250,rotation:Math.PI/4,elevation:-30};
assert.deepEqual(captureFrame(door,100),{...door,height:440,thickness:40});
const width=20,height=90;
const rect={left:3,top:40,right:17,bottom:50};
function make(color) {
  const data=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++)
    data.set(color(x,y),4*(y*width+x));
  return {data,width,height};
}
const pattern=(x,y)=>[x*8,(y%12)*20,60,255];
const inside=(x,y)=>y>=40 && y<50 && x>=3 && x<17;
const stone=[9,8,7,255];
const original=make((x,y)=>inside(x,y)?stone:pattern(x,y));
const before=original.data.slice();
const output=reconstruct(original,rect);
assert.deepEqual(output.floor,make(pattern).data);
assert.deepEqual(output.wall,make((x,y)=>inside(x,y)?stone:[0,0,0,0]).data);
assert.deepEqual(output.composite,before);
assert.deepEqual(original.data,before);
assert.deepEqual(output.offsets,[12,12]);
const black=[0,0,0,255], white=[255,255,255,255];
const rooms=make((x,y)=>inside(x,y)?stone:y<40?black:white);
const pixel=(r,y)=>[...r.floor.slice(4*(width*y+6),4*(width*y+6)+4)];
assert.deepEqual(pixel(reconstruct(rooms,rect,"a"),45),black);
assert.deepEqual(pixel(reconstruct(rooms,rect,"b"),45),white);
const edge=make((x,y)=>y<40?[0,0,0,0]:y<50?stone:white);
assert.equal(reconstruct(edge,rect,"a").missing,140);
assert.deepEqual(pixel(reconstruct(edge,rect),42),white);
assert.deepEqual(reconstruct(edge,{...rect,top:1,bottom:89}).composite,edge.data);
assert.throws(()=>reconstruct(original,{...rect,right:100}));
console.log("Map capture, pattern matching, mask, composite, manual sampling and transparency passed");
