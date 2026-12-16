// Coordinates are local to the straightened capture. Right and bottom are exclusive.
export function reconstruct({width:w,height:h,data}, {left,right,top,bottom}, mode="auto") {
  if (![left,right,top,bottom].every(Number.isInteger) || left<0 || right>w || left>=right
    || top<0 || bottom>h || top>=bottom || data.length!==4*w*h)
    throw new Error("Adjust the selection to fit inside the captured artwork.");
  const size=bottom-top;
  const floor=data.slice(), wall=new Uint8ClampedArray(data.length);
  // Compare strips at different offsets along the wall normal. A whole number
  // of paving repeats should match both seams, even if the grid is unrelated.
  function sample(sign,depth) {
    if (!depth) return null;
    const edge=sign<0 ? top-1 : bottom;
    const stride=Math.max(1,Math.ceil((right-left)/48));
    let best=Infinity, shift=0;
    const band=Math.min(12,Math.max(1,Math.floor(depth/6)));
    for (let d=size;d<=depth-band;d++) {
      let error=0,count=0;
      for (let k=0;k<band;k++) {
        for (const y of [edge+sign*k,edge-sign*(size+1+k)]) {
          const other=y+sign*d;
          if (y<0 || y>=h || other<0 || other>=h || (other>=top && other<bottom)) continue;
          for (let x=left;x<right;x+=stride) {
            const i=4*(y*w+x), j=4*(other*w+x);
            if (!data[i+3]) continue;
            error+=data[j+3] ? Math.abs(data[i]-data[j])+Math.abs(data[i+1]-data[j+1])
              +Math.abs(data[i+2]-data[j+2]) : 765;
            count+=3;
          }
        }
      }
      if (count && error/count<best) { best=error/count; shift=d; }
      if (best===0) break;
    }
    // Short or irregular samples use reflection to keep the nearest seam continuous.
    const matched=best<=18;
    return {best,shift:matched?shift:0,row(y) {
      if (matched) return y+sign*shift;
      const k=(Math.abs(y-edge)-1)%(2*depth);
      return edge+sign*Math.min(k,2*depth-1-k);
    }};
  }
  const a=sample(-1,top), b=sample(1,h-bottom);
  if ((!a && !b) || (mode==="a" && !a) || (mode==="b" && !b))
    throw new Error("Leave some floor outside the mask on the selected side.");
  let missing=0;
  for (let y=top;y<bottom;y++) {
    const start=(w*y+left)*4, end=(w*y+right)*4;
    wall.set(data.subarray(start,end),start);
    const t=(y-top+0.5)/size;
    const weight=mode==="a" || !b ? 0 : mode==="b" || !a ? 1 :
      a.best+8<b.best ? 0 : b.best+8<a.best ? 1 : t*t*(3-2*t);
    const da=((a?.row(y)??0)-y)*w*4, db=((b?.row(y)??0)-y)*w*4;
    for (let i=start;i<end;i+=4) {
      const validA=a && data[i+da+3], validB=b && data[i+db+3];
      if ((!validA && !validB) || (mode==="a" && !validA) || (mode==="b" && !validB)) {
        missing++;
        continue;
      }
      const mix=!validA ? 1 : !validB ? 0 : weight;
      for (let k=i;k<i+4;k++) floor[k]=data[k+da]*(1-mix)+data[k+db]*mix;
    }
  }
  // Binary mask: replace selected pixels exactly, including source alpha.
  const composite=floor.slice();
  for (let y=top;y<bottom;y++) {
    const i=(y*w+left)*4;
    composite.set(wall.subarray(i,i+4*(right-left)),i);
  }
  return {wall,floor,composite,missing,offsets:[a?.shift,b?.shift]};
}
