const explanations = {
  audio:
    "Reruns reuse FlowMapper’s listening pass and the Vorbis copy on this device. Changing audio, gain, sample rate or channels clears both. Quality only affects Vorbis.",
  threshold:
    "Raise this to skip weaker hits and get fewer notes. Try 0.25 if 0.20 feels crowded. Ignored when Target NPS is above zero.",
  grid: "Off keeps the model’s timing. 1/4 snaps hits to quarter-beat steps (125 ms at 120 BPM). 1/3 and 1/6 give triplets. The strongest hit wins each slot, so coarse grids can lower NPS.",
  bpm: "Selecting a song fills in its estimated BPM. Type the exact tempo to override it, or enter 0 to estimate again. With Beat snap off, BPM only changes editor beat labels.",
  low: "Lowest tempo the automatic detector considers. Raise it if a 180 BPM song keeps coming back as 90. Ignored with manual BPM.",
  high: "Highest tempo the automatic detector considers. Lower it to rule out double-time guesses. Ignored with manual BPM.",
  harmonics:
    "How many beat intervals the tempo detector checks for repetition. Higher values favor a pulse that repeats over longer stretches. Only affects auto BPM.",
  offset:
    "Moves every hit after snapping, so this also offsets the grid. If blocks arrive late, try −20 ms. Positive values move them later. Hits outside the playable window are dropped.",
  start:
    "Seconds to leave clear at the beginning. Increase for more time to get ready. This removes early notes rather than delaying the song.",
  end: "Seconds to leave clear at the end. Increase to remove hits that land too close to the song ending.",
  gap: "Minimum time between separate hits, rounded up to 5 ms steps. Raise it to reduce rapid bursts. Two blocks on the same hit are still allowed.",
  sigma:
    "Blends nearby timing predictions. Higher values can merge fast hits and shift their timing. Set to 0 to skip smoothing.",
  target:
    "Overrides the threshold above 0. Aims for this many blocks per second across the whole song, counting doubles twice. Individual bursts can be faster, and sparse songs may fall short.",
  doubles:
    "Higher values turn more hits into two simultaneous blocks. Set to 0 for singles only. At a fixed target NPS, more doubles can mean fewer distinct hit times.",
  left: "Higher values make left-hand predictions count less, not more. This can reduce red notes and change which hits survive the threshold.",
  right:
    "Higher values make right-hand predictions count less. This can reduce blue notes and change which hits survive the threshold.",
  joint:
    "Higher values weaken the prediction that both hands should hit together. This can reduce doubles but also let more single hits through.",
  model:
    "FlowMapper v2 (default) learns from more Challenge maps. Both versions plan rhythm, support stacks and rank takes. Start at 10 NPS. 606K is lighter, 702K adds timing attention, and 199K is fastest.",
  flowNps:"Average blocks per second, including stacks. 10 matches the demo. Raise for denser maps. Coarse beat snap can limit the result.",
  style:"Mixed uses all sources. Challenge includes the community and inscolosus maps, plus the new playlist in v2. Ranked combines both ranked playlists. Style guides timing and patterns, not difficulty.",
  parity:"Strict (default) blocks same-hand repeats within 45°, even after rests. Stricter also blocks wrist rolls: no palm-up cuts or turns over 45° from the natural return. Smart allows cued resets. Unrestricted uses the original decoder. Stacks and aligned sweeps count as one swing.",
  resets:"Smart only. Higher values allow more resets after breaks or on repeated accents. Zero blocks them. This is a preference, not a percentage of notes.",
  takes:"Generate this many versions and keep the highest score. All modes except Unrestricted also consider awkward local transitions. One skips ranking, not the swing checks.",
  tp:"Higher samples more varied hand patterns. Lower favors the model’s most likely cuts and positions. Demo: 0.9.",
  tt:"How adventurous the AI is when choosing what both hands do together. Lower favors familiar, predictable patterns. Higher gives you more unusual combinations.",
  ear:"How much the music guides where doubles go. Lower lets the mapping pattern lead. Higher favors moments when the music suggests both hands should hit together. That means different placement, not necessarily more doubles.",
  strength:
    "How much the second timing pass changes the base predictions. 0 uses base timing, 1 applies the full correction. Above 1 exaggerates it. No effect on the base model.",
  phases:
    "Averages predictions made with different frame alignments. 4 takes longer but reduces sensitivity to frame boundaries. 1 is fastest.",
  multiple: "Generate several maps with the same song and settings. Each gets a different random seed. Compare the results, then open any map to preview or download it.",
  quantity: "How many maps to keep. Enter a whole number from 1 to 1000. Ranked takes runs separately for each map, so larger batches take longer.",
  seed: "Change this to reroll hand choices, positions and arrows. It won’t change hit times or note count. Keep the same seed to compare other settings.",
  temp: "Lower values favor the most likely arrow. Higher values give more unusual cut directions. This can also affect later placements, not the timing.",
  pos: "Lower values favor familiar block positions. Higher values spread choices across more cells and can produce wider reaches.",
  hand: "Lower values favor the predicted hand for single hits. Higher values bring the choice closer to a coin flip. Doubles are unaffected.",
  rl: "How strongly the first block of a double influences placement of the second. 0 disables the learned adjustment. Exact overlaps are still blocked.",
  vision:
    "Avoid keeps both center cells at eye level clear so you can see upcoming blocks. Allow puts them back in the pool.",
  dots: "Allow lets the model place directionless blocks that accept any cut. Avoid requires an arrow on every block.",
  title:
    "Song name in the level list and base name for the ZIP. Leave blank to use the audio filename.",
  subtitle:
    "Optional extra text for a remix, speed edit or version. It does not change playback speed.",
  artist:
    "Music artist shown in the song list. This is separate from the map creator credit.",
  mapper:
    "Level creator credit in the exported map. Changing the name does not switch mapping styles.",
  diff: "Sets the difficulty slot shown in game. Easy and ExpertPlus produce the same notes with identical settings. Use Target NPS to change density.",
  njs: "Note jump speed in game. Higher values make blocks approach faster, not more often. This does not speed up the music.",
  jump: "Adjusts how early blocks appear, in beats. Positive gives more reading time; negative gives less. The moment you cut stays the same.",
  env: "In-game stage identifier. Use DefaultEnvironment if unsure. This does not add lighting events or change the simplified preview stage.",
  preview:
    "Start time in seconds for the song selection menu clip. It does not trim the map or move the first note.",
  length:
    "Length in seconds of the song selection menu clip, limited by the remaining audio. The full track stays in the ZIP.",
  shuffle:
    "Legacy swing setting written to map metadata. The generator does not move notes for this. Players may ignore it. Leave at 0 for straight timing.",
  period:
    "Legacy spacing in beats for shuffle. No effect with shuffle at 0. Does not change the timing the model predicts.",
  cover:
    "Optional image for the song list. The center is cropped to a square and resized to 512 × 512. Leave empty for the default cover.",
  rate: "Sample rate of the exported audio. 44100 Hz suits most music. Both choices are analyzed at 16000 Hz and neither changes playback speed.",
  channels:
    "Stereo keeps left and right audio separate. Mono mixes them together and usually saves space. The model always listens in mono.",
  quality:
    "Higher values keep more audio detail and usually make a larger ZIP. This changes Vorbis compression, not how the model places notes.",
  gain: "Changes volume before analysis and export. Negative dB makes it quieter. Boosting a loud track can cause distortion. 0 keeps the original level.",
};
let activeTip;
function hideTip() {
  if (activeTip) activeTip.hidden = true;
  activeTip = null;
}
for (const label of document.querySelectorAll("form label")) {
  const field = label.querySelector("input,select"),
    key = field.name || field.id,
    tip = document.createElement("div");
  tip.id = "help-" + key;
  tip.setAttribute("role", "tooltip");
  tip.hidden = true;
  tip.textContent = explanations[key];
  document.body.append(tip);
  field.setAttribute("aria-describedby", tip.id);
  function show() {
    hideTip();
    activeTip = tip;
    tip.hidden = false;
    let r = label.getBoundingClientRect();
    tip.style.left =
      Math.max(8, Math.min(innerWidth - tip.offsetWidth - 8, r.left)) + "px";
    tip.style.top =
      (r.bottom + tip.offsetHeight + 12 < innerHeight
        ? r.bottom + 6
        : Math.max(6, r.top - tip.offsetHeight - 6)) + "px";
  }
  function hide() {
    if (activeTip === tip) hideTip();
  }
  label.addEventListener("pointerenter", show);
  label.addEventListener("pointerleave", hide);
  field.addEventListener("focus", show);
  field.addEventListener("blur", hide);
  field.addEventListener("input", hide);
}
window.addEventListener("keydown", (e) => {
  if (e.key === "Escape") hideTip();
});
window.addEventListener("resize", hideTip);
window.addEventListener("scroll", hideTip, true);
