import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { useMotionValue } from 'framer-motion';
import VisualizerRenderer from '../components/visualizer/VisualizerRenderer';
import { NO_LYRIC_LINES } from '../utils/lyrics/noLyricLines';
import { findLatestActiveLineIndex } from '../utils/appPlaybackHelpers';
import {
  DEFAULT_VISUALIZER_BACKGROUND_MODE,
  DEFAULT_VISUALIZER_MODE,
  isBuiltinVisualizerBackgroundMode,
  isBuiltinVisualizerMode,
} from '../types/visualizerModes';
import type { Line, Theme, VisualizerBackgroundMode, VisualizerMode, Word } from '../types';

export interface SpotifeurPalettePayload {
  primary?: string;
  secondary?: string;
  background?: string;
  text?: string;
}

export interface SpotifeurTrackPayload {
  id?: string;
  title?: string;
  artist?: string;
  album?: string;
  coverUrl?: string | null;
  durationMs?: number;
  seed?: string | number;
  palette?: SpotifeurPalettePayload;
  isDaylight?: boolean;
}

export interface SpotifeurWordPayload {
  timeMs: number;
  word: string;
  startsNewWord?: boolean;
}

export interface SpotifeurSyncedLinePayload {
  timeMs: number;
  line: string;
  words?: SpotifeurWordPayload[] | null;
  translation?: string | null;
  romanization?: string | null;
}

export interface SpotifeurLyricsPayload {
  synced?: SpotifeurSyncedLinePayload[] | null;
  plain?: string[] | null;
  showTranslation?: boolean;
  showRomanization?: boolean;
}

export interface SpotifeurClockState {
  positionMs: number;
  isPlaying: boolean;
  syncOffsetMs: number;
  receivedAtMs: number;
}

export interface SpotifeurFoliaApi {
  setTrack: (payload: string | SpotifeurTrackPayload) => void;
  setLyrics: (payload: string | SpotifeurLyricsPayload) => void;
  setClock: (positionMs: number, isPlaying: boolean, syncOffsetMs?: number) => void;
  setMode: (mode: string) => void;
  setBackgroundMode: (bgMode: string) => void;
  setDisplayOptions: (payload: string | {
    showTranslation?: boolean;
    showRomanization?: boolean;
    lyricsFontScale?: number;
    staticMode?: boolean;
  }) => void;
  setPaused: (paused: boolean) => void;
}

declare global {
  interface Window {
    __SPOTIFEUR_FOLIA__?: SpotifeurFoliaApi;
    SpotifeurBridge?: {
      onReady?: () => void;
      onSeekTo?: (timeMs: number) => void;
      onToggleChrome?: () => void;
    };
  }
}

const EMPTY_SPECTRUM = new Uint8Array(0);

const DEFAULT_THEME: Theme = {
  name: 'Spotifeur',
  backgroundColor: '#09090b',
  primaryColor: '#ffffff',
  accentColor: '#a78bfa',
  secondaryColor: '#71717a',
  fontStyle: 'sans',
  animationIntensity: 'normal',
};

function parseJsonOrValue<T>(payload: string | T): T | null {
  if (typeof payload === 'string') {
    try {
      return JSON.parse(payload) as T;
    } catch {
      return null;
    }
  }
  return payload ?? null;
}

function buildWordsForLine(lineText: string, startSec: number, endSec: number, words?: SpotifeurWordPayload[] | null): { words: Word[]; estimated: boolean } {
  if (words && words.length > 0) {
    const mapped: Word[] = words.map((w, idx) => {
      const wStart = Math.max(startSec, w.timeMs / 1000);
      const nextW = words[idx + 1];
      const rawEnd = nextW ? nextW.timeMs / 1000 : endSec;
      const wEnd = Math.max(wStart + 0.05, rawEnd);
      const needsSpace = idx > 0 && w.startsNewWord !== false && !w.word.startsWith(' ');
      return {
        text: needsSpace ? ` ${w.word}` : w.word,
        startTime: wStart,
        endTime: wEnd,
      };
    });
    return { words: mapped, estimated: false };
  }

  const text = lineText || ' ';
  const dur = Math.max(0.2, endSec - startSec);
  return {
    words: [
      {
        text,
        startTime: startSec,
        endTime: startSec + dur,
      },
    ],
    estimated: true,
  };
}

