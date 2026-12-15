import assert from "node:assert/strict";
globalThis.Hooks={on(){},once(){}};
const {drawBarrier}=await import("../Scripts/trap-creation.mjs");
const snap={active:true};
globalThis.ui={controls:{controls:{tiles:{tools:{snap}}}},notifications:{warn(){}}};
globalThis.CONST={GRID_SNAPPING_MODES:{VERTEX:4}};
globalThis.window={addEventListener(){},removeEventListener(){}};
let overlay;
globalThis.PIXI={Rectangle:class {},Graphics:class {
  on(name,fn){this[name]=fn}
  clear(){this.line=[];return this}
  lineStyle(){return this}
  beginFill(){return this}
  moveTo(x,y){this.line=[x,y];return this}
  lineTo(x,y){this.line.push(x,y);return this}
  endFill(){}
  destroy(){this.destroyed=true}
}};
globalThis.canvas={stage:{scale:{x:1},addChild(o){overlay=o},sortChildren(){}},dimensions:{rect:{}},
  grid:{isSquare:true,getSnappedPoint({x,y},{mode}){
    assert.equal(mode,4);
    return {x:Math.round(x/100)*100,y:Math.round(y/100)*100};
  }}};
const event=(x,y)=>({button:0,stopPropagation(){},getLocalPosition:()=>({x,y})});
for (const [active,square,x,y,expected] of [
  [true,true,15,191,[300,200,0,200]],
  [true,true,290,455,[300,200,300,500]],
  [true,true,408,24,[300,200,400,0]],
  [false,true,408,24,[279,174,408,24]],
  [true,false,408,24,[279,174,408,24]]
]) {
  snap.active=active;
  canvas.grid.isSquare=square;
  const result=drawBarrier();
  if (active && square) {
    overlay.pointerdown(event(12,12));
    overlay.pointerup(event(20,20));
    assert.ok(!overlay.destroyed);
  }
  overlay.pointerdown(event(279,174));
  overlay.pointermove(event(x,y));
  assert.deepEqual(overlay.line,expected);
  overlay.pointerup(event(x,y));
  assert.deepEqual((await result).points,expected);
}
