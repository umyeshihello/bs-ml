import { loadFlow } from "./flow.js";
import { FFTR } from "kissfft-js";
import { encoder as Encoder } from "vorbis-encoder-js";
importScripts("ort.wasm.min.js");
ort.env.wasm.numThreads = 1;
ort.env.wasm.wasmPaths = new URL(".", location.href).href;
let base, refine, hybrid, head, policy;
const versions = new Map([["FlowMapper v2", "flow-v2"], ["FlowMapper", "flow"]]);
const flows = new Map(), flowErrors = new Map();
const fail = (e) => postMessage({ error: e.message || String(e) }),
  status = (status) => postMessage({ status }),
  F = (n) => new Float32Array(n),
  sig = (x) => 1 / (1 + Math.exp(-x)),
  hann = (n, d) =>
    F(n).map((_, i) => 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / d));
(async () => {
  const load = (name) => {
    const version = name.startsWith("flow-v2/") ? "?v=fm2b"
      : name === "flow/encoder" || name === "flow/condition" ? "?v=listen1"
      : name.startsWith("flow/") ? "?v=flow3" : "";
    return ort.InferenceSession.create(name + ".onnx" + version, {
      executionProviders: ["wasm"],
    });
  };
  base = await load("base");
  refine = await load("refine");
  hybrid = await load("hybrid");
  head = await load("head");
  policy = await (await fetch("policy.json")).json();
  for (const [label, dir] of versions) {
    status(`Loading ${label}…`);
    try {
      flows.set(label, await loadFlow(load, dir));
    } catch (e) {
      flowErrors.set(label, `${label} did not load. Reconnect and refresh. ${e.message}`);
    }
  }
  postMessage({ ready: true, flowError: [...flowErrors.values()].join(" ") });
})().catch(fail);
async function run(net, ...inputs) {
  let result = await net.run(
    Object.fromEntries(net.inputNames.map((k, i) => [k, inputs[i]])),
  );
  return net.outputNames.map((k) => result[k].data);
}
function features(y) {
  let n = Math.floor(y.length / 80) + 1,
    x = F(n * 16),
    fft = new FFTR(256),
    w = hann(256, 255),
    buf = F(256),
    edges = [0, 2, 4, 6, 9, 12, 16, 21, 27, 34, 42, 52, 64, 77, 92, 110, 129];
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 256; j++) {
      let t = Math.abs(i * 80 + j - 128);
      buf[j] = w[j] * y[t < y.length ? t : 2 * y.length - 2 - t];
    }
    let z = fft.forward(buf);
    for (let b = 0; b < 16; b++) {
      let a = 0;
      for (let k = edges[b]; k < edges[b + 1]; k++)
        a += Math.hypot(z[2 * k], z[2 * k + 1]);
      x[i * 16 + b] = Math.log1p(8 * a);
    }
  }
  fft.dispose();
  for (let j = 0; j < 16; j++) {
    let a = 0,
      b = 0;
    for (let i = j; i < x.length; i += 16) {
      a += x[i];
      b += x[i] ** 2;
    }
    a /= n;
    let s = Math.sqrt(Math.max(0, b / n - a * a)) + 0.05;
    for (let i = j; i < x.length; i += 16)
      x[i] = Math.max(-6, Math.min(6, (x[i] - a) / s));
  }
  return x;
}
function mean(x, r) {
  let y = F(x.length),
    v = 0,
    get = (i) => x[i < 0 ? -1 - i : i >= x.length ? 2 * x.length - 1 - i : i];
  for (let i = -r; i < r; i++) v += get(i);
  for (let i = 0; i < x.length; i++) {
    v += get(i + r);
    y[i] = v / (2 * r + 1);
    v -= get(i - r);
  }
  return y;
}
function rhythm(x, p) {
  let n = x.length / 16,
    a = F(x.length),
    q = F(n),
    dx = F(n);
  for (let i = 0; i < n; i++) {
    for (let j = 0; j < 3; j++) {
      let t = Math.max(0.00001, Math.min(0.99999, p[3 * i + j]));
      a[16 * i + j] = Math.log(t / (1 - t));
      if (j < 2) q[i] += t / 2;
    }
    for (let j = 0; j < 16; j++) {
      let k = i * 16 + j,
        d = i ? Math.max(0, x[k] - x[k - 16]) : 0;
      a[i * 16 + 3 + (j >> 2)] += d * 0.75;
      dx[i] += d / 16;
      a[i * 16 + 7] += x[k] / 16;
    }
  }
  let slow = mean(q, 100),
    fast = mean(q, 20);
  for (let i = 0; i < n; i++) {
    a[i * 16 + 8] = slow[i];
    a[i * 16 + 15] = fast[i];
  }
  let fft = new FFTR(1600),
    w = hann(1600, 1600),
    buf = F(1600),
    mask = F(1602),
    bands = [16, 44, 88, 184];
  for (let [s, u] of [q, dx].entries()) {
    let avg = mean(u, 30);
    for (let start = -1400; start < n; start += 200) {
      for (let j = 0; j < 1600; j++) {
        let k = start + j;
        buf[j] = k < 0 || k >= n ? 0 : w[j] * (u[k] - avg[k]);
      }
      let z = fft.forward(buf).slice();
      for (let b = 0; b < 3; b++) {
        mask.fill(0);
        let max = 0;
        for (let k = bands[b] * 2; k < bands[b + 1] * 2; k += 2)
          max = Math.max(max, Math.hypot(z[k], z[k + 1]));
        for (let k = bands[b] * 2; k < bands[b + 1] * 2; k += 2) {
          let scale = (z[k] ** 2 + z[k + 1] ** 2) / (max + 0.008) ** 2;
          mask[k] = z[k] * scale;
          mask[k + 1] = z[k + 1] * scale;
        }
        let y = fft.inverse(mask);
        for (let j = Math.max(0, -start); j < Math.min(1600, n - start); j++)
          a[16 * (start + j) + 9 + s * 3 + b] += (y[j] * w[j]) / 480;
      }
    }
  }
  fft.dispose();
  return a;
}
async function infer(x, m) {
  let n = x.length / 16,
    p = F(n * 3),
    latent = F(Math.ceil(n / 8) * 80),
    count = +m.phases;
  async function pass(net, input, k) {
    for (let i = 0; i < n + k; i += 512) {
      let left = i - 256 - k,
        t = F(16384);
      for (let j = Math.max(0, -left - k); j < Math.min(1024, n - left); j++) {
        let off = Math.max(0, left + j) * 16;
        t.set(input.subarray(off, off + 16), 16 * j);
      }
      let [y, z] = await run(net, new ort.Tensor("float32", t, [1, 1024, 16]));
      for (let j = Math.max(0, k - i); j < Math.min(512, n + k - i); j++)
        for (let h = 0; h < 3; h++) {
          let v = sig(y[(256 + j) * 3 + h]),
            idx = (i + j - k) * 3 + h;
          if (net === base) p[idx] += v / count;
          else p[idx] += m.strength * (v - p[idx]);
          if (net !== base) p[idx] = Math.max(0, Math.min(1, p[idx]));
        }
      if (z && k === 0)
        latent.set(
          z.subarray(2560, 2560 + Math.min(5120, latent.length - i * 10)),
          i * 10,
        );
    }
  }
  for (let i = 0; i < count; i++) {
    status(`Finding notes… ${i + 1}/${count}`);
    await pass(base, x, (i * 8) / count);
  }
  if (!m.model.startsWith("199")) {
    status("Refining timing…");
    await pass(m.model.startsWith("702") ? hybrid : refine, rhythm(x, p), 0);
  }
  return { p, latent };
}
function tempo(x, m) {
  let n = x.length / 16 - 1,
    f = F(n),
    avg = 0;
  for (let i = 0; i < n; i++) {
    for (let k = i * 16; k < i * 16 + 16; k++)
      f[i] += Math.max(0, x[k + 16] - x[k]);
    avg += f[i] / n;
  }
  for (let i = 0; i < n; i++) f[i] -= avg;
  let ac = F(Math.ceil((12000 * m.harmonics) / m.low) + 2);
  for (let j = 1; j < ac.length; j++)
    for (let i = j, v = 0; i < n; i++) {
      v += f[i] * f[i - j];
      if (i === n - 1) ac[j] = v;
    }
  let best = -Infinity,
    bpm = 120;
  for (let b = m.low * 10; b <= m.high * 10; b++) {
    let score = 0;
    for (let k = 1; k <= m.harmonics; k++) {
      let l = (120000 * k) / b,
        j = Math.floor(l);
      score += (ac[j] * (1 - l + j) + ac[j + 1] * (l - j)) / Math.sqrt(k);
    }
    if (score > best) {
      best = score;
      bpm = b / 10;
    }
  }
  return bpm;
}
function rng(seed) {
  return () => {
    let t = (seed = (seed + 0x6d2b79f5) | 0);
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
function picks(p, dur, m, bpm) {
  const division = m.grid && m.grid !== "Off" ? Number(m.grid.slice(2)) : 0;
  const slot = i => Math.round(i * bpm * division / 12000);
  const beat = i => division ? slot(i) / division + m.offset * bpm / 60000 : (i / 200 + m.offset / 1000) * bpm / 60;
  // Process strongest peaks first. Keep one original event (single or double)
  // per slot, retaining its original latent frame for the placement head.
  const slots = new Set();
  const spacing = Math.max(1, Math.ceil(m.gap * bpm * division / 60000 - 1e-10));
  let n = p.length / 3,
    score = F(n),
    weights = [m.left, m.right, m.joint];
  for (let i = 0; i < p.length; i++) p[i] /= p[i] + (1 - p[i]) * weights[i % 3];
  for (let i = 0; i < n; i++) {
    let j = 3 * i;
    p[j + 2] = Math.min(p[j], p[j + 1], p[j + 2]);
    score[i] = p[j] + p[j + 1] - p[j + 2];
  }
  if (m.sigma) {
    let sigma = m.sigma / 5,
      r = Math.round(sigma * 4),
      w = F(2 * r + 1).map((_, j) => Math.exp(-0.5 * ((j - r) / sigma) ** 2)),
      sum = w.reduce((a, b) => a + b);
    score = score.map((_, i) => {
      let v = 0;
      for (let j = -r; j <= r; j++) {
        let k = i + j;
        v += w[j + r] * score[k < 0 ? -1 - k : k >= n ? n * 2 - 1 - k : k];
      }
      return v / sum;
    });
  }
  let peaks = [],
    blocked = new Uint8Array(n),
    rand = rng(m.seed),
    hits = [],
    gap = Math.ceil(m.gap / 5);
  for (let i = 1; i < n - 1; i++)
    if (
      score[i] > score[i - 1] &&
      score[i] >= score[i + 1] &&
      (m.target || score[i] >= m.threshold)
    )
      peaks.push(i);
  let count = 0,
    threshold = m.threshold;
  for (let i of peaks.sort((a, b) => score[b] - score[a])) {
    if (blocked[i]) continue;
    blocked.fill(1, Math.max(0, i - gap + 1), i + gap);
    let time = i / 200 + m.offset / 1000;
    if (time < m.start || time >= dur - m.end) continue;
    if (division) {
      const tick = slot(i), snapped = tick * 60 / (division * bpm) + m.offset / 1000;
      if (snapped < m.start || snapped >= dur - m.end) continue;
      if (slots.size) {
        let conflict = false;
        for (let j = tick - spacing + 1; j < tick + spacing; j++) {
          if (slots.has(j)) { conflict = true; break; }
        }
        if (conflict) continue;
      }
      slots.add(tick);
    }
    let l = p[3 * i],
      r = p[3 * i + 1],
      b = p[3 * i + 2],
      both = m.doubles > 0 && b * m.doubles >= Math.max(l - b, r - b);
    hits.push([i, both, l - b, r - b]);
    count += both ? 2 : 1;
    if (m.target) {
      threshold = score[i];
      if (count >= dur * m.target) break;
    }
  }
  let events = [];
  for (let [i, b, l, r] of hits.sort((a, b) => a[0] - b[0])) {
    if (b) events.push([i, 0], [i, 1]);
    else
      events.push([
        i,
        +(rand() >= sig((Math.log(l + 1e-20) - Math.log(r + 1e-20)) / m.hand)),
      ]);
  }
  return { events, threshold, beat };
}
function sample(a, t, u) {
  let top = Math.max(...a),
    s = 0;
  if (!Number.isFinite(top)) throw Error("No valid placement");
  let w = Array.from(a, (x) => (s += Math.exp((x - top) / t)));
  return w.findIndex((x) => x > u * s);
}
async function render(latent, events, beat, m) {
  let notes = [],
    prev = [108, 108],
    rand = rng(m.seed + 1),
    last = -1,
    cell,
    seen = new Set(),
    int = (x) => new ort.Tensor("int64", BigInt64Array.of(BigInt(x)), [1]);
  for (let [i, h] of events) {
    let k = (i >> 3) * 80,
      [a, b] = await run(
        head,
        new ort.Tensor("float32", latent.subarray(k, k + 80), [1, 80]),
        int(h),
        int(prev[h]),
      );
    if (m.vision === "Avoid") a[5] = a[6] = -Infinity;
    if (m.dots === "Avoid") b[8] = -Infinity;
    let u = rand(),
      proposal = sample(a, m.pos, u);
    if (i === last) {
      if (m.rl)
        for (let j = 0; j < 12; j++)
          a[j] += m.pos * m.rl * Math.log(Math.max(policy[cell][j], 1e-30));
      a[cell] = -Infinity;
      cell = sample(a, m.pos, u);
    } else cell = proposal;
    last = i;
    let cut = sample(b, m.temp, rand());
    prev[h] = proposal * 9 + cut;
    let time = +beat(i).toFixed(8),
      id = time + ":" + cell;
    if (seen.has(id) || cell < 0 || cut < 0 || !Number.isFinite(time))
      throw Error("Invalid placement");
    seen.add(id);
    notes.push({
      _time: time,
      _type: h,
      _lineIndex: cell % 4,
      _lineLayer: cell >> 2,
      _cutDirection: cut,
    });
  }
  return notes;
}
let lastAudioId;
self.onmessage = async ({ data: { mono, channels, m, y24, dur, audioId, resetAudio, estimateId, tempoOptions } }) => {
  // A tempo preview must not invalidate model state or start map generation.
  if (estimateId) {
    try {
      if (!mono.some(x => Math.abs(x) > 1e-5)) throw Error("No audible signal.");
      postMessage({ estimateId, bpm: tempo(features(mono), tempoOptions) });
    } catch (e) {
      postMessage({ estimateId, error: e.message || "Could not detect BPM. Enter it manually." });
    }
    return;
  }
  if (resetAudio || !audioId || audioId !== lastAudioId) {
    for (const flow of flows.values()) flow.clearListening();
    lastAudioId = audioId;
  }
  if (resetAudio) return;
  try {
    if (!mono.some((x) => Math.abs(x) > 1e-5))
      throw Error("No audible signal.");
    let notes, threshold=null;
    const flow=versions.has(m.model), x=flow&&m.bpm?null:features(mono), bpm=m.bpm||tempo(x,m);
    if(flow){
      if(flowErrors.has(m.model))throw Error(flowErrors.get(m.model));
      notes=await flows.get(m.model).generateFlow(y24,dur,bpm,m,run,status,rng);
    } else {
      const {p,latent}=await infer(x,m), selection=picks(p,dur,m,bpm);
      threshold=selection.threshold;
      if (!selection.events.length) throw Error("No notes found. Lower the threshold or shorten the gaps.");
      status("Placing blocks…");
      notes=await render(latent,selection.events,selection.beat,m);
    }
    if (!channels.length) {
      postMessage({ notes, dur, bpm, threshold });
      return;
    }
    status("Encoding Vorbis…");
    let enc = new Encoder(+m.rate, channels.length, m.quality, {});
    for (let i = 0; i < channels[0].length; i += 4096)
      enc.encode(channels.map((c) => c.subarray(i, i + 4096)));
    let ogg = new Uint8Array(await enc.finish().arrayBuffer());
    postMessage({ ogg, notes, dur, bpm, threshold }, [ogg.buffer]);
  } catch (e) {
    fail(e);
  }
};
