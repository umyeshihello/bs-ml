import decode from "audio-decode";
import { zipSync, strToU8, deflateSync, inflateSync } from "fflate";
import { mapStats, seedPicker } from "./batch.mjs";
const $ = (s) => document.querySelector(s),
  form = $("form"),
  go = $("#go"),
  out = $("output"),
  save = $("#save");
const groups = {
  "": [["threshold", "Note threshold", 0.2, 0, 1],["flowNps","FlowMapper NPS",10,0.1,80]],
  "Timing & density": [
    ["bpm", "BPM (0 = auto)", 0, 0, 1000],
    ["grid", "Beat snap", ["Off", "1/1", "1/2", "1/3", "1/4", "1/6", "1/8", "1/12", "1/16", "1/24", "1/32", "1/48", "1/64"]],
    ["low", "Auto BPM min", 90, 30, 400],
    ["high", "Auto BPM max", 230.9, 30, 400],
    ["harmonics", "Tempo multiples", 16, 1, 32, 1],
    ["offset", "Shift notes (ms)", 0],
    ["start", "Lead-in (s)", 1.5, 0],
    ["end", "Tail gap (s)", 0.15, 0],
    ["gap", "Peak gap (ms)", 30, 5],
    ["sigma", "Smoothing (ms)", 4.25, 0, 500],
    ["target", "Target NPS (0 = off)", 0, 0],
    ["doubles", "Double bias", 1, 0],
    ["left", "Left weight", 4, 0.001],
    ["right", "Right weight", 4, 0.001],
    ["joint", "Joint weight", 7, 0.001],
  ],
  "Model & placement": [
    ["model", "Model", ["FlowMapper v2", "FlowMapper", "606K refined", "702K hybrid", "199K base"]],
    ["style","Mapping style",["Mixed","Challenge","Ranked"]],
    ["parity","Parity handling",["Strict","Stricter","Smart","Unrestricted"]],
    ["resets","Reset allowance",50,0,100,1],
    ["takes","Ranked takes",2,1,6,1],
    ["tp","Pattern temperature",0.9,0.05,5],
    ["tt","Pair temperature",1,0.05,5],
    ["ear","Double evidence",1.5,0,5],
    ["strength", "Refiner strength", 1, 0, 5],
    ["phases", "Pack phases", ["4", "2", "1"]],
    ["seed", "Seed", 42, 0, 4294967295, 1],
    ["temp", "Cut temperature", 0.35, 0.001],
    ["pos", "Cell temperature", 1, 0.001],
    ["hand", "Hand temperature", 1, 0.001],
    ["rl", "RL strength", 1, 0, 100],
    ["vision", "Center eye cells", ["Avoid", "Allow"]],
    ["dots", "Dot cuts", ["Allow", "Avoid"]],
  ],
  "Song & map": [
    ["title", "Title", ""],
    ["subtitle", "Subtitle", ""],
    ["artist", "Artist", "Unknown"],
    ["mapper", "Mapper", "bs_ml (AI)"],
    ["diff", "Difficulty", ["ExpertPlus", "Expert", "Hard", "Normal", "Easy"]],
    ["njs", "Jump speed", 19, 0.01],
    ["jump", "Jump offset", 0],
    ["env", "Environment", "DefaultEnvironment"],
    ["preview", "Preview start (s)", 0, 0],
    ["length", "Preview length (s)", 12, 0.01],
    ["shuffle", "Shuffle", 0, 0, 1],
    ["period", "Shuffle period", 0.5, 0.01],
    ["cover", "Cover", "file"],
  ],
  "Audio export": [
    ["rate", "Sample rate", ["44100", "48000"]],
    ["channels", "Channels", ["Stereo", "Mono"]],
    ["quality", "Vorbis quality", 0.5, -0.1, 1],
    ["gain", "Gain (dB)", 0, -90, 24],
  ],
};
for (const [title, items] of Object.entries(groups)) {
  let box = $("#settings");
  if (title) {
    box = box.appendChild(document.createElement("details"));
    box.innerHTML = "<summary>" + title + "</summary>";
  }
  for (const [name, label, v, min, max, step] of items) {
    let l = box.appendChild(document.createElement("label"));
    l.textContent = label;
    let el = l.appendChild(
      document.createElement(Array.isArray(v) ? "select" : "input"),
    );
    el.name = name;
    if (Array.isArray(v)) v.forEach((x) => el.add(new Option(x, x)));
    else if (typeof v === "number") {
      el.type = "number";
      el.step = step || "any";
      if (min != null) el.min = min;
      if (max != null) el.max = max;
      el.defaultValue = v;
      el.required = true;
    } else if (v === "file") {
      el.type = "file";
      el.accept = "image/png,image/jpeg,image/webp";
    } else el.defaultValue = v;
  }
  if (!title)
    box.insertAdjacentHTML(
      "beforeend",
      "<p>Higher = fewer notes. Target NPS overrides this.</p>",
    );
  if (title.startsWith("Timing"))
    box.insertAdjacentHTML(
      "beforeend",
      "<small>Beat snap uses fractions of a beat. Shift notes moves the grid.</small>",
    );
}
const isFlow = model => model === "FlowMapper v2" || model === "FlowMapper";
const worker = new Worker("worker.js?v=bpm1");
const flowOnly = new Set(['flowNps','style','parity','resets','takes','tp','tt','ear']);
const legacyOnly = new Set(['threshold','gap','sigma','target','doubles','left','right','joint','strength','phases','temp','pos','hand','rl','vision','dots']);
const { multiple, quantity } = form.elements;
const list = $("#mapList"), rows = $("#mapList tbody"), compare = $("#compare"), stop = $("#stopBatch");
let batch = null;
function syncControls(){
  quantity.disabled = !multiple.checked;
  quantity.closest('label').hidden = !multiple.checked;
  go.textContent = multiple.checked ? 'Generate maps' : 'Generate map';
  const flow=isFlow(form.elements.model.value);
  for(const field of form.querySelectorAll('#settings input,#settings select')){
    const off=field.name==='seed' ? multiple.checked : flow ? legacyOnly.has(field.name) || (field.name==='resets' && form.elements.parity.value!=='Smart') : flowOnly.has(field.name);
    field.closest('label').hidden=off;field.disabled=off;
  }
  $('#settings > p').textContent=flow?'Plans the note count, then ranks patterns. Slower, especially with more takes.':'Higher = fewer notes. Target NPS overrides this.';
}
syncControls();
form.elements.model.addEventListener('change',syncControls);
form.elements.parity.addEventListener('change',syncControls);
multiple.addEventListener('change',syncControls);
form.addEventListener('reset',()=>{multiple.checked=false;form.elements.model.selectedIndex=0;form.elements.parity.selectedIndex=0;syncControls()});
let runNumber = 0;
// One in-memory entry, shared by all models. Only successful encodes are cached.
let audioCache = null, pendingAudio = null, nextAudioId = 0;
form.addEventListener("reset", () => {
  invalidateEstimate();
  manualBpm = false;
  tempoState(false);
  preparation = audioCache = null;
  worker.postMessage({ resetAudio: true });
});
let ready = false,
  meta,
  art;
