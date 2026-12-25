// Offline estimates for our generated v2 blocks. Reference: BeatLeader analyzer
// 9f6e6f1, PreprocessNotes.CreateNoteGroups, SwingCreation and AnalyzeMap.
// Use mapped arrows and inferred dot directions, not the server's parity model.
const angles = [90,270,180,0,135,45,225,315];
const close = (a,b,limit=67.5) => Math.abs(((a-b+900)%360)-180) < limit;
const angle = (a,b) => Math.atan2(b.y-a.y,b.x-a.x)*180/Math.PI;
const sameCell = (a,b) => a.x===b.x && a.y===b.y;

function follows(a,b) {
  if (sameCell(a,b)) return b.d == null;
  const path=angle(a,b);
  if (a.d == null) return b.d == null || close(path,b.d);
  if (b.d == null) return close(path,a.d);
  return close(a.d,b.d) && (close(path,a.d) || close(path,b.d));
}

function swings(hand, bpm, speed) {
  const result=[];
  for (let i=0; i<hand.length;) {
    const first=hand[i];
    let j=i+1, expected=Infinity;
    for (;j<hand.length;j++) {
      const next=hand[j], gap=(next.t-hand[j-1].t)*60/bpm;
      if (gap<.001) continue;
      const distance=gap*speed, cells=Math.max(1,Math.abs(next.x-first.x),Math.abs(next.y-first.y));
      if (distance>.2 && (distance>=1.3 || !follows(first,next) || next.t-first.t>2*expected*cells)) break;
      if (!Number.isFinite(expected)) expected=(next.t-first.t)/cells;
    }
    let head=first, tail=hand[j-1];
    const previous=result.at(-1), target=previous ? (previous.d+180)%360 : 270;
    let d=head.d ?? tail.d ?? target;
    if (!sameCell(head,tail)) {
      const path=angle(head,tail);
      // The file order of a simultaneous stack isn't necessarily its cut order.
      if ((tail.t-head.t)*60/bpm<.001) {
        if (!close(path,d,90)) [head,tail]=[tail,head];
        d=angle(head,tail);
      } else d=close(path,d,90) || (head.d==null && tail.d==null) ? path : path+180;
    }
    result.push({head,tail,d,multi:j-i>1});
    i=j;
  }
  return result;
}

export function mapStats(notes,bpm,njs) {
  const hands=[[],[]], layers=[0,0,0];
  for (const n of notes) {
    if (n._type!==0 && n._type!==1) continue;
    hands[n._type].push({x:n._lineIndex,y:n._lineLayer,t:n._time,d:angles[n._cutDirection]});
    layers[n._lineLayer]++;
  }
  let linear=0, multi=0, total=0;
  for (const hand of hands) {
    let prev, inLine=true;
    for (const swing of swings(hand,bpm,njs)) {
      total++;
      if (swing.multi) multi++;
      if (prev) {
        const reverse=(prev.d+180)%360;
        const match=close(swing.d,reverse,22.5) &&
          (sameCell(prev.tail,swing.head) || close(angle(prev.tail,swing.head),reverse,22.5));
        if (match && inLine) linear++;
        inLine=match;
      }
      prev=swing;
    }
  }
  const red=hands[0].length, blue=hands[1].length, blocks=red+blue || 1;
  return {linear:linear/(total||1),multi:multi/(total||1),ratio:blue ? red/blue : red ? Infinity : null,
    top:layers[2]/blocks,middle:layers[1]/blocks,bottom:layers[0]/blocks};
}
// Each FlowMapper take uses seed+i. Don't sample the same take in two rows.
export function seedPicker(takes, draw=()=>crypto.getRandomValues(new Uint32Array(1))[0]) {
  const used=new Set();
  return () => {
    for (let attempt=0;attempt<100;attempt++) {
      const seed=draw();
      const ids=Array.from({length:takes},(_,i)=>(seed+i)>>>0);
      if (ids.some(id=>used.has(id))) continue;
      ids.forEach(id=>used.add(id));
      return seed;
    }
    throw Error('Could not pick a fresh seed.');
  };
}
