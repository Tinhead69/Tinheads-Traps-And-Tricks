// Coordinates are local to the straightened capture. Right and bottom are exclusive.
export function reconstruct({width:w,height:h,data}, {left,right,top,bottom}, mode="auto") {
  if (![left,right,top,bottom].every(Number.isInteger) || left<0 || right>w || left>=right
    || top<0 || bottom>h || top>=bottom || data.length!==4*w*h)
    throw new Error("Adjust the selection to fit inside the captured artwork.");
  const size=bottom-top;
  const floor=data.slice(), wall=new Uint8ClampedArray(data.length);
  // Compare rows entirely on one side of the opening. Look for a distinct
  // minimum in mean colour difference with at least two cycles in view.
  function detectRepeat(edge,sign,depth) {
    const limit=Math.floor(depth/2);
    if (limit<4) return null;
    const scores=[Infinity];
    // Skipping regularly spaced rows can miss every grout line. Sample
    // columns instead and bound work for long, high-resolution captures.
    const columns=Math.max(3,Math.min(32,Math.floor(6400/depth)));
    const stepX=Math.ceil((right-left)/columns);
    for (let lag=1;lag<=limit;lag++) {
      let error=0, count=0, total=0;
      for (let k=0;k<depth-lag;k++) {
        const y=edge+sign*k;
        for (let x=left;x<right;x+=stepX) {
          const i=4*(w*y+x),j=i+4*w*sign*lag;
          total++;
          if (!data[i+3] || !data[j+3]) continue;
          // RMS preserves narrow, high-contrast details against plain stone.
          error+=(data[i]-data[j])**2+(data[i+1]-data[j+1])**2+(data[i+2]-data[j+2])**2;
          count++;
        }
      }
      scores.push(count>=total*0.9 ? Math.sqrt(error/(3*count)) : Infinity);
    }
    const valid=scores.filter(Number.isFinite).sort((a,b)=>a-b);
    if (valid.length<4) return null;
    const baseline=valid[Math.floor(valid.length*0.75)];
    if (baseline<3) return null; // A plain floor has no measurable repeat.
    const threshold=Math.min(18,baseline*0.45,valid[0]+Math.max(0.5,baseline*0.04));
    for (let period=2;period<=limit;period++) {
      const score=scores[period];
      if (score>threshold || score>=scores[period-1] || score>(scores[period+1]??Infinity)) continue;
      if (period*2<=limit && scores[period*2]>baseline*0.65) continue;
      return {period};
    }
    return null;
  }
  // Compare strips at different offsets along the wall normal. A whole number
  // of paving repeats should match both seams, even if the grid is unrelated.
  function sample(sign,depth) {
    if (!depth) return null;
    const edge=sign<0 ? top-1 : bottom;
    const repeat=detectRepeat(edge,sign,depth);
    if (repeat) {
      const {period}=repeat;
      // Wrap donor rows when the missing wall spans several whole tiles.
      return {period,shift:period*Math.ceil(size/period),row(y) {
        return y+sign*period*Math.ceil(Math.abs(y-edge)/period);
      }};
    }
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
    return {shift:matched?shift:0,row(y) {
      if (matched) return y+sign*shift;
      const k=(Math.abs(y-edge)-1)%(2*depth);
      return edge+sign*Math.min(k,2*depth-1-k);
    }};
  }
  const a=sample(-1,top), b=sample(1,h-bottom);
  if ((!a && !b) || (mode==="a" && !a) || (mode==="b" && !b))
    throw new Error("Leave some floor outside the mask on the selected side.");
  // Split across the thickness of the actual mask, even after it is moved.
  // An odd extra pixel belongs to A. Identical predictions join seamlessly.
  const split=Math.ceil((top+bottom)/2);
  let missing=0;
  for (let y=top;y<bottom;y++) {
    const start=(w*y+left)*4, end=(w*y+right)*4;
    wall.set(data.subarray(start,end),start);
    const preferA=mode==="a" || (mode!=="b" && y<split);
    const da=((a?.row(y)??0)-y)*w*4, db=((b?.row(y)??0)-y)*w*4;
    for (let i=start;i<end;i+=4) {
      const validA=a && data[i+da+3], validB=b && data[i+db+3];
      if ((!validA && !validB) || (mode==="a" && !validA) || (mode==="b" && !validB)) {
        missing++;
        continue;
      }
      const offset=validA && (preferA || !validB) ? da : db;
      for (let k=i;k<i+4;k++) floor[k]=data[k+offset];
    }
  }
  // Binary mask: replace selected pixels exactly, including source alpha.
  const composite=floor.slice();
  for (let y=top;y<bottom;y++) {
    const i=(y*w+left)*4;
    composite.set(wall.subarray(i,i+4*(right-left)),i);
  }
  return {wall,floor,composite,missing,offsets:[a?.shift,b?.shift],periods:[a?.period,b?.period]};
}