function convertSpotifeurLyrics(payload: SpotifeurLyricsPayload | null, durationSec: number): Line[] {
  if (!payload) return NO_LYRIC_LINES;

  const synced = payload.synced ?? [];
  if (synced.length > 0) {
    const sorted = [...synced].sort((a, b) => a.timeMs - b.timeMs);
    return sorted.map((item, idx) => {
      const startTime = Math.max(0, item.timeMs / 1000);
      const next = sorted[idx + 1];
      const fallbackEnd = durationSec > startTime ? Math.min(durationSec, startTime + 6) : startTime + 4;
      const endTime = next ? Math.max(startTime + 0.25, next.timeMs / 1000) : Math.max(startTime + 0.5, fallbackEnd);
      const { words, estimated } = buildWordsForLine(item.line, startTime, endTime, item.words);
      return {
        id: `sp-${idx}-${item.timeMs}`,
        startTime,
        endTime,
        fullText: item.line,
        words,
        estimatedWordTiming: estimated,
        translation: item.translation?.trim() || undefined,
        romanization: item.romanization?.trim() || undefined,
      };
    });
  }

  const plain = (payload.plain ?? []).filter(l => l.trim().length > 0);
  if (plain.length > 0) {
    const step = durationSec > 0 ? Math.max(2, durationSec / plain.length) : 4;
    return plain.map((line, idx) => {
      const startTime = idx * step;
      const endTime = startTime + step;
      return {
        id: `sp-plain-${idx}`,
        startTime,
        endTime,
        fullText: line,
        words: [{ text: line, startTime, endTime }],
        estimatedWordTiming: true,
      };
    });
  }

  return NO_LYRIC_LINES;
}

function hexBrightness(hex: string | undefined): number {
  if (!hex || !hex.startsWith('#')) return 0;
  const clean = hex.slice(1);
  const full = clean.length === 3
    ? clean.split('').map(c => c + c).join('')
    : clean.slice(0, 6);
  if (full.length !== 6) return 0;
  const r = parseInt(full.slice(0, 2), 16);
  const g = parseInt(full.slice(2, 4), 16);
  const b = parseInt(full.slice(4, 6), 16);
  if (Number.isNaN(r) || Number.isNaN(g) || Number.isNaN(b)) return 0;
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255;
}