const audioInput = $("#audio"), bpmField = form.elements.bpm;
const bpmLabel = bpmField.closest("label").firstChild;
let estimateId = 0, detecting = false, manualBpm = false, resumeGeneration;
function invalidateEstimate() {
  if (resumeGeneration) {
    resumeGeneration(null);
    resumeGeneration = null;
    batch = null;
    out.textContent = "";
    busy(false);
  }
  return ++estimateId;
}
function tempoState(pending, label = "BPM (0 = auto)") {
  detecting = pending;
  bpmLabel.nodeValue = label;

}
function finishEstimate(id, bpm, error) {
  if (id !== estimateId) return;
  resumeGeneration?.({ bpm, error });
  resumeGeneration = null;
  if (error) {
    tempoState(false);
    out.textContent = error;
    return;
  }
  bpmField.value = bpm;
  tempoState(false, "BPM · estimated");
}
async function estimateTempo() {
  const id = invalidateEstimate(), file = audioInput.files[0];
  manualBpm = false;
  bpmField.value = 0;
  if (!file) return tempoState(false);
  const {low, high, harmonics, rate, channels, gain} = form.elements;
  if (![low, high, harmonics, gain].every(el => el.validity.valid) || low.valueAsNumber > high.valueAsNumber)
    return finishEstimate(id, null, "Check auto BPM range, tempo multiples and gain.");
  const tempoOptions = {low:low.valueAsNumber, high:high.valueAsNumber, harmonics:harmonics.valueAsNumber};
  tempoState(true, "BPM · detecting…");
  try {
    const { audio } = await prepareAudio(file, {rate:rate.value, channels:channels.value, gain:gain.valueAsNumber});
    if (id !== estimateId) return;
    const mono = audio.mono.slice();
    worker.postMessage({estimateId:id, tempoOptions, mono}, [mono.buffer]);
  } catch (e) {
    finishEstimate(id, null, e.message || "Could not detect BPM. Enter it manually.");
  }
}
audioInput.addEventListener("change", () => {
  preparation = null;
  estimateTempo();
});
bpmField.addEventListener("input", () => {
  // A late reply must never overwrite a tempo being typed.
  invalidateEstimate();
  manualBpm = true;
  tempoState(false);
});
bpmField.addEventListener("change", () => {
  if (bpmField.valueAsNumber === 0) estimateTempo();
});
for (const key of ["low", "high", "harmonics", "rate", "channels", "gain"])
  form.elements[key].addEventListener("change", () => {
    if (!manualBpm && audioInput.files.length) estimateTempo();
  });
