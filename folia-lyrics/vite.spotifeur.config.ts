import path from 'path';
import { fileURLToPath } from 'url';
import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { commandPinyinPlugin } from './dev/pinyin/commandPinyinPlugin.mjs';
import { traditionalLocalePlugin } from './dev/i18n/traditionalLocalePlugin.mjs';
import { icuFoliaDataPlugin } from './dev/icuFolia/icuFoliaDataPlugin.mjs';
import { lyricFallbackPlatformsPlugin } from './dev/build/lyricFallbackPlatforms.mjs';
import { LYRIC_FALLBACK_PLATFORMS } from './shared/lyricRelay.mjs';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

/** Stub virtual modules and unused desktop-only imports (e.g., music-metadata worker). */
function spotifeurVirtualStubsPlugin() {
  const prefix = 'virtual:folia-source/';
  const webSourcesId = 'virtual:folia-web-sources';
  const stubbedPackages = new Set(['music-metadata', 'file-type/core']);
  return {
    name: 'spotifeur-folia-virtual-stubs',
    resolveId(id: string) {
      if (id === webSourcesId || id.startsWith(prefix) || stubbedPackages.has(id)) {
        return `\0${id}`;
      }
      return null;
    },
    load(id: string) {
      if (id === `\0${webSourcesId}`) {
        return 'export default [];';
      }
      if (id.startsWith(`\0${prefix}`)) {
        return 'export default null;';
      }
      if (id === '\0music-metadata') {
        return 'export const lyricsToLrc = () => ""; export const parseBlob = async () => { throw new Error("music-metadata disabled in Spotifeur WebView"); }; export const parseBuffer = parseBlob; export const selectCover = () => null;';
      }
      if (id === '\0file-type/core') {
        return 'export const fileTypeFromBuffer = async () => null;';
      }
      return null;
    },
  };
}

export default defineConfig({
  base: './',
  worker: {
    format: 'es',
    plugins: () => [spotifeurVirtualStubsPlugin()],
  },
  build: {
    outDir: path.resolve(__dirname, '../app/src/main/assets/folia-lyrics'),
    emptyOutDir: true,
    chunkSizeWarningLimit: 5000,
    rollupOptions: {
      input: path.resolve(__dirname, 'index.html'),
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /[\\/]node_modules[\\/]three[\\/]/ },
            {
              name: 'lucide-icons',
              test: /[\\/]node_modules[\\/]lucide-react[\\/]dist[\\/]esm[\\/]icons[\\/]/,
              minShareCount: 2,
            },
          ],
        },
      },
    },
  },
  plugins: [
    spotifeurVirtualStubsPlugin(),
    commandPinyinPlugin(),
    traditionalLocalePlugin(),
    icuFoliaDataPlugin(),
    lyricFallbackPlatformsPlugin({ platforms: [] }),
    react(),
  ],
  define: {
    __COMMIT_HASH__: JSON.stringify('spotifeur'),
    __GIT_BRANCH__: JSON.stringify('main'),
    __BUILD_REPO__: JSON.stringify('chinatsu033/Spotifeur-Folia'),
    __BUILD_COMMIT__: JSON.stringify('spotifeur'),
    __BUILD_KIND__: JSON.stringify('unofficial'),
    __BUILD_HOST__: JSON.stringify(''),
    __APP_VERSION__: JSON.stringify('1.0.0'),
    __APP_VERSION_LABEL__: JSON.stringify('Spotifeur-Folia'),
    __APP_RELEASE_CHANNEL__: JSON.stringify('spotifeur'),
    __DOCKER_STACK_VERSION__: JSON.stringify(''),
    __LYRIC_FALLBACK_PLATFORMS__: JSON.stringify([]),
    __LYRIC_FALLBACK_KNOWN_PLATFORMS__: JSON.stringify(LYRIC_FALLBACK_PLATFORMS),
    __CONTRIBUTORS__: JSON.stringify([]),
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname, './src'),
      '@folia/folium-source-kit': path.resolve(__dirname, './packages/folium-source-kit/src/index.ts'),
      '@folia/lyric-fallback': path.resolve(__dirname, './packages/lyric-fallback/src/index.ts'),
    },
  },
});
