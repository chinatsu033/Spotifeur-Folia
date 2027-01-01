import { Buffer } from 'buffer';
import React from 'react';
import ReactDOM from 'react-dom/client';
import '../i18n/config';
import '../index.css';
import { installGlobalVisualizerFrameRateLimiter } from '../utils/frameRateLimiter';
import SpotifeurLyricsBridgeApp from './SpotifeurLyricsBridgeApp';

// @ts-ignore
globalThis.Buffer = Buffer;
installGlobalVisualizerFrameRateLimiter();

const rootEl = document.getElementById('root');
if (rootEl) {
  ReactDOM.createRoot(rootEl).render(
    <React.StrictMode>
      <SpotifeurLyricsBridgeApp />
    </React.StrictMode>,
  );
}
