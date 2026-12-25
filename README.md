# [![Beat Saber mapper](docs/mapper.svg)](https://umyeshihello.github.io/bs-ml/)

**[Open the mapper ↗](https://umyeshihello.github.io/bs-ml/)** · [Compare maps](#compare-maps) · [Run locally](#run-locally)

Turn a song into a Beat Saber map and preview it in 3D. Your audio stays in your browser. Once **Generate map** lights up, you can go offline.

## Make a map

1. Choose an audio file you have permission to use.
2. Click **Generate map**. ChroViewer opens automatically so you can check the swings.
3. Click **Download ZIP** and extract it into a new folder under `CustomLevels`.

Each ZIP includes the audio and one Standard difficulty. Maps have no lights or obstacles. Check tricky patterns before playing.

## Tune FlowMapper

Start with the defaults: `Mixed` · `10 NPS` · `2 ranked takes` · `Strict parity` · `Seed 42` · `Snap off`

| Want to… | Change this |
| --- | --- |
| Make a map less crowded | Lower **FlowMapper NPS**. It averages blocks per second across the whole song, including stacks and doubles. |
| Try different patterns | Change **Seed** or switch **Mapping style** between Mixed, Challenge and Ranked. |
| Control wrist movement | **Strict** blocks same-direction repeats. **Stricter** also filters wrist rolls: no palm-up cuts or [wrist rotations](https://bsmg.wiki/mapping/intermediate-mapping.html#rotations) over 45° between swings. **Smart** allows cued resets. **Unrestricted** keeps the original behavior. |
| Generate faster | Set **Ranked takes** to 1. With more takes, FlowMapper scores the alternatives and keeps its favorite. |
| Snap notes to a grid | Turn on **Beat snap**. Coarser grids can reduce the note count. |

Hover over any setting for help. Earlier models are under **Model & placement**.

## Compare maps

Check **Generate multiple maps** and choose a count. Each map gets a random seed and uses your settings, including ranked takes. **Stop after this map** keeps the results so far.

Select **▶** to preview a map. Close the preview to try another. Download your favorites before changing settings or generating again.

<details>
<summary>What do the numbers mean?</summary>

- **Linearity** measures how often a saber swings back along the same line.
- **Multi-hits** count swings that cut several blocks with one saber. A red and blue pair alone doesn't count.
- **Red / Blue** is the block count ratio. `1.00` means an even split.
- **Top, Middle, Bottom** show the percentage of blocks in each row.

The first two are local estimates based on [BeatLeader's analyzer](https://github.com/BeatLeader/beatleader-analyzer/tree/9f6e6f12473298b5093917e7f1b6af8d6eab12e7/beatleader-analyzer/BeatmapScanner). They may differ from [Replayer](https://github.com/BeatLeader/BeatLeader-Replayer/blob/1544206c7ed43ce70ebc6ad365831545100633ad/crates/bsr-shell-library/src/cards/map_stats.rs#L232).

</details>

## Run locally

From the repository root, run:

```sh
python3 -m http.server 8000 --bind 127.0.0.1
```

Open [localhost:8000](http://127.0.0.1:8000/) in a browser with WebAssembly SIMD and WebGL2. The models are included. **Reset** or reload to clear cached audio and analysis.

<details>
<summary>Build and test</summary>

```sh
cd src
npm ci
npm run build
node --test *.test.mjs
```

To rebuild the viewer, extract the [source archive](chroviewer-source.zip) into `viewer-src/` beside the repository. Install `esbuild@0.28.2` in their parent directory, then run `pnpm install --ignore-scripts --frozen-lockfile` and `node build.mjs` inside `viewer-src/`.

</details>

---

The preview uses [ChroViewer](https://github.com/Umbranoxio/chroviewer/tree/412445d7a696cc183c44e07b27fbf17d0710c0dd) by Umbranoxio and contributors, derived from ChroMapper. This fork added local ZIPs, bundled assets and browser playback on Dec 24, 2026. VR Headset by J-Toastie (CC BY 3.0, see `ATTRIBUTIONS.md` in the archive).

[GPL v2](CHROVIEWER-LICENSE.txt) · [Viewer source and notices](chroviewer-source.zip) · [Third-party notices](NOTICE.txt) · No warranty
