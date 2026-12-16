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
      // A good average can hide a single dark rail. Verify the rows we
      // would actually copy against the next full cycle on this side.
      let consistent=true;
      for (let k=0;k<Math.min(size,period);k++) {
        const y=edge+sign*(period-1-k);
        let error=0,count=0;
        for (let x=left;x<right;x+=stepX) {
          const i=4*(w*y+x),j=i+4*w*sign*period;
          if (!data[i+3] || !data[j+3]) continue;
          error+=(data[i]-data[j])**2+(data[i+1]-data[j+1])**2+(data[i+2]-data[j+2])**2;
          count++;
        }
        if (!count || Math.sqrt(error/(3*count))>Math.max(12,score*3)) {
          consistent=false;
          break;
        }
      }
      if (consistent) return {period};
    }
    return null;
  }
  // Estimate grout direction from local brightness gradients. Along a joint
  // the brightness is nearly constant, so dx/dy = -Ix*Iy / Ix² in aggregate.
  function jointSlopes(edge,sign,depth) {
    const slopes=new Float32Array(right-left);
    const luma=i=>0.25*data[i]+0.5*data[i+1]+0.25*data[i+2];
    for (let x=left;x<right;x++) {
      let xx=0,xy=0,yy=0;
      for (let k=1;k<Math.min(depth-1,9);k++) {
        const y=edge+sign*k;
        for (let u=Math.max(left+1,x-5);u<=Math.min(right-2,x+5);u++) {
          const i=4*(y*w+u);
          if (!data[i+3] || !data[i-1] || !data[i+7] || !data[i+3-w*4] || !data[i+3+w*4]) continue;
          const gx=luma(i+4)-luma(i-4), gy=luma(i+4*w)-luma(i-4*w);
          xx+=gx*gx; xy+=gx*gy; yy+=gy*gy;
        }
      }
      // Ignore weak, conflicting or nearly horizontal features.
      if (xx>200 && xy*xy>0.45*xx*yy && Math.abs(xy)<=xx)
        slopes[x-left]=-xy/xx;
    }
    return slopes;
  }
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
    // A similar colour elsewhere can be another wall. Without a confirmed
    // repeat stay close to this side of the mask and never score against B.
    const reach=Math.min(depth,32);
    return {shift:0,slopes:jointSlopes(edge,sign,depth),row(y) {
      const k=(Math.abs(y-edge)-1)%(2*reach);
      return edge+sign*Math.min(k,2*reach-1-k);
    }};
  }
  function donor(side,x,y,row) {
    const slope=side.slopes?.[x-left] ?? 0;
    const u=x+Math.round(slope*Math.max(-16,Math.min(16,row-y)));
    return 4*(row*w+(u>=left && u<right ? u : x));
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
    const first=preferA ? a : b, second=preferA ? b : a;
    const row=first?.row(y), fallback=second?.row(y);
    for (let i=start,x=left;i<end;i+=4,x++) {
      let j=first ? donor(first,x,y,row) : -1;
      if ((j<0 || !data[j+3]) && mode==="auto" && second) j=donor(second,x,y,fallback);
      if (j<0 || !data[j+3]) {
        missing++;
        continue;
      }
      for (let k=0;k<4;k++) floor[i+k]=data[j+k];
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
