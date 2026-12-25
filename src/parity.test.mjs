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
for (const model of ['flow','flow-v2']) for (const mode of ['Strict','Stricter'])
test(`${model} ${mode}: legal choices for every prior swing pair and event size`,()=>{
  const {pats,legal}=JSON.parse(readFileSync(new URL(`../${model}/tables.json`,import.meta.url)));
  const used=new Set(legal.flat(2));
  const shapes=pats.map((p,i)=>used.has(i)?pattern(p):null);
  for(const i of used) if(i) assert(shapes[i]);
  const states=[null];
  for(let d=0;d<8;d++) {
    const prev=tryCut(null,0,pattern([[1,1,d]]),mode);
    states.push(prev);
    if(d===2 || d===3) states.push({...prev,back:true});
  }
  const masks=states.map(prev=>shapes.map((shape,i)=>!i||!!tryCut(prev,.1,shape,mode)));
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
test('Stricter rejects quarter turns even after rests, not a 45° return',()=>{
  for (const t of [.045,.2,5]) {
    for (const d of [2,3]) {
      const side=pattern([[1,1,d]]);
      assert(tryCut(start,t,side,'Strict'));
      assert.equal(tryCut(start,t,side,'Stricter'),null);
    }
    for (const d of [0,4,5]) assert(tryCut(start,t,pattern([[1,1,d]]),'Stricter'));
    for (const d of [1,6,7]) assert(!tryCut(start,t,pattern([[1,1,d]]),'Stricter'));
  }
});
test('Stricter stops gradual rolls into palm-up cuts in either direction',()=>{
  for (const [diagonal,side,inverted] of [[4,3,6],[5,2,7]]) {
    const cut=(prev,t,d,mode='Stricter')=>tryCut(prev,t,pattern([[1,1,d]]),mode);
    const first=cut(start,.15,diagonal), edge=cut(first,.3,side);
    assert(first && edge);
    assert(cut(edge,.45,diagonal)); // unwind
    assert(cut(edge,.45,inverted,'Strict'));
    assert(!cut(edge,.45,inverted)); // another 45° would turn the palm up
  }
});
test('Stricter checks dot axes without treating a sweep or stack as extra swings',()=>{
  const tail=tryCut(start,.03,low,'Stricter');
  assert(tail.sweep && tail.back===start.back);
  const stack=tryCut(tail,.2,pattern([[0,0,8],[0,2,8]]),'Stricter');
  assert(stack.back && stack.d===0);
  const dot=tryCut(stack,.4,pattern([[0,1,8]]),'Stricter');
  assert(!dot.back && dot.d===1);
  assert(!tryCut(dot,.6,pattern([[0,0,8],[1,0,8]]),'Stricter'));
  // A 2:1 dot stack needs more than 45° from vertical, not a true diagonal.
  assert(!tryCut(dot,.6,pattern([[0,0,8],[2,1,8]]),'Stricter'));
});
