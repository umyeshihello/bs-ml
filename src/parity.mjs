// Both hands use the decoder's left-facing coordinate system until export.
const dir = [[0,1],[0,-1],[-1,0],[1,0],[-1,1],[1,1],[-1,-1],[1,-1]];
const opposite = [1,0,3,2,7,6,5,4];
const dot = (a,b) => dir[a][0]*dir[b][0] + dir[a][1]*dir[b][1];

// A token is a single swing, not one swing per block. Precompute its axis.
export function pattern(notes) {
  if (!notes.length || notes.length > 2) return null;
  const a = notes[0], b = notes.at(-1), dx = b[0]-a[0], dy = b[1]-a[1];
  const arrow = notes.find(n => n[2] !== 8)?.[2];
  if (notes.some(n => n[2] !== 8 && n[2] !== arrow)) return null;
  if (notes.length === 2 && !dx && !dy) return null;
  if (arrow !== undefined && dx*dir[arrow][1] !== dy*dir[arrow][0]) return null;
  // Dot stacks can be oblique. Use the closest of the eight axes for parity.
  const axis = dir.findIndex(([x,y]) => x === Math.sign(dx) && y === Math.sign(dy));
  const oblique = dx !== 0 && dy !== 0 && Math.abs(dx) !== Math.abs(dy);
  return {a,b,arrow,axis,oblique};
}

function forward(dx, dy, d) {
  const [x,y] = dir[d], projection = x*dx+y*dy;
  return projection > 0 && projection >= Math.abs(x*dy-y*dx);
}

// Pure transition: only the chosen token advances the hand. A positive dot
// product on this eight-way grid means identical or 45 degrees apart.
export function assess(prev, pat, e, mode, allowance) {
  // An oblique dot stack's rounded axis can hide a turn beyond 45°.
  if (!pat || (mode === 'Stricter' && pat.oblique)) return null;
  const time = e.time, gap = prev ? time-prev.time : Infinity;
  const sweep = gap < .045-1e-9;
  const target = !prev ? 1 : sweep ? prev.d : opposite[prev.d];
  const {a,b,arrow,axis} = pat;
  const d = arrow ?? (axis < 0 ? target : dot(axis,target) < 0 ? opposite[axis] : axis);
  const flip = axis >= 0 && dot(axis,d) < 0;
  const entry = flip ? b : a, exit = flip ? a : b;
  const dx = prev ? entry[0]-prev.exit[0] : 0, dy = prev ? entry[1]-prev.exit[1] : 0;
  if (sweep) {
    if (gap <= 0 || d !== prev.d || !forward(dx,dy,d)) return null;
    return {...prev, time, exit, sweep, cost:0, risk:0};
  }
  // Opposite cuts need no wrist rotation. Of the turns Strict allows,
  // perpendicular cuts require 90° rather than 0° or 45°.
  if (mode === 'Stricter' && prev && dot(prev.d,d) === 0) return null;
  const travel = Math.sqrt(dx*dx + dy*dy);
  const reset = !!prev && dot(prev.d,d) > 0;
  // Dot tokens can become self-reinforcing under autoregressive sampling.
  // Keep occasional free cuts, but avoid replacing hard patterns with dot chains.
  const recent = gap < .65 ? prev.dotLoad : 0;
  const free = arrow === undefined;
  const dotLoad = .65*recent + (free ? 1 : 0);
  let cost = free ? .36 + 1.5*recent : 0, risk = 0;
  if (reset) {
    const freedom = allowance / 100;
    const rest = gap >= Math.max(.62, Math.min(1.15, 2.4*e.pace));
    const recovered = gap >= .30 + .10*(1-freedom) + .02*travel;
    if (mode !== 'Smart' || !allowance || !recovered || !(rest || (e.accent && e.motif))) return null;
    risk = (rest ? .12 : .5) + (prev.reset ? .4 : 0);
    cost += 2.4*(1-freedom) + risk;
  }
  const back = !prev || reset ? dir[d][1] > 0 : !prev.back;
  // Several small turns can still wind past horizontal into a palm-up cut.
  const inverted = dir[d][1]*(back ? 1 : -1) < 0;
  if (mode === 'Stricter' && inverted) return null;
  if (prev && gap < .4) {
    // A quarter turn, a long reach or a twisted return is harder at speed.
    const urgency = Math.min(1, (.4-gap)/.27);
    const turn = dot(prev.d,d) === 0 ? .35 : 0;
    const twist = inverted ? .3 : 0;
    const strain = urgency*(turn + twist + .22*Math.max(0, travel-1.5));
    cost += strain;
    risk += strain;
  }
  return {time, d, exit, back, reset, sweep, cost, risk, dotLoad};
}

// Look in both directions for another accent with the same block counts
// and two matching rhythmic intervals. Use actual (possibly snapped) times.
export function cues(events, p) {
  const strength = events.map(({i}) => p[3*i]+p[3*i+1]+p[3*i+2]);
  const gap = i => events[i+1].time-events[i].time;
  const result = events.map((e,i) => {
    const lo = Math.max(0,i-6), hi = Math.min(events.length-1,i+6);
    const gaps = [], levels = strength.slice(lo,hi+1).sort((a,b)=>a-b);
    for (let j=lo; j<hi; j++) gaps.push(gap(j));
    gaps.sort((a,b)=>a-b);
    const accent = strength[i] > 1.25*levels[levels.length>>1] && strength[i] >= levels[Math.floor(.75*levels.length)];
    return {...e, pace:gaps[gaps.length>>1] ?? .16, accent, motif:false};
  });
  for (let i=0; i<result.length; i++) {
    if (!result[i].accent) continue;
    for (let j=i+2; j<=i+6 && j<result.length; j++) {
      if (!result[j].accent || result[i].count !== result[j].count) continue;
      for (const offset of [0,-1,-2]) {
        const a=i+offset, b=j+offset;
        if (a<0 || b+2>=result.length) continue;
        if ([0,1,2].every(k=>result[a+k].count===result[b+k].count) &&
            [0,1].every(k=>Math.abs(gap(a+k)-gap(b+k))<=Math.max(.012,.12*gap(a+k)))) {
          result[i].motif = result[j].motif = true;
          break;
        }
      }
    }
  }
  return result;
}

// The learned judge averages whole-chart features. Also charge for the worst
// individual cut and worst six-swing passage so a short burst isn't diluted.
export function riskPenalty(hands) {
  let total=0, n=0, peak=0, burst=0;
  for (const hand of hands) {
    let sum=0;
    for (let i=0; i<hand.length; i++) {
      const value=hand[i];
      total+=value; n++;
      sum+=value-(i>=6 ? hand[i-6] : 0);
      peak=Math.max(peak,value);
      burst=Math.max(burst,sum/6);
    }
  }
  return .5*total/Math.max(1,n) + .08*peak + .25*burst;
}
