# Beat Saber mapper

Static GitHub Pages app. No backend, telemetry or runtime CDN. Serve this folder with `python3 -m http.server 8000 --bind 127.0.0.1` then open http://127.0.0.1:8000/ (not file://). Wait until Generate map is enabled; the network can then be disconnected. Use a modern browser with WebAssembly SIMD. Large files require enough RAM for decoded audio, intermediate buffers and the ZIP.

Choose a local recording you have permission to use. Generate map, then Download ZIP. Extract into a new CustomLevels subfolder. Inspect before playing: AI challenge patterns can be impractical; no alternation rules. One Standard difficulty, no lights or obstacles. Exact simultaneous cell overlaps are prohibited.

## Controls

Higher threshold = fewer blocks. 0.2 is the lighter preset, 0.055 the original CLI default. Nonzero target NPS selects the strongest available peaks instead; doubles count twice, so the result is approximate and capped by available peaks. Increasing peak gap spaces notes further apart. Increasing left/right/joint calibration weights suppresses that probability. Double bias 0 disables doubles. BPM only labels beats; offset moves the notes. Lead-in and tail trim note events, not audio. Preview is bounded by duration. Temperature controls randomness, not density. Seed affects single-hand selection, cuts and placement. RL strength 0 skips the learned placement adjustment, not the overlap check.

The 606K model includes the 199K backbone, pulse refiner and recurrent placement head exported from PyTorch to ONNX. Refiner strength blends probabilities (1 = full, 0 = base); the base model ignores it. Fixed training dimensions: 16 kHz mono, 256 sample FFT, 80 sample stride, 1024 frame windows. JS sampling and browser resampling differ from Python; seeds are repeatable within a browser, not interchangeable with NumPy. The 44.1/48 kHz Vorbis export uses the same timeline as analysis. Native decoding plus bundled audio-decode fallback. Codec support varies by file.

Readable sources in src. To rebuild JS run `cd src && npm ci && npm run build`. ONNX weights and ORT runtime are already included. No songs or training data included.