function clear() {
  batch = null;
  list.close();
  rows.replaceChildren();
  compare.hidden = true;
  stop.hidden = true;
  clearDownload();
}
function clearDownload() {
  window.clearPreview?.();
  if (save.href) URL.revokeObjectURL(save.href);
  save.hidden = true;
  save.removeAttribute("href");
  save.removeAttribute("download");
}
form.oninput = form.onreset = () => {
  clear();
  if (ready) out.textContent = "";
};
form.addEventListener(
  "invalid",
  (e) => {
    let d = e.target.closest("details");
    if (d) d.open;
  },
  true,
);
function busy(b) {
  for (const e of form.elements) e.disabled = b;
  if (!b) syncControls();
}
function fail(e) {
  pendingAudio = null;
  console.error(e);
  const message = e.message || String(e);
  if (batch?.running && batch.items.length) return finishBatch(message);
  stop.hidden = true;
  if (batch) batch.running = false;
  out.textContent = message;
  if (ready) busy(false);
}
worker.onerror = e => {
  if (detecting) finishEstimate(estimateId, null, e.message || "BPM detection failed.");
  else fail(e);
};
worker.onmessage = ({ data: d }) => {
  if (d.estimateId) return finishEstimate(d.estimateId, d.bpm, d.error);
  if (d.error) return fail(Error(d.error));
  if (d.ready) {
    ready = true;
    go.disabled = false;
    out.textContent = d.flowError || "";
    return;
  }
  if (d.status) {
    out.textContent = batch?.running ? `Map ${batch.items.length+1}/${batch.total} · ${d.status}` : d.status;
    return;
  }
  try {
    const audio = pendingAudio;
    pendingAudio = null;
    if (d.ogg) {
      audio.ogg = d.ogg;
      audio.quality = meta.quality;
    }
    if (!audio.ogg?.length) throw Error("Missing Vorbis audio.");
    audioCache = audio;
    const { notes, bpm, dur, threshold } = d;
    const chart = strToU8(JSON.stringify({
      _version: "2.0.0", _notes: notes, _events: [], _obstacles: [],
    }));
    const item = {seed:meta.seed, run:++runNumber, bpm, dur};
    if (batch) {
      // Keep only compressed chart data per seed. Audio and artwork stay shared.
      item.chart = deflateSync(chart);
      item.stats = mapStats(notes, bpm, meta.njs);
      batch.items.push(item);
      if (batch.stopping || batch.items.length === batch.total) return finishBatch();
      meta.seed = batch.next();
      out.textContent = `Map ${batch.items.length+1}/${batch.total}…`;
      return sendAudio(meta, audio);
    }
    out.textContent = `${notes.length} notes · ${(notes.length / dur).toFixed(2)} NPS · ${bpm} BPM · ` + (threshold==null?meta.model:`threshold ${threshold.toFixed(4)}`);
    busy(false);
    openMap(item, chart);
  } catch (e) {
    fail(e);
  }
};
function openMap({seed, run, bpm, dur}, chart) {
    const m = meta, ogg = audioCache.ogg,
      f = m.diff + "Standard.dat",
      start = Math.min(m.preview, dur - 0.1);
    let info = {
      _version: "2.0.0",
      _songName: m.title,
      _songSubName: m.subtitle,
      _songAuthorName: m.artist,
      _levelAuthorName: m.mapper,
      _beatsPerMinute: bpm,
      _songTimeOffset: 0,
      _shuffle: m.shuffle,
      _shufflePeriod: m.period,
      _previewStartTime: start,
      _previewDuration: Math.min(m.length, dur - start),
      _songFilename: "song.egg",
      _coverImageFilename: "cover.png",
      _environmentName: m.env || "DefaultEnvironment",
      _difficultyBeatmapSets: [
        {
          _beatmapCharacteristicName: "Standard",
          _difficultyBeatmaps: [
            {
              _difficulty: m.diff,
              _difficultyRank:
                9 - 2 * groups["Song & map"][4][2].indexOf(m.diff),
              _beatmapFilename: f,
              _noteJumpMovementSpeed: m.njs,
              _noteJumpStartBeatOffset: m.jump,
            },
          ],
        },
      ],
    };
    let json = (x) => strToU8(JSON.stringify(x));
    let zip = zipSync({
      "Info.dat": json(info),
      [f]: chart,
      "song.egg": [ogg, { level: 0 }],
      "cover.png": art,
    });
    save.href = URL.createObjectURL(
      new Blob([zip], { type: "application/zip" }),
    );
    save.download = m.title.replace(/[^\w .-]/g, "_").slice(0, 120) + `-run${run}-seed${seed}.zip`;
    save.hidden = !!batch;
    window.previewMap?.(zip,save.download,save.href,`Run ${run} · Seed ${seed}`);
    if (batch) $("#reopen").hidden = true;
}

