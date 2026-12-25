import test from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import { pattern, assess, cues, riskPenalty } from "./parity.mjs";
const down = pattern([[0,2,1]]), low = pattern([[0,1,1]]), up = pattern([[1,0,0]]);
const event=(time,other={})=>({time, pace:.16, ...other});
const tryCut=(a,t,b,mode="Strict",extra={},allow=50)=>assess(a,b,event(t,extra),mode,allow);
const start=tryCut(null,0,down);
test('flag identical and adjacent cuts at any interval, but allow normal flow',()=>{
 for(const t of [.045,.16,5])for(const d of [1,6,7])assert.equal(tryCut(start,t,pattern([[0,1,d]])),null);
 assert(tryCut(start,.12,up));assert(tryCut(start,.12,pattern([[0,2,2]])));
 assert(tryCut(start,.16,pattern([[1,0,0],[1,1,0]])));
});
test('one continuous sweep needs real forward travel and compatible arrows',()=>{
 const tail=tryCut(start,.03,low);assert(tail?.sweep);assert.equal(tail.back,start.back);
 assert.equal(tryCut(start,.03,down),null);assert.equal(tryCut(start,.03,pattern([[1,2,1]])),null);
 assert.equal(tryCut(start,.03,pattern([[0,1,1],[0,2,1]])),null);
 assert.equal(tryCut(tail,.19,down),null);assert(tryCut(tail,.19,up));
});
test('Smart needs recovery and a cue, Strict has no reset exception',()=>{
 const cue={motif:true,accent:true};
 assert.equal(tryCut(start,.15,down,'Smart',cue,100),null);
 assert.equal(tryCut(start,.4,down,'Smart'),null);
 assert(tryCut(start,.46,down,'Smart',cue)?.reset);
 assert(tryCut(start,1,down,'Smart')?.reset);assert(!tryCut(start,1,down,'Smart',cue,0));
 assert(!tryCut(start,1,down,'Strict',cue));
});
test('dot-only swing may use the natural return direction',()=>{
 const dot=tryCut(start,.18,pattern([[0,1,8]]));assert(dot);assert(tryCut(dot,.35,down));
});
test('avoid using dot chains as a shortcut around parity',()=>{
  const any=pattern([[0,1,8]]);
  const first=tryCut(start,.18,any), second=tryCut(first,.36,any);
  assert(second.cost>first.cost+1);
  const afterRest=tryCut(second,2,any);
  assert.equal(first.cost,afterRest.cost);
});
test('all eight directions reject exactly the same and adjacent arrows',()=>{
  // Clockwise from up; independent of the decoder direction vectors.
  const order=[0,5,3,7,1,6,2,4];
  order.forEach((d,i)=>{
    const prev=tryCut(null,0,pattern([[1,1,d]]));
    order.forEach((next,j)=>{
      const distance=Math.abs(i-j);
      assert.equal(!!tryCut(prev,.18,pattern([[1,1,next]])), distance>=2 && distance<=6);
    });
  });
});
test('recovery, allowance, and repeated resets affect sampling',()=>{
  const cue={motif:true, accent:true};
  assert(!tryCut(start,.32,down,'Smart',cue,50));
  assert(tryCut(start,.32,down,'Smart',cue,100));
  assert(!tryCut(start,.5,down,'Smart',{accent:true}));
  assert(!tryCut(start,.5,down,'Smart',{motif:true}));
  const reset=tryCut(start,.5,down,'Smart',cue);
  assert(reset.cost>tryCut(start,.5,down,'Smart',cue,100).cost);
  assert(reset.cost<tryCut(reset,1,down,'Smart',cue).cost);
});
test('shipped vocabulary leaves choices for all prior cut pairs and event sizes',()=>{
  const {pats,legal}=JSON.parse(readFileSync(new URL('../flow/tables.json',import.meta.url)));
  const used=new Set(legal.flat(2));
  const shapes=pats.map((p,i)=>used.has(i)?pattern(p):null);
  for(const i of used) if(i) assert(shapes[i]);
  const masks=Array.from({length:8},(_,d)=>{
    const prev=tryCut(null,0,pattern([[1,1,d]]));
    return shapes.map((shape,i)=>!i||!!tryCut(prev,.1,shape));
  });
  for(const left of masks) for(const right of masks) for(let n=1;n<=4;n++) {
    const [l,r]=legal[n];
    assert(l.some((id,k)=>left[id]&&right[r[k]]));
    // Before another attack within 45 ms, either hand can take the whole hit.
    if(n<=2){
      assert(l.some((id,k)=>!r[k]&&left[id]));
      assert(r.some((id,k)=>!l[k]&&right[id]));
    }
  }
});
test('look ahead for a matching accent and penalize sharp local strain',()=>{
 const e=[0,.15,.3,.6,.75,.9,1.2].map((time,i)=>({time,i,count:i%3?1:2}));
 const p=Float32Array.from(e.flatMap((x,i)=>i%3?[.2,.1,.02]:[.95,.8,.7]));
 const plan=cues(e,p);assert(plan[0].motif&&plan[0].accent);assert(!plan[1].accent);
 assert(riskPenalty([[0,0,1,1,1,0],[]])>riskPenalty([[0,0,0,0,0,0],[]]));
});
