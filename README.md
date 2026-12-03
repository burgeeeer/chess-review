<div align="center">

# ♟ Chess Review

**Turn your games into lessons.**

A browser-based chess review tool powered by Stockfish 19. Find mistakes, understand critical moments, and explore better lines — without installing anything.

[![CI](https://github.com/burgeeeer/chess-review/actions/workflows/ci.yml/badge.svg)](https://github.com/burgeeeer/chess-review/actions/workflows/ci.yml)
[![Live Demo](https://img.shields.io/badge/▶_Live_Demo-Chess_Review-26c2a3?style=for-the-badge)](https://burgeeeer.github.io/chess-review/)
[![GitHub Pages](https://img.shields.io/badge/Hosted-GitHub_Pages-181717?style=flat-square&logo=github)](https://burgeeeer.github.io/chess-review/)
[![JavaScript](https://img.shields.io/badge/Vanilla-JavaScript-f7df1e?style=flat-square&logo=javascript&logoColor=black)](#technology)

</div>

---

## What it does

| Feature | Description |
|---|---|
| **Engine analysis** | Analyze positions with Stockfish 19 using Quick, Standard, or Deep modes |
| **Move review** | Classify moves from Brilliant to Blunder and see the best continuation |
| **Game import** | Load games from Lichess or Chess.com by username |
| **PGN** | Import and export games in PGN format |
| **Position Lab** | Build a position from scratch or paste a FEN |
| **Evaluation** | Evaluation bar, graph, accuracy statistics, and move-by-move explanations |
| **Explore** | Navigate moves, flip the board, and test variations |
| **Export** | Save a board position as PNG or record a game as WebM |
| **Mobile-ready** | Responsive interface for phones, tablets, and desktops |
| **Languages** | Russian and English; auto-selected from browser locale on first visit |

## Try it

**[Open Chess Review →](https://burgeeeer.github.io/chess-review/)**

No account, installation, or server is required. Analysis runs in your browser.

### Mobile Chess.com search

GitHub Pages cannot fetch archives on the server. The public site uses a Cloudflare Worker as a fallback when direct browser access to the Chess.com API fails. No browser extension is needed for this fallback. To use a different backend on another deployment:

1. From this repository, run `npx wrangler deploy` with access to a Cloudflare account. The Worker accepts only Chess.com public archive requests and does not receive Chess.com login credentials.
2. In the GitHub repository settings, add an Actions **variable** named `CHESSCOM_API_ORIGIN` with the deployed HTTPS origin (no path).
3. Run **Deploy Chess Review to GitHub Pages** again. Test Chess.com username search on a phone using mobile data.

Without this configuration, a phone can still import a PGN from a completed game, but username search depends on direct access to the public API.

### Quick start

1. Open the live website.
2. Import a PGN, or enter a Lichess / Chess.com username.
3. Select a game and choose an analysis depth.
4. Start analysis and navigate through the moves.
5. Click a mistake to see the engine's suggested line.

## Screens & tools

- **Game Review** — move classifications, evaluation graph, accuracy, and explanations.
- **Position Lab** — create positions, play moves, and analyze variations.
- **PGN import/export** — bring your own games and keep your analysis portable.
- **FEN support** — start from any valid chess position.

## Technology

- HTML, CSS, and vanilla JavaScript
- [Stockfish 19](https://stockfishchess.org/) engine
- [Chess.js](https://github.com/jhlywa/chess.js) for chess rules and PGN handling
- Static hosting with GitHub Pages

## Privacy & security

- No account or backend is required.
- On first visit, the interface automatically chooses Russian for Russian-language browser settings and English otherwise. You can change it manually; the choice is remembered.
- Language detection uses browser language preferences only, not GPS or IP geolocation.
- Preferences and the last game are stored locally in your browser.
- When you import by username, the username and requested game data are sent to the selected chess platform's public API.
- Stockfish analysis runs locally in your browser.
- The page uses a Content Security Policy and no longer loads the animation library from a third-party CDN.

## Limitations

- Username import depends on the public APIs of Lichess and Chess.com and may fail on networks that block those services.
- PGN import is available as an alternative.
- Deep analysis may take longer and use more CPU and battery.

## Development checks

Run the local test suite with:

```bash
npm ci
npm test
```

GitHub Actions also checks classifier tests and JavaScript syntax on pushes and pull requests.

## Contributing

Issues, suggestions, and bug reports are welcome. If you find a problem, please open an issue with steps to reproduce it and, when possible, a sample PGN or FEN.

## License

This repository currently has no explicit open-source license. Unless a license is added, the source is visible but reuse is not automatically granted.

---

<div align="center">

**[Launch Chess Review](https://burgeeeer.github.io/chess-review/)** · Built for players who want to understand their games, not just see the result.

</div>
