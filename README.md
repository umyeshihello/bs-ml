# Beat Saber mapper

Static GitHub Pages app. No backend, telemetry or runtime CDN. Serve this folder with `python3 -m http.server 8000 --bind 127.0.0.1` then open http://127.0.0.1:8000/ (not file://). Wait until Generate map is enabled; the network can then be disconnected. Use a modern browser with WebAssembly SIMD. Large files require enough RAM for decoded audio, intermediate buffers and the ZIP.

Choose a local recording you have permission to use. Generate map, then Download ZIP. Extract into a new CustomLevels subfolder. Inspect before playing: AI challenge patterns can be impractical even with swing checks. One Standard difficulty, no lights or obstacles. Exact simultaneous cell overlaps are prohibited.

Reruns reuse the last Vorbis export and analysis audio in memory. The cache checks file contents on HTTPS and localhost (file selection on plain HTTP), sample rate, channel count, gain and quality. FlowMapper also reuses the last recording’s mel features and encoder outputs. Changing style or NPS only reruns the small conditioning head before planning. Vorbis quality changes re-encode without repeating the listening pass. Other audio export changes invalidate both caches. Changing mapping options, cover or metadata does not re-encode audio. Reset or reload to clear the cache. No recording is written to browser storage.

## Compare random seeds

**Generate multiple maps** is off by default. Turn it on and choose a whole number of maps (1–1,000). Each uses the current settings and a fresh random seed. FlowMapper runs the selected number of ranked takes for each seed. This can take a while; **Stop after this map** keeps the completed results. The browser shares the audio and keeps compressed charts in memory, not a ZIP per map.

Play opens that row in the same ChroViewer with fullscreen and Download ZIP. Close the preview to compare another, or use View maps to reopen the list. Changing settings, generating again, resetting or reloading clears the list. To repeat a result, save the seed and use it in single-map mode with the same file, browser and settings.

- Red / Blue divides red blocks by blue blocks (1.00 = balanced; ∞ = only red). Top, Middle and Bottom are shares of all colored blocks.
- Linearity and multi-hits are local estimates of the [Replayer stats](https://github.com/BeatLeader/BeatLeader-Replayer/blob/1544206c7ed43ce70ebc6ad365831545100633ad/crates/bsr-shell-library/src/cards/map_stats.rs#L232). Both use swings, not blocks, as the denominator. Following [BeatLeader’s analyzer](https://github.com/BeatLeader/beatleader-analyzer/tree/9f6e6f12473298b5093917e7f1b6af8d6eab12e7/beatleader-analyzer/BeatmapScanner), group each hand separately using timing, jump speed, direction and spacing. Multi-hits cut several blocks in one swing, not a simultaneous red and blue pair. Linearity measures runs of reversing swings along the same line within 22.5°. Mapped arrows and inferred dot directions stand in for the server’s full swing and parity processing, so values may differ from BeatLeader. No song or chart is sent to BeatLeader.

## Model choice

FlowMapper is selected on page load and reset. The earlier models remain available under Model & placement. 702K hybrid adds a learned 95,500-parameter timing correction using local dilated blocks and four-head attention over 5.12-second windows. The original backbone and placement head remain frozen. Trained on 1,610 charts; the first epoch was selected to keep default density near the previous model. Try Target NPS for direct density control. Only three songs were available for validation, so results may vary.

### FlowMapper (default)

The default preset is Mixed, 10 NPS, two ranked takes, seed 42, snap off. FlowMapper replaces Note threshold with FlowMapper NPS. It uses separate pattern, pair and double-evidence controls. One take runs faster and skips the quality scorer. More takes compete on style, not difficulty. Mapping style offers Mixed (all sources), Challenge (community and inscolosus maps), and Ranked (both ranked playlists). Each merged style weights its learned vectors by training chart count and pools the rhythm statistics. Style does not set difficulty.

**Parity handling** checks each saber separately during pattern selection. A double directional is a separate swing within 45° of that hand’s previous cut. Aligned stacks and compatible forward continuations less than 45 ms apart count as one swing. Dot cuts use an estimated direction. No notes are removed or retimed.

- **Smart** (default) allows a reset after a substantial rest or when a repeated accent leaves enough recovery time. Reset allowance (0–100, default 50) adjusts the recovery requirement and sampling penalty; 0 disables resets. It estimates intent, not a target percentage.
- **Strict** rejects double directionals even after long breaks.
- **Unrestricted** uses the previous FlowMapper sampling and ranking rules.

Smart and Strict also downweight fast turns and large reaches, and penalize awkward passages when ranking takes. These are decoder heuristics, not new weights. Run `node --test src/parity.test.mjs` to check them.

The browser loads about 39 MB of extra weights. Audio stays local. The 24 kHz analysis uses the trained 5 ms encoder, a bidirectional event-count planner, a history-aware joint pattern decoder and the learned style scorer. Generation is slower than the earlier models. It budgets blocks across the whole recording, including simultaneous hits and stacks. Coarse snap can cap the count. If there are not enough distinct attacks, lower NPS or trim the lead-in and tail settings. Inspect results before playing. Browser resampling and seeded random draws differ from the Python version; expect similar style, not identical notes.

## Controls for the earlier models

Higher threshold = fewer blocks. 0.2 is the lighter preset, 0.055 the original CLI default. Nonzero target NPS selects the strongest available peaks instead; doubles count twice, so the result is approximate and capped by available peaks. Increasing peak gap spaces notes further apart. Increasing left/right/joint calibration weights suppresses that probability. Double bias 0 disables doubles. Beat snap defaults to Off (BPM only labels beats). Select a fraction of one beat to snap to a fixed grid, e.g. 1/4 at 120 BPM gives 125 ms spacing. Shift notes offsets the grid after snapping. Stronger peaks win conflicts, so coarser grids can reduce density. Lead-in and tail trim note events, not audio. Preview is bounded by duration. Temperature controls randomness, not density. Seed affects single-hand selection, cuts and placement. RL strength 0 skips the learned placement adjustment, not the overlap check.

The 606K model includes the 199K backbone, pulse refiner and recurrent placement head exported from PyTorch to ONNX. Refiner strength blends probabilities (1 = full, 0 = base); the base model ignores it. Fixed training dimensions: 16 kHz mono, 256 sample FFT, 80 sample stride, 1024 frame windows. JS sampling and browser resampling differ from Python; seeds are repeatable within a browser, not interchangeable with NumPy. The 44.1/48 kHz Vorbis export uses the same timeline as analysis. Native decoding plus bundled audio-decode fallback. Codec support varies by file.

Readable sources in src. To rebuild JS run `cd src && npm ci && npm run build`. ONNX weights and ORT runtime are already included. No songs or training data included.

## Local preview

Uses [ChroViewer](https://github.com/Umbranoxio/chroviewer/tree/412445d7a696cc183c44e07b27fbf17d0710c0dd) by Umbranoxio and contributors, derived from ChroMapper. [GPL v2](CHROVIEWER-LICENSE.txt) · [Corresponding source and notices](chroviewer-source.zip). Adapted Dec 24 2026: standalone local ZIP adapter, inline assets and browser media controls. The 3D note preview uses WebGL2, not the remote viewer or its stage, replay or social features. VR Headset by J-Toastie (CC BY 3.0), see included ATTRIBUTIONS.md. To rebuild, extract the archive to viewer-src alongside site/, install esbuild@0.28.2 in the parent folder, then in viewer-src run `pnpm install --ignore-scripts --frozen-lockfile` and `node build.mjs`. No warranty.
