# Michael Ludwig — CV & Portfolio

**Live at [michael.ludwig.works](https://michael.ludwig.works)**

A static, single-page CV built with plain HTML, CSS, and JavaScript (no framework, no build step, no cookies or trackers). Includes my Java chess engine [BetterThanTurk](https://github.com/Ottorium/BetterThanTurk) compiled to WebAssembly via [TeaVM](https://teavm.org), plus a [machine-readable version](https://michael.ludwig.works/machine-readable/) (`machine-readable/`, `llms.txt`).

## Run locally

Serve over HTTP (opening `index.html` via `file://` blocks WebAssembly and workers):

```sh
python3 -m http.server 4321
```

## Credits

- **Fonts:** Schibsted Grotesk & Source Serif 4 (SIL OFL 1.1, see `fonts/`)
- **Chess pieces:** "cburnett" by Colin M. L. Burnett (BSD, see `chess/pieces/LICENSE.txt`)
- **TeaVM:** Apache License 2.0