const pct = value => (100*value).toFixed(2) + "%";
function finishBatch(error = "") {
  const { items, total } = batch;
  batch.running = false;
  stop.hidden = true;
  busy(false);
  out.textContent = `${items.length}/${total} maps ready`;
  $("#batchInfo").textContent = `${meta.title} · ${meta.model} · ${out.textContent}` + (error ? ` · ${error}` : "");
  const labels = [...list.querySelectorAll("th")].map(th => th.textContent);
  for (const [index, item] of items.entries()) {
    const row = rows.insertRow(), s = item.stats;
    const ratio = s.ratio == null ? "—" : s.ratio === Infinity ? "∞" : s.ratio.toFixed(2);
    [item.seed, pct(s.linear), pct(s.multi), ratio, pct(s.top), pct(s.middle), pct(s.bottom)].forEach((value, k) => {
      const cell = row.insertCell();
      cell.dataset.label = labels[k];
      cell.textContent = value;
    });
    const play = row.insertCell().appendChild(document.createElement("button"));
    play.type = "button";
    play.className = "playMap";
    play.setAttribute("aria-label", `Play map ${index+1}, seed ${item.seed}`);
    play.onclick = () => {
      try {
        rows.querySelector(".selected")?.classList.remove("selected");
        row.classList.add("selected");
        clearDownload();
        openMap(item, inflateSync(item.chart));
      } catch (e) {
        $("#batchInfo").textContent = `Could not preview seed ${item.seed}: ${e.message}`;
      }
    };
  }
  compare.hidden = false;
  list.showModal();
  list.querySelector(".resultsWrap").scrollTop = 0;
}
compare.onclick = () => list.showModal();
$("#closeMaps").onclick = () => list.close();
list.onclose = () => { if (batch && !batch.running) clearDownload(); };
stop.onclick = () => {
  batch.stopping = true;
  stop.textContent = "Stopping…";
  stop.disabled = true;
};
async function cover(file) {
  let c = document.createElement("canvas");
  c.width = c.height = 512;
  let g = c.getContext("2d");
  g.fillStyle = "#15212a";
  g.fillRect(0, 0, 512, 512);
  if (file.size) {
    let im = await createImageBitmap(file),
      s = Math.min(im.width, im.height);
    g.drawImage(
      im,
      (im.width - s) / 2,
      (im.height - s) / 2,
      s,
      s,
      0,
      0,
      512,
      512,
    );
    im.close();
  } else
    for (let [x, color] of [
      [50, "#e13848"],
      [270, "#20aaff"],
    ]) {
      g.fillStyle = color;
      g.fillRect(x, 160, 192, 192);
      g.fillStyle = "white";
      g.fillRect(x + 36, 180, 120, 20);
    }
  return new Uint8Array(
    await (await new Promise((r) => c.toBlob(r))).arrayBuffer(),
  );
}
async function convert(b, n, r, gain) {
  let ctx = new OfflineAudioContext(n, Math.round(b.duration * r), r),
    src = ctx.createBufferSource(),
    gainNode = ctx.createGain();
  gainNode.gain.value = gain;
  src.buffer = b;
  src.connect(gainNode).connect(ctx.destination);
  src.start();
  return ctx.startRendering();
}
async function decodeSong(raw, ch, rate, gain) {
  let buf;
  try {
    buf = await new OfflineAudioContext(ch, 1, rate).decodeAudioData(
      raw.slice(0),
    );
  } catch {
    try {
      let { channelData: a, sampleRate } = await decode(raw);
      buf = new AudioBuffer({
        length: a[0].length,
        numberOfChannels: a.length,
        sampleRate,
      });
      a.forEach((x, i) => buf.copyToChannel(x, i));
    } catch {
      throw Error("Could not decode this file. Try WAV or FLAC.");
    }
  }
  if (buf.duration < 3) throw Error("Choose at least 3 seconds of audio.");
  return convert(buf, ch, rate, 10 ** (gain / 20));
}

