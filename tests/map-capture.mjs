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
const {captureFrame,viewport,maskEdge}=await import("../Scripts/map-capture.mjs");
const fit=viewport(200,440,600,330);
assert.deepEqual(fit.point(225,0),{x:0,y:0});
assert.deepEqual(fit.point(375,330),{x:200,y:440});
const detail=viewport(200,440,600,330,8,80,250);
assert.deepEqual(detail.point(300,165),{x:80,y:250});
assert.deepEqual(detail.point(360,105),{x:90,y:240});
assert.deepEqual(viewport(200,440,600,330,8,-100,999).point(0,330),{x:0,y:440});
assert.deepEqual(viewport(200,440,600,330,1,0,0).point(300,165),{x:100,y:220});

const {pivotFrame}=await import("../Scripts/pivot-wall.mjs");
for (const [coords,rotation] of [
  [[100,200,400,203],0],[[100,203,400,200],0],
  [[400,203,100,200],-Math.PI],[[400,200,100,203],Math.PI],
  [[100,200,103,500],Math.PI/2],[[103,500,100,200],-Math.PI/2]
]) {
  const door=Object.freeze(pivotFrame(coords,1,-30));
  const frame=captureFrame(door,150);
  assert.deepEqual(frame,{...door,width:900,rotation,height:660,thickness:60,padding:300});
  assert.equal(frame.x,(coords[0]+coords[2])/2);
  assert.equal(frame.y,(coords[1]+coords[3])/2);
}
const diagonalFrame=captureFrame(pivotFrame([0,0,500,500],1,0),100);
assert.equal(diagonalFrame.height,440);
assert.equal(diagonalFrame.width,1107);
const radians=d=>d*Math.PI/180;
// A scene-axis tile repeat crosses both x and y in the straightened image.
{
  const rotation=radians(69.3);
  const {width,height,padding}=captureFrame({rotation,width:291},150);
  assert.deepEqual([width,height,padding],[891,660,300]);
  const mask={left:300,right:591,top:300,bottom:360};
  const expected=new Uint8ClampedArray(width*height*4);
  for(let y=0;y<height;y++) for(let x=0;x<width;x++) {
    // The two repeat vectors are (53,20) and (-20,53).
    const a=(53*x+20*y)%3209,b=(53*y-20*x+3209*10)%3209;
    const v=a<220 || b<220 ? 15 : 80+(a%23);
    expected.set([v,v,v,255],4*(y*width+x));
  }
  const data=expected.slice();
  for(let y=mask.top;y<mask.bottom;y++) data.fill(0,4*(y*width+mask.left),4*(y*width+mask.right));
  const result=reconstruct({width,height,data},mask,"auto",rotation);
  assert.ok(result.lateral.every(Boolean));
  assert.ok(result.floor.every((v,i)=>v===expected[i]));
  assert.ok(result.composite.every((v,i)=>v===data[i]));
}
for(const [input,expected] of [[0.57,0],[3,0],[3.01,3.01],[22.5,22.5],[42,45],[44.3,45],
  [48,45],[48.01,48.01],[88.5,90],[135.8,135],[-44,-45],[-133,-135],[179,180]]) {
  const door=Object.freeze({rotation:radians(input),width:300,x:100,y:200});
  assert.ok(Math.abs(captureFrame(door,150).rotation-radians(expected))<1e-10);
  assert.equal(captureFrame(door,150,"exact").rotation,door.rotation);
}
const sloped={rotation:radians(44.3),width:300};
assert.equal(captureFrame(sloped,150,"horizontal").rotation,0);
assert.equal(captureFrame(sloped,150,"vertical").rotation,Math.PI/2);
assert.equal(captureFrame(sloped,150,"custom",22.5).rotation,Math.PI/8);
assert.throws(()=>captureFrame(sloped,150,"custom",NaN));
const width=20,height=90;
const rect={left:3,top:40,right:17,bottom:50};
assert.equal(maskEdge(rect,{x:8,y:40.5},1),"top");
assert.equal(maskEdge(rect,{x:17,y:48},1),"right");
assert.equal(maskEdge(rect,{x:8,y:45},1),undefined);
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
assert.deepEqual(output.periods,[12,12]);
// A wall wider than either donor area, staggered rows and narrow grout lines.
const wide={left:0,right:width,top:25,bottom:65};
const paving=(x,y)=>y%6===0 || (x+Math.floor(y/6)*4)%8===0 ? [10,10,10,255] : [90,120,150,255];
const tiled=make((x,y)=>y>=25 && y<65?stone:paving(x,y));
const repaired=reconstruct(tiled,wide);
assert.deepEqual(repaired.periods,[12,12]);
assert.deepEqual(repaired.floor,make(paving).data);
// Thin grout used to disappear when the detector skipped every second row.
for (const [depth,periods] of [[200,[2,4,5,8,10,12,16,20,25,40,50,64,80,100]],
  [300,[10,20,25,40,50,75,100,125,150]]]) {
  const size=depth/5, bottom=depth+size, h=bottom+depth;
  for (const period of periods) {
    const pixels=new Uint8ClampedArray(200*h*4).fill(255);
    for (let y=0;y<h;y++) for (let i=y*800+2;i<(y+1)*800;i+=4)
      pixels[i]=y%period===0 ? 0 : 150;
    const data=pixels.slice();
    data.fill(255,depth*800,bottom*800);
    const result=reconstruct({data,width:200,height:h},{left:0,right:200,top:depth,bottom});
    assert.deepEqual(result.periods,[period,period]);
    assert.ok(result.floor.every((value,i)=>value===pixels[i]),"Grout alignment at "+period);
  }
}
const noise=make((x,y)=>[(x*71+y*y*29)%251,(x*y*33+y)%241,(y*101+x*x)%251,255]);
assert.deepEqual(reconstruct(noise,rect).periods,[undefined,undefined]);
const black=[0,0,0,255], white=[255,255,255,255];
const rooms=make((x,y)=>inside(x,y)?stone:y<40?black:white);
assert.deepEqual(reconstruct(rooms,rect).periods,[undefined,undefined]);
const pixel=(r,y)=>[...r.floor.slice(4*(width*y+6),4*(width*y+6)+4)];
const joined=reconstruct(rooms,rect);
for(let y=40;y<50;y++) assert.deepEqual(pixel(joined,y),y<45?black:white);
// A displaced mask between dissimilar floors must follow the selection,
// including when only one side has a strong repeat.
for (const bottom of [32,33]) {
  const mask={...rect,top:20,bottom};
  const material=(x,y)=>y<20 ? paving(x,y) : [170+y%9,20,x*3,255];
  const mixed=make((x,y)=>x>=3&&x<17&&y>=20&&y<bottom ? stone : material(x,y));
  const automatic=reconstruct(mixed,mask);
  const sideA=reconstruct(mixed,mask,"a"),sideB=reconstruct(mixed,mask,"b");
  for(let y=20;y<bottom;y++) {
    assert.deepEqual(pixel(automatic,y),pixel(y<26+(bottom%2)?sideA:sideB,y));
  }
  assert.deepEqual(automatic.composite,mixed.data);
}
assert.deepEqual(pixel(reconstruct(rooms,rect,"a"),45),black);
assert.deepEqual(pixel(reconstruct(rooms,rect,"b"),45),white);
// A second rail inside a superficially matching donor strip must not
// reappear in the doorway. Use the reported mask and capture dimensions.
{
  const width=304,height=660,top=316,bottom=345;
  const data=new Uint8ClampedArray(width*height*4);
  const rail=[5,9,17,255];
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const c=y<top ? 35 : 48;
    const value=c+(x*13+y*y*17+x*y)%11;
    const isRail=(y>=top && y<bottom) || y===top-22 || y===bottom+20;
    data.set(isRail ? rail : [value,value,value,255],4*(y*width+x));
  }
  const fixed=reconstruct({width,height,data},{top,bottom,left:0,right:width});
  for (let y=top;y<bottom;y++) for (let x=0;x<width;x++) {
    const value=fixed.floor[4*(y*width+x)];
    assert.ok(y<331 ? value>=35 && value<=45 : value>=48 && value<=58);
  }
}
// The diagonal grout line continues into the opening rather than doubling back.
const diagonal=make((x,y)=>inside(x,y)?stone:y>=50?white:x===y-31?black:[80,80,80,255]);
const extended=reconstruct(diagonal,rect);
for (let y=40;y<44;y++) {
  const i=4*(y*width+y-31);
  assert.equal(extended.floor[i],0);
}
const edge=make((x,y)=>y<40?[0,0,0,0]:y<50?stone:white);
assert.equal(reconstruct(edge,rect,"a").missing,140);
assert.deepEqual(pixel(reconstruct(edge,rect),42),white);
assert.deepEqual(reconstruct(edge,{...rect,top:1,bottom:89}).composite,edge.data);
assert.throws(()=>reconstruct(original,{...rect,right:100}));
console.log("Map capture, pattern matching, mask, composite, manual sampling and transparency passed");