const SpotifeurLyricsBridgeApp: React.FC = () => {
  const [track, setTrack] = useState<SpotifeurTrackPayload | null>(null);
  const [lines, setLines] = useState<Line[]>(NO_LYRIC_LINES);
  const [rawLyrics, setRawLyrics] = useState<SpotifeurLyricsPayload | null>(null);
  const [mode, setMode] = useState<VisualizerMode>(DEFAULT_VISUALIZER_MODE);
  const [backgroundMode, setBackgroundMode] = useState<VisualizerBackgroundMode>(DEFAULT_VISUALIZER_BACKGROUND_MODE);
  const [isPlaying, setIsPlaying] = useState(false);
  const [isPaused, setIsPaused] = useState(false);
  const [currentLineIndex, setCurrentLineIndex] = useState(-1);
  const [showTranslation, setShowTranslation] = useState(true);
  const [showRomanization, setShowRomanization] = useState(true);
  const [lyricsFontScale, setLyricsFontScale] = useState(0.9);
  const [staticMode, setStaticMode] = useState(false);

  const linesRef = useRef<Line[]>(NO_LYRIC_LINES);
  const currentLineIndexRef = useRef(-1);
  const isPausedRef = useRef(false);
  const clockRef = useRef<SpotifeurClockState>({
    positionMs: 0,
    isPlaying: false,
    syncOffsetMs: 0,
    receivedAtMs: performance.now(),
  });

  const currentTime = useMotionValue(0);
  const audioPower = useMotionValue(0);
  const bass = useMotionValue(0);
  const lowMid = useMotionValue(0);
  const mid = useMotionValue(0);
  const vocal = useMotionValue(0);
  const treble = useMotionValue(0);
  const spectrum = useMotionValue(EMPTY_SPECTRUM);
  const audioBands = useMemo(() => ({
    bass,
    lowMid,
    mid,
    vocal,
    treble,
    spectrum,
  }), [bass, lowMid, mid, vocal, treble, spectrum]);

  useEffect(() => {
    linesRef.current = lines;
  }, [lines]);

  useEffect(() => {
    isPausedRef.current = isPaused;
  }, [isPaused]);

  const durationSec = useMemo(() => {
    const ms = track?.durationMs ?? 0;
    return Number.isFinite(ms) && ms > 0 ? ms / 1000 : 0;
  }, [track?.durationMs]);

  useEffect(() => {
    setLines(convertSpotifeurLyrics(rawLyrics, durationSec));
  }, [rawLyrics, durationSec]);

  const theme = useMemo<Theme>(() => {
    const p = track?.palette;
    if (!p) return DEFAULT_THEME;
    return {
      ...DEFAULT_THEME,
      backgroundColor: p.background || DEFAULT_THEME.backgroundColor,
      primaryColor: p.text || DEFAULT_THEME.primaryColor,
      accentColor: p.primary || DEFAULT_THEME.accentColor,
      secondaryColor: p.secondary || DEFAULT_THEME.secondaryColor,
    };
  }, [track?.palette]);

  const isDaylight = useMemo(() => {
    if (typeof track?.isDaylight === 'boolean') return track.isDaylight;
    return hexBrightness(theme.backgroundColor) > 0.6;
  }, [track?.isDaylight, theme.backgroundColor]);

  const backgroundConfig = useMemo(() => ({
    mode: backgroundMode,
    transparent: false,
    common: {
      useCoverColorBg: true,
    },
  }), [backgroundMode]);

  const subtitleContentMode = useMemo(() => {
    if (showTranslation && showRomanization) return 'both' as const;
    if (showTranslation) return 'translation' as const;
    if (showRomanization) return 'romanization' as const;
    return 'none' as const;
  }, [showTranslation, showRomanization]);

  // Smooth local RAF clock loop (zero per-frame React re-renders).
  useEffect(() => {
    let frameId = 0;

    const tick = () => {
      if (!isPausedRef.current) {
        const clk = clockRef.current;
        const elapsedMs = clk.isPlaying ? Math.max(0, performance.now() - clk.receivedAtMs) : 0;
        const lyricSec = Math.max(0, (clk.positionMs + clk.syncOffsetMs + elapsedMs) / 1000);
        currentTime.set(lyricSec);

        // Gentle breathing audio proxy so reactive shaders stay subtly alive without microphone/PCM overhead.
        if (clk.isPlaying) {
          const pulse = 0.25 + 0.15 * Math.sin(lyricSec * 2.1);
          audioPower.set(pulse * 90);
          bass.set(pulse * 0.45);
          mid.set(pulse * 0.35);
          vocal.set(pulse * 0.4);
          lowMid.set(pulse * 0.3);
          treble.set(pulse * 0.25);
        } else {
          audioPower.set(0);
          bass.set(0);
          lowMid.set(0);
          mid.set(0);
          vocal.set(0);
          treble.set(0);
        }

        const activeLines = linesRef.current;
        const nextIdx = activeLines.length > 0 ? findLatestActiveLineIndex(activeLines, lyricSec) : -1;
        if (nextIdx !== currentLineIndexRef.current) {
          currentLineIndexRef.current = nextIdx;
          setCurrentLineIndex(nextIdx);
        }
      }
      frameId = window.requestAnimationFrame(tick);
    };

    frameId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(frameId);
  }, [currentTime, audioPower, bass, lowMid, mid, vocal, treble]);

  // Register Android -> JS bridge API.
  useEffect(() => {
    window.__SPOTIFEUR_FOLIA__ = {
      setTrack(payload) {
        const parsed = parseJsonOrValue<SpotifeurTrackPayload>(payload);
        if (parsed) {
          setTrack(parsed);
        }
      },
      setLyrics(payload) {
        const parsed = parseJsonOrValue<SpotifeurLyricsPayload>(payload);
        setRawLyrics(parsed);
        if (parsed) {
          if (typeof parsed.showTranslation === 'boolean') setShowTranslation(parsed.showTranslation);
          if (typeof parsed.showRomanization === 'boolean') setShowRomanization(parsed.showRomanization);
        }
      },
      setClock(positionMs, playing, syncOffsetMs = 0) {
        const safePos = Number.isFinite(positionMs) ? positionMs : 0;
        const safeOffset = Number.isFinite(syncOffsetMs) ? syncOffsetMs : 0;
        clockRef.current = {
          positionMs: safePos,
          isPlaying: Boolean(playing),
          syncOffsetMs: safeOffset,
          receivedAtMs: performance.now(),
        };
        setIsPlaying(prev => (prev === Boolean(playing) ? prev : Boolean(playing)));
        currentTime.set(Math.max(0, (safePos + safeOffset) / 1000));
      },
      setMode(nextMode) {
        if (isBuiltinVisualizerMode(nextMode)) {
          setMode(nextMode);
        }
      },
      setBackgroundMode(nextBgMode) {
        if (isBuiltinVisualizerBackgroundMode(nextBgMode)) {
          setBackgroundMode(nextBgMode);
        }
      },
      setDisplayOptions(payload) {
        const parsed = parseJsonOrValue<{
          showTranslation?: boolean;
          showRomanization?: boolean;
          lyricsFontScale?: number;
          staticMode?: boolean;
        }>(payload);
        if (!parsed) return;
        if (typeof parsed.showTranslation === 'boolean') setShowTranslation(parsed.showTranslation);
        if (typeof parsed.showRomanization === 'boolean') setShowRomanization(parsed.showRomanization);
        if (typeof parsed.lyricsFontScale === 'number' && Number.isFinite(parsed.lyricsFontScale)) {
          setLyricsFontScale(Math.max(0.5, Math.min(2.0, parsed.lyricsFontScale)));
        }
        if (typeof parsed.staticMode === 'boolean') setStaticMode(parsed.staticMode);
      },
      setPaused(paused) {
        setIsPaused(Boolean(paused));
      },
    };

    try {
      window.SpotifeurBridge?.onReady?.();
    } catch {
      // Running outside Android WebView (e.g. local browser preview).
    }

    return () => {
      delete window.__SPOTIFEUR_FOLIA__;
    };
  }, [currentTime]);

  const handleLyricLineSeek = useCallback((lyricTimeSec: number) => {
    const targetMs = Math.max(0, Math.round(lyricTimeSec * 1000) - clockRef.current.syncOffsetMs);
    try {
      window.SpotifeurBridge?.onSeekTo?.(targetMs);
    } catch {
      // Ignore outside WebView.
    }
  }, []);

  const handleContainerClick = useCallback(() => {
    try {
      window.SpotifeurBridge?.onToggleChrome?.();
    } catch {
      // Ignore outside WebView.
    }
  }, []);

  return (
    <div
      className="h-screen w-screen overflow-hidden relative"
      style={{
        backgroundColor: theme.backgroundColor,
        color: theme.primaryColor,
      }}
      onClick={handleContainerClick}
    >
      <VisualizerRenderer
        mode={mode}
        animateStyleSwitch={true}
        currentTime={currentTime}
        duration={durationSec}
        currentLineIndex={currentLineIndex}
        lines={lines}
        theme={theme}
        subtitleTheme={theme}
        isDaylight={isDaylight}
        audioPower={audioPower}
        audioBands={audioBands}
        songTitle={track?.title}
        songArtist={track?.artist}
        songAlbum={track?.album}
        coverUrl={track?.coverUrl ?? null}
        showText={true}
        seed={track?.seed ?? track?.id ?? track?.title ?? 'spotifeur'}
        staticMode={staticMode}
        paused={isPaused || !isPlaying}
        visualizerOpacity={1}
        background={backgroundConfig}
        lyricsFontScale={lyricsFontScale}
        subtitleFontScale={1}
        subtitleOverlayOpacity={1}
        subtitleOverlayBackground={true}
        subtitleUpcomingLyricsBlur={true}
        showHarmonySubtitle={true}
        harmonySubtitleBackground={true}
        isPlayerChromeHidden={true}
        hideTranslationSubtitle={!showTranslation}
        showSubtitleTranslation={showTranslation}
        subtitleContentMode={subtitleContentMode}
        onLyricLineSeek={handleLyricLineSeek}
      />
    </div>
  );
};

export default SpotifeurLyricsBridgeApp;