// Selection and generation can overlap. Share their decode but never transfer
// the cached PCM itself. Only keep full-rate audio until the first export.
let preparation;
function prepareAudio(file, {rate, channels, gain}) {
  const ch = channels === "Mono" ? 1 : 2;
  const settings = JSON.stringify([+rate, ch, gain]);
  if (preparation?.file === file && preparation.settings === settings)
    return preparation.work;
  const work = (async () => {
    const raw = await file.arrayBuffer();
    const source = crypto.subtle
      ? new Uint8Array(await crypto.subtle.digest("SHA-256", raw)).join(":")
      : file;
    if (audioCache?.source === source && audioCache.settings === settings)
      return { audio: audioCache };
    const song = await decodeSong(raw, ch, +rate, gain);
    const audio = {
      id: ++nextAudioId, source, settings, dur: song.length / +rate,
      mono: (await convert(song, 1, 16000, 1)).getChannelData(0).slice(),
    };
    return { audio, song };
  })();
  preparation = { file, settings, work };
  work.catch(() => { if (preparation?.work === work) preparation = null; });
  return work;
}

function sendAudio(m, audio, channels = []) {
  pendingAudio = audio;
  // Transferring the cached arrays themselves would detach them after one run.
  const mono = audio.mono.slice();
  const y24 = isFlow(m.model) ? audio.y24.slice() : null;
  worker.postMessage(
    { m, mono, channels, y24, dur: audio.dur, audioId: audio.id },
    [mono, ...channels, y24].filter(Boolean).map((x) => x.buffer),
  );
}
form.onsubmit = async (e) => {
  e.preventDefault();
  if (!ready || go.disabled) return;
  clear();
  try {
    let file = $("#audio").files[0],
      m = (meta = Object.fromEntries(new FormData(form)));
    for (let el of form.elements)
      if (el.type === "number") m[el.name] = el.valueAsNumber;
    if (!m.bpm && m.low > m.high) throw Error("Check auto BPM range.");
    if (m.bpm && m.bpm < 1)
      throw Error("Enter 0 for automatic BPM or at least 1.");
    if (multiple.checked) {
      if (!Number.isInteger(m.quantity) || m.quantity < 1 || m.quantity > +quantity.max)
        throw Error(`Choose a whole number of maps from 1 to ${quantity.max}.`);
      batch = {running:true, items:[], total:m.quantity, next:seedPicker(isFlow(m.model) ? m.takes : 1)};
      m.seed = batch.next();
    }
    busy(true);
    // A change event can start detection between pointer-down and submit.
    // Keep that first click and use the same result as the editable field.
    if (detecting) {
      out.textContent = "Detecting BPM…";
      const result = await new Promise(resolve => { resumeGeneration = resolve; });
      if (result === null) return;
      if (result.error) throw Error(result.error);
      m.bpm = result.bpm;
    }
    if (batch && batch.total > 1) {
      stop.textContent = "Stop after this map";
      stop.hidden = stop.disabled = false;
    }
    out.textContent = "Checking audio…";
    m.title = m.title.trim() || file.name.replace(/\.[^.]+$/, "") || "Map";
    art = await cover(m.cover);
    delete m.cover;
    const ch = m.channels === "Mono" ? 1 : 2;
    let { audio, song } = await prepareAudio(file, m);
    preparation = null;
    const flow = isFlow(m.model);
    const reuseOgg = audio.ogg && audio.quality === m.quality;
    if (reuseOgg && (!flow || audio.y24)) {
      out.textContent = "Reusing audio…";
      return sendAudio(m, audio);
    }
    // A quality change or a first switch to FlowMapper may need fresh PCM.
    song ??= await decodeSong(await file.arrayBuffer(), ch, +m.rate, m.gain);
    if (flow && !audio.y24) audio.y24 = (await convert(song, 1, 24000, 1)).getChannelData(0).slice();
    const channels = reuseOgg ? [] : Array.from({ length: ch }, (_, i) =>
      song.getChannelData(i).slice(),
    );
    sendAudio(m, audio, channels);
  } catch (e) {
    fail(e);
  }
};
