# Spotifeur-Folia

Spotifeur-Folia combines **[Spotifeur](https://github.com/jean-voila/Spotifeur)** (native Android music player for Spotify, YouTube Music, and local files) with **[Folia](https://github.com/chthollyphile/folia-major)**'s real WebGL/Canvas lyrics visualizer via a local Android `WebView` (`WebViewAssetLoader`).

[![License: AGPL-3.0](https://img.shields.io/badge/license-AGPL--3.0-blue)](LICENSE)

## What changed vs upstream Spotifeur

- Replaces the main lyrics surface inside `LyricsSheet` with `FoliaLyricsWebView`, running Folia's real `VisualizerRenderer` from local app assets (`https://appassets.androidplatform.net/assets/folia-lyrics/index.html`).
- Drives playback progress smoothly in JS using `requestAnimationFrame` with periodic drift correction from Spotifeur's native playback clock.
- Supports tapping lyric lines to seek, syncing palette colors from Spotifeur's dynamic `ColorScheme`, and toggling Folia's visualizer modes (`Classic`, `Monet`, `Lumiere`, `Sonnet`, `Pendolo`, `Diorama`, `Hanabi`, `Fume`, `Nebbia`, `Partita`, `Cadenza`, `Tempera`, `Tilt`, `Tune`, `Still`) and background modes (`Latent`, `Common`, `Monet`, `Sora`, `Nomand`).
- Keeps a one-tap toggle in the style menu to fall back to Spotifeur's native Compose lyrics view at any time.
- Preserves Spotifeur's playback engine, queue, playlists, sync offset controls, LRCLIB/Spotify lyrics fetching, and offline features untouched.

## Build from source

1. Build the Folia lyrics WebView bundle:
   ```bash
   cd folia-lyrics
   npm install
   npm run build
   ```
   This outputs the static bundle into `app/src/main/assets/folia-lyrics/`.

2. Build the Android app:
   ```bash
   ./gradlew -PnativeRuntime=false :app:assembleDebug
   ```
   (For full Spotify native engine builds, follow upstream Spotifeur's instructions in its original README.)

## Credits & License

This combined work is licensed under **GNU AGPL-3.0** ([LICENSE](LICENSE)), as required when combining GPL-3.0 and AGPL-3.0 works (Section 13 of both licenses):

- **Spotifeur** by [jean-voila/Spotifeur](https://github.com/jean-voila/Spotifeur) — GNU GPL-3.0 ([LICENSE.SPOTIFEUR](LICENSE.SPOTIFEUR))
- **Folia** by [chthollyphile/folia-major](https://github.com/chthollyphile/folia-major) — GNU AGPL-3.0 ([LICENSE.FOLIA](LICENSE.FOLIA))
