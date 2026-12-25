// FlowMapper revision: audio -> schedule -> constrained pattern decoder -> style ranking.
import { pattern, assess, cues, riskPenalty } from "./parity.mjs";
import { FFTR } from "kissfft-js";
const F = (n) => new Float32Array(n),
  tensor = (x, ...dims) => new ort.Tensor("float32", x, dims);
// Each version owns its weights, planning tables and last recording.
export async function loadFlow(load, dir) {
  let nets, table, sweep, shapes;
  const fetchLocal = async (name) => {
    let r = await fetch(dir + "/" + name);
    if (!r.ok) throw Error("Could not load " + name);
    return r;
  };
  table = await (await fetchLocal("tables.json?v=flow3")).json();
  sweep = new Uint8Array(await (await fetchLocal("sweeps.bin")).arrayBuffer());
  if (sweep.length !== 512 * 64 || table.pats.length !== 512)
    throw Error("Invalid pattern table");
  const used = new Set(table.legal.flat(2));
  shapes = table.pats.map((p,i) => used.has(i) ? pattern(p) : null);
  nets = {};
  for (const key of ["encoder", "condition", "step", "right", "plan", "judge"])
    nets[key] = await load(dir + "/" + key);

function median(a) {
  a.sort((l, r) => l - r);
  return (a[a.length >> 1] + a[(a.length - 1) >> 1]) / 2;
}
function mel(y) {
  const n = 1 + Math.floor(y.length / 120),
    x = F(n * 96);
  for (const [j, N] of [256, 2048].entries()) {
    const fft = new FFTR(N),
      buf = F(N),
      win = F(N).map(
        (_, k) => 0.5 - 0.5 * Math.cos((2 * Math.PI * k) / (N - 1)),
      ),
      power = F(N / 2 + 1),
      bands = table.banks[j],
      scale = win.reduce((a, b) => a + b, 0) ** 2;
    for (let i = 0; i < n; i++) {
      for (let k = 0; k < N; k++) {
        let pos = Math.abs(i * 120 + k - N / 2);
        buf[k] = win[k] * y[pos < y.length ? pos : 2 * y.length - 2 - pos];
      }
      const z = fft.forward(buf);
      for (let k = 0; k < power.length; k++)
        power[k] = (z[2 * k] ** 2 + z[2 * k + 1] ** 2) / scale;
      for (let b = 0; b < bands.length; b++) {
        let v = 0;
        for (const [k, w] of bands[b]) v += power[k] * w;
        x[96 * i + 32 * j + b] = Math.log10(1e-5 + v);
      }
    }
    fft.dispose();
  }
  const sorted = x.slice().sort(),
    at = (x.length - 1) * 0.995,
    k = Math.floor(at),
    top = sorted[k] + (at - k) * (sorted[k + 1] - sorted[k]);
  const q = new Uint8Array(x.length);
  for (let i = 0; i < x.length; i++)
    q[i] = Math.max(0, Math.min(255, ((x[i] - top + 5) * 255) / 5.5));
  return q;
}
// Only the current recording lives in the worker. The UI assigns a fresh
// ID whenever the input bytes or PCM conversion change, but not for bitrate.
let listening;
function clearListening() {
  listening = undefined;
}
async function listen(y, run, status) {
  status("FlowMapper · analyzing audio…");
  const x = mel(y), n = x.length / 96,
    am = F(n * 64), az = F(Math.ceil(n / 8) * 256);
  for (let i = 0; i < n; i += 2048) {
    status(`FlowMapper · listening ${Math.floor((100 * i) / n)}%`);
    const window = F(4096 * 96), start = (i - 1024) * 96;
    for (let j = Math.max(0, -start); j < Math.min(window.length, x.length - start); j++)
      window[j] = x[start + j] / 255;
    const [u, z] = await run(nets.encoder, tensor(window, 1, 4096, 96));
    am.set(u.subarray(0, (n - i) * 64), i * 64);
    az.set(z.subarray(0, az.length - i * 32), i * 32);
  }
  return { x, am, az };
}
async function condition(audio, nps, src, run) {
  const { am, az } = audio;
  const [cond, logits] = await run(
    nets.condition, tensor(am, am.length / 64, 64),
    tensor(Float32Array.of(nps, src), 2),
  );
  const p = logits.map(v => 1 / (1 + 3 * Math.exp(-v)));
  return { am, az, cond, p, nps, src };
}
function smooth(x) {
  let w = Array.from({ length: 7 }, (_, i) =>
      Math.exp(-0.5 * ((i - 3) / 0.85) ** 2),
    ),
    s = w.reduce((a, b) => a + b);
  return x.map((_, i) => {
    let v = 0;
    for (let j = 0; j < 7; j++) {
      let k = i + j - 3;
      v += w[j] * x[k < 0 ? -1 - k : k >= x.length ? 2 * x.length - 1 - k : k];
    }
    return v / s;
  });
}
async function plan(x, p, dur, bpm, m, src, run) {
  const n = x.length / 96,
    nps = m.flowNps,
    budget = Math.round(nps * dur),
    grid = m.grid === "Off" ? 0 : +m.grid.slice(2),
    hit = F(n),
    flux = F(n),
    active = new Uint8Array(n),
    both = F(n);
  const slot = (i) => (grid ? Math.round((i * bpm * grid) / 12000) : i);
  const clock = (i) => (grid ? (slot(i) * 60) / (grid * bpm) : i / 200);
  const time = (i) => clock(i) + m.offset / 1000;
  const rat = table.rat
    .filter((q) => !src || q[1] === src)
    .map((q) => [Math.abs(q[0] - Math.log(nps)), q[2]])
    .sort((a, b) => a[0] - b[0]);
  const want = Math.min(
    budget,
    Math.max(1, Math.round(budget * median(rat.slice(0, 64).map((q) => q[1])))),
  );
  if (budget < 1 || budget > 4 * n)
    throw Error("Choose a feasible FlowMapper NPS.");
  for (let i = 0; i < n; i++) {
    let l = p[3 * i],
      r = p[3 * i + 1];
    both[i] = Math.min(l, r, p[3 * i + 2]);
    hit[i] = l + r - both[i];
    let energy = 0,
      v = 0;
    for (let b = i * 96; b < (i + 1) * 96; b++) {
      energy += x[b];
      if (i) v += Math.max(0, x[b] - x[b - 96]);
    }
    flux[i] = v / 96;
    active[i] = energy > 0 && time(i) >= m.start && time(i) < dur - m.end;
  }
  const score = smooth(hit),
    order = [],
    extra = [];
  for (let i = 1; i < n - 1; i++)
    if (active[i]) {
      if (score[i] > score[i - 1] && score[i] >= score[i + 1]) order.push(i);
      else if (flux[i] > flux[i - 1] && flux[i] >= flux[i + 1]) extra.push(i);
    }
  order.sort((a, b) => score[b] - score[a]);
  const close = (a, b) => Math.abs(clock(a) - clock(b)) < 0.045 - 1e-9;
  function choose(limit) {
    let slots = new Set(),
      peaks = [];
    const width = grid ? Math.ceil((0.045 * bpm * grid) / 60) : 9;
    for (let i of order) {
      const s = slot(i);
      if (slots.has(s)) continue;
      let crowded = false;
      for (let j = s - width + 1; j <= s && !crowded; j++) {
        let count = 0;
        for (let k = j; k < j + width; k++)
          if (slots.has(k) && ++count >= limit) {
            crowded = true;
            break;
          }
      }
      if (!crowded) {
        slots.add(s);
        peaks.push(i);
        if (peaks.length === want) break;
      }
    }
    peaks.sort((a, b) => a - b);
    return peaks.map((i, j) => ({
      i,
      time: time(i),
      capacity:
        (j && close(i, peaks[j - 1])) ||
        (j + 1 < peaks.length && close(i, peaks[j + 1]))
          ? 2
          : 4,
      count: 1,
    }));
  }
  let events = choose(2);
  const capacity = () => events.reduce((a, e) => a + e.capacity, 0);
  if (events.length < want || capacity() < budget) {
    extra.sort((a, b) => flux[b] * score[b] - flux[a] * score[a]);
    for (let i of extra) order.push(i);
    events = choose(2);
  }
  if (capacity() < budget) events = choose(1);
  if (!events.length || (!grid && capacity() < budget))
    throw Error(
      "Not enough active peaks. Lower FlowMapper NPS or shorten the gaps.",
    );
  const X = F(events.length * 8),
    joint = [];
  events.forEach(({ i }, j) => {
    let k = j * 8;
    X[k] = Math.log1p(j ? i - events[j - 1].i : 240) / 4;
    X[k + 1] =
      Math.log1p(j + 1 < events.length ? events[j + 1].i - i : 240) / 4;
    X[k + 2] = Math.log(nps) / 3;
    X[k + 3 + src] = 1;
    joint.push(Math.log((both[i] + 1e-6) / (hit[i] + 1e-6)));
  });
  const [lg] = await run(nets.plan, tensor(X, 1, events.length, 8)),
    mid = median([...joint]),
    add = [];
  events.forEach((e, j) => {
    let a = lg.slice(j * 3, j * 3 + 3);
    a[0] +=
      m.ear * (joint[j] - mid) +
      (e.capacity === 2 ? Math.log(1 - table.prior) : 0);
    a.sort().reverse();
    for (let k = 0; k < e.capacity - 1; k++) add.push([a[k], j]);
  });
  add.sort((a, b) => b[0] - a[0]);
  for (let j = 0; j < Math.min(add.length, budget - events.length); j++)
    events[add[j][1]].count++;
  return events;
}

const mirror = [0, 1, 3, 2, 5, 4, 7, 6, 8];
function logsum(z) {
  let hi = -Infinity;
  for (let x of z) hi = Math.max(hi, x);
  let s = 0;
  for (let x of z) s += Math.exp(x - hi);
  return hi + Math.log(s);
}
function draw(z, random) {
  const norm = logsum(z);
  if (!Number.isFinite(norm)) throw Error("No valid FlowMapper pattern.");
  let q = random();
  for (let i = 0; i < z.length; i++)
    if ((q -= Math.exp(z[i] - norm)) <= 0) return i;
  return z.length - 1;
}
function sweepOK(from, to) {
  return sweep[from * 64 + (to >> 3)] & (1 << (to & 7));
}
async function write(
  events,
  { am, az, p, cond },
  m,
  bpm,
  take,
  random,
  run,
  status,
) {
  const guarded = m.parity !== "Unrestricted";
  const hands = [null, null], risks = [[], []];
  const { pats, legal } = table,
    cache = F(80 * 127 * 32),
    mask = F(128).fill(-1e9),
    ct = tensor(cond, 1, 256),
    past = tensor(cache, 5, 2, 8, 127, 32),
    att = tensor(mask, 1, 1, 1, 128);
  mask[127] = 0;
  let last = [0, 0],
    at = [-2000, -2000],
    when = [-100, -100],
    lr = [0, 0],
    prev = Math.min(240, Math.max(0, events[0].i - 1)),
    gap = 241,
    step = 0,
    notes = [];
  const pair = (arr, w, i, j) => {
    const x = F(2 * w);
    x.set(arr.subarray(i * w, (i + 1) * w));
    x.set(arr.subarray(j * w, (j + 1) * w), w);
    return tensor(x, 2, w);
  };
  for (let j = 0; j < events.length; j++) {
    if (j % 32 === 0)
      status(
        `FlowMapper · take ${take + 1}/${m.takes} · ${Math.floor((100 * j) / events.length)}%`,
      );
    const e = events[j];
    let h, left;
    while (true) {
      let next = Math.min(prev + 240, e.i),
        ids = Float32Array.of(
          ...lr,
          ...last,
          Math.min(2000, prev - at[0]),
          Math.min(2000, prev - at[1]),
          gap,
          next - prev,
          next - at[0],
          next - at[1],
          step,
          prev,
        );
      const [state, logits, kv] = await run(
        nets.step,
        tensor(ids, 12),
        pair(am, 64, prev, next),
        pair(az, 256, prev >> 3, next >> 3),
        ct,
        past,
        att,
      );
      // Rotary position is already in the keys; ring order is irrelevant to attention.
      let slot = step % 127;
      for (let r = 0; r < 80; r++)
        cache.set(kv.subarray(32 * r, 32 * r + 32), 32 * (r * 127 + slot));
      mask[slot] = 0;
      step++;
      gap = next - prev;
      prev = next;
      h = state;
      left = logits;
      if (prev === e.i) break;
      lr = [0, 0];
    }
    let [a, b] = legal[e.count],
      nearL = e.time - when[0] < 0.045 - 1e-9,
      nearR = e.time - when[1] < 0.045 - 1e-9,
      soon =
        j + 1 < events.length && events[j + 1].time - e.time < 0.045 - 1e-9;
    // Score each hand token once, not once for every possible pair.
    const options = guarded ? hands.map(hand => shapes.map(shape =>
      shape && assess(hand, shape, e, m.parity, m.resets))) : null;
    const bySize = [new Map(), new Map(), new Map()];
    for (let k = 0; k < a.length; k++) {
      let l = a[k],
        r = b[k];
      if (
        (soon && l && r) ||
        (guarded && ((l && !options[0][l]) || (r && !options[1][r]))) ||
        (nearL && !sweepOK(last[0], l)) ||
        (nearR && !sweepOK(last[1], r))
      )
        continue;
      const group = bySize[pats[l].length];
      if (!group.has(l)) group.set(l, []);
      group.get(l).push(r);
    }
    const ls = F(3),
      rr = [],
      mass = [];
    for (let group of bySize) {
      if (!group.size) continue;
      let q = [...group.keys()],
        z = q.map((l) => left[l] / m.tp - (guarded && l ? options[0][l].cost : 0)),
        l = q[draw(z, random)];
      ls[rr.length] = l;
      rr.push(group.get(l));
      mass.push(logsum(z));
    }
    if (!rr.length) throw Error("No safe placement. Try a lower NPS.");
    const [right] = await run(nets.right, tensor(h, 1, 256), tensor(ls, 3));
    let choices = [],
      rank = [];
    const pl = p[3 * prev],
      pr = p[3 * prev + 1],
      pb = Math.min(pl, pr, p[3 * prev + 2]);
    for (let k = 0; k < rr.length; k++) {
      const logits = right
          .subarray(k * 512, (k + 1) * 512)
          .map((x) => x / m.tp),
        norm = logsum(logits),
        l = ls[k];
      for (let r of rr[k]) {
        const odds = !l ? pr - pb : !r ? pl - pb : pb;
        choices.push([l, r]);
        const cost = guarded && r ? options[1][r].cost : 0;
        rank.push((mass[k] + logits[r] - norm + Math.log(odds + 1e-5) - cost) / m.tt);
      }
    }
    lr = choices[draw(rank, random)];
    for (let hand = 0; hand < 2; hand++)
      if (lr[hand]) {
        if (guarded) {
          const state = options[hand][lr[hand]];
          hands[hand] = state;
          if (!state.sweep) risks[hand].push(state.risk);
        }
        last[hand] = lr[hand];
        at[hand] = prev;
        when[hand] = e.time;
        for (const [x, y, d] of pats[lr[hand]])
          notes.push({
            _time: +((e.time * bpm) / 60).toFixed(8),
            _type: hand,
            _lineIndex: hand ? 3 - x : x,
            _lineLayer: y,
            _cutDirection: hand ? mirror[d] : d,
          });
      }
  }
  return {notes, penalty: guarded ? riskPenalty(risks) : 0};
}
// Same 25 sequence features as flow.quality.describe, including partial charts.
function describe(notes) {
  let result = [];
  const angle = [180, 0, 90, 270, 135, 225, 45, 315];
  for (let i = 0; i < Math.max(1, notes.length - 63); i += 32) {
    const a = notes.slice(i, i + 64),
      n = a.length,
      h = [new Map(), new Map()],
      times = new Set(),
      f = F(25);
    let blocks = 0;
    for (let j = 0; j < n; j++) {
      let {
        _type: k,
        _time: t,
        _lineIndex: x,
        _lineLayer: y,
        _cutDirection: d,
      } = a[j];
      f[0] += k / n;
      f[1] += (d === 8) / n;
      f[5 + x] += 1 / n;
      f[9 + y] += 1 / n;
      times.add(t);
      if (j && a[j - 1]._type === k) f[18] += 1 / (n - 1);
      if (!h[k].has(t)) h[k].set(t, []);
      h[k].get(t).push([k ? 3 - x : x, y, k ? mirror[d] : d]);
    }
    f[0] = Math.abs(f[0] - 0.5);
    f[2] = 1 - times.size / n;
    let pairs = 0,
      turns = 0,
      unique = new Set();
    for (let hand of h) {
      let prev;
      for (let p of hand.values()) {
        p.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
        blocks++;
        if (p.length > 1) f[3]++;
        let id = p.join(","),
          cut = p.find((z) => z[2] !== 8)?.[2];
        unique.add(id);
        if (prev) {
          pairs++;
          if (id === prev.id) f[17]++;
          f[19 + Math.abs(p[0][0] - prev.x) + Math.abs(p[0][1] - prev.y)]++;
          if (cut != null && prev.cut != null) {
            let diff = Math.abs(angle[cut] - angle[prev.cut]);
            f[12 + Math.min(diff, 360 - diff) / 45]++;
            turns++;
          }
        }
        prev = { id, cut, x: p[0][0], y: p[0][1] };
      }
    }
    f[3] /= blocks;
    f[4] = unique.size / blocks;
    for (let k = 12; k <= 16; k++) f[k] /= Math.max(1, turns);
    for (let k of [17, 19, 20, 21, 22, 23, 24]) f[k] /= Math.max(1, pairs);
    result.push(...f);
  }
  return tensor(Float32Array.from(result), result.length / 25, 25);
}
async function generateFlow(y, dur, bpm, m, run, status, rng) {
  // Checkpoint aliases: 4 folded into Challenge, 3 into Ranked.
  const src = new Map([
    ["Mixed", 0], ["Challenge", 1], ["Ranked", 2],
  ]).get(m.style);
  if (!["Strict", "Stricter", "Smart", "Unrestricted"].includes(m.parity) ||
      (m.parity === "Smart" && (!Number.isInteger(m.resets) || m.resets < 0 || m.resets > 100)) ||
      src === undefined || !Number.isInteger(m.takes) || m.takes < 1 || m.takes > 6)
    throw Error("Check FlowMapper settings.");
  if (!listening) listening = await listen(y, run, status);
  else status("FlowMapper · reusing audio analysis…");
  // Fresh onset probabilities for each style/density; never cache a chart.
  if (listening.mem?.nps !== m.flowNps || listening.mem.src !== src)
    listening.mem = await condition(listening, m.flowNps, src, run);
  const { x, mem } = listening;
  let events = await plan(x, mem.p, dur, bpm, m, src, run),
    best,
    top = -Infinity;
  if (m.parity !== "Unrestricted") events = cues(events, mem.p);
  for (let i = 0; i < m.takes; i++) {
    const {notes, penalty} = await write(
      events,
      mem,
      m,
      bpm,
      i,
      rng(m.seed + i),
      run,
      status,
    );
    let score =
      m.takes === 1 ? 0 : (await run(nets.judge, describe(notes)))[0][0];
    if (m.takes > 1) score -= penalty;
    if (score > top) {
      top = score;
      best = notes;
    }
  }
  if (
    !best ||
    best.length !== events.reduce((s, e) => s + e.count, 0) ||
    new Set(best.map((n) => [n._time, n._lineIndex, n._lineLayer].join(":")))
      .size !== best.length
  )
    throw Error("FlowMapper validation failed.");
  return best;
}
  return { generateFlow, clearListening };
}
