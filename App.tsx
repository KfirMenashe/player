import React, { useState, useEffect, useRef } from 'react';
import {
  StyleSheet,
  Text,
  View,
  TouchableOpacity,
  ActivityIndicator,
  Dimensions,
  Platform,
  StatusBar,
  TextInput,
  Keyboard,
  Image,
  PanResponder,
} from 'react-native';
import {
  createAudioPlayer,
  setAudioModeAsync,
  AudioPlayer,
} from 'expo-audio';
import * as Linking from 'expo-linking';
import Constants from 'expo-constants';
import { Ionicons } from '@expo/vector-icons';

// Logo asset
const logoImage = require('./assets/logo.png');

// ------------------------------------------------------------------
// Configuration
// ------------------------------------------------------------------
// Automatically detect the dev server IP so physical devices can reach
// the Studio backend running on the same machine.
function getApiBaseUrl(): string {
  if (!__DEV__) {
    return 'https://your-studio-domain.com'; // TODO: Replace with production URL
  }

  // In Expo Go, debuggerHost gives us "IP:PORT" of the Metro bundler.
  // We reuse the IP portion and point to the Studio dev server on port 9002.
  const debuggerHost = Constants.expoGoConfig?.debuggerHost;
  if (debuggerHost) {
    const ip = debuggerHost.split(':')[0];
    return `http://${ip}:9002`;
  }

  // Fallback for emulators / web
  return Platform.select({
    android: 'http://10.0.2.2:9002',
    default: 'http://localhost:9002',
  }) as string;
}

const API_BASE_URL = getApiBaseUrl();

// ------------------------------------------------------------------
// Types
// ------------------------------------------------------------------
type Snippet = {
  text: string;
  startTime: number;
  duration: number;
};

type EncounterData = {
  title: string;
  description: string;
  audioUrl: string;
  partner: number;
  duration: string;
  icon: string;
  image: string;
  snippets: Snippet[];
};

type AppState = 'waiting' | 'loading' | 'ready' | 'error';

// ------------------------------------------------------------------
// Theme
// ------------------------------------------------------------------
const COLORS = {
  bg: '#1a1025',
  surface: '#251636',
  surfaceLight: '#332147',
  primary: '#a855f7',
  primaryDark: '#7c3aed',
  primaryLight: '#c084fc',
  text: '#f3e8ff',
  textSecondary: '#a78bba',
  textMuted: '#6b5080',
  error: '#ef4444',
  white: '#ffffff',
  progressBg: '#3d2a54',
  progressTrack: '#a855f7',
};

// ------------------------------------------------------------------
// App Component
// ------------------------------------------------------------------
export default function App() {
  // URL / code state
  const [code, setCode] = useState<string | null>(null);

  // Data state
  const [encounterData, setEncounterData] = useState<EncounterData | null>(null);
  const [appState, setAppState] = useState<AppState>('waiting');
  const [errorMessage, setErrorMessage] = useState<string>('');

  // Manual code input
  const [manualCode, setManualCode] = useState('');

  // Full-screen mode (enters on play, can be exited independently)
  const [fullScreen, setFullScreen] = useState(false);

  // Audio player (created imperatively to avoid hook crash with null source)
  const playerRef = useRef<AudioPlayer | null>(null);
  const [status, setStatus] = useState({
    playing: false,
    isLoaded: false,
    isBuffering: false,
    currentTime: 0,
    duration: 0,
  });

  // Optimistic playing state to avoid lag from polling
  const [optimisticPlaying, setOptimisticPlaying] = useState<boolean | null>(null);
  const isPlaying = optimisticPlaying ?? status.playing;

  // Sync optimistic state back to actual status once it catches up
  useEffect(() => {
    if (optimisticPlaying !== null && status.playing === optimisticPlaying) {
      setOptimisticPlaying(null);
    }
  }, [status.playing, optimisticPlaying]);

  // Poll player status
  useEffect(() => {
    const interval = setInterval(() => {
      const p = playerRef.current;
      if (p) {
        setStatus({
          playing: p.playing ?? false,
          isLoaded: p.isLoaded ?? false,
          isBuffering: p.isBuffering ?? false,
          currentTime: p.currentTime ?? 0,
          duration: p.duration ?? 0,
        });
      }
    }, 250);
    return () => clearInterval(interval);
  }, []);

  // ------------------------------------------------------------------
  // Configure audio mode on mount
  // ------------------------------------------------------------------
  useEffect(() => {
    setAudioModeAsync({
      playsInSilentMode: true,
      shouldPlayInBackground: true,
    });
  }, []);

  // ------------------------------------------------------------------
  // 1. Parse URL to extract "code" parameter
  // ------------------------------------------------------------------
  const url = Linking.useURL();

  useEffect(() => {
    if (url) {
      const parsed = Linking.parse(url);
      const codeParam = parsed.queryParams?.code;
      if (typeof codeParam === 'string' && codeParam.length > 0) {
        setCode(codeParam);
      }
    }
  }, [url]);

  // ------------------------------------------------------------------
  // 2. Fetch encounter data from studio API
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!code) return;

    let cancelled = false;

    const fetchEncounter = async () => {
      setAppState('loading');
      setErrorMessage('');

      try {
        const response = await fetch(`${API_BASE_URL}/api/play?code=${encodeURIComponent(code)}`);
        const data = await response.json();

        if (cancelled) return;

        if (!response.ok) {
          throw new Error(data.error || `Server error (${response.status})`);
        }

        setEncounterData(data);
        setAppState('ready');
      } catch (err: any) {
        if (cancelled) return;
        setErrorMessage(err.message || 'Failed to load encounter');
        setAppState('error');
      }
    };

    fetchEncounter();

    return () => {
      cancelled = true;
    };
  }, [code]);

  // ------------------------------------------------------------------
  // 3. Load audio when encounter data is available
  // ------------------------------------------------------------------
  useEffect(() => {
    if (!encounterData?.audioUrl) return;

    // Clean up previous player
    if (playerRef.current) {
      playerRef.current.remove();
      playerRef.current = null;
    }

    const newPlayer = createAudioPlayer(encounterData.audioUrl);
    playerRef.current = newPlayer;

    return () => {
      newPlayer.remove();
      if (playerRef.current === newPlayer) {
        playerRef.current = null;
      }
    };
  }, [encounterData?.audioUrl]);

  // ------------------------------------------------------------------
  // Playback controls
  // ------------------------------------------------------------------
  const togglePlayPause = () => {
    const p = playerRef.current;
    if (!p || !status.isLoaded) return;

    if (isPlaying) {
      p.pause();
      setOptimisticPlaying(false);
    } else {
      // If playback finished, restart from beginning
      if (status.currentTime >= status.duration && status.duration > 0) {
        p.seekTo(0);
      }
      p.play();
      setOptimisticPlaying(true);
      setFullScreen(true);
    }
  };

  const seekBackward = async () => {
    const p = playerRef.current;
    if (!p || !status.isLoaded) return;
    const newPos = Math.max(0, status.currentTime - 15);
    await p.seekTo(newPos);
  };

  const seekForward = async () => {
    const p = playerRef.current;
    if (!p || !status.isLoaded) return;
    const newPos = Math.min(status.duration, status.currentTime + 15);
    await p.seekTo(newPos);
  };

  const seekToPosition = async (fraction: number) => {
    const p = playerRef.current;
    if (!p || !status.isLoaded || status.duration === 0) return;
    const newPos = Math.round(fraction * status.duration);
    await p.seekTo(newPos);
  };

  // Keep a ref to seekToPosition so PanResponder closure always has latest
  const seekToPositionRef = useRef(seekToPosition);
  seekToPositionRef.current = seekToPosition;

  // Sorted snippet start times for marker navigation
  const snippetTimes = (encounterData?.snippets || [])
    .map((s) => s.startTime)
    .sort((a, b) => a - b);

  const jumpToPrevSnippet = async () => {
    const p = playerRef.current;
    if (!p || !status.isLoaded || snippetTimes.length === 0) return;
    const cur = status.currentTime;
    // Find the last snippet that starts before current position (with 1.5s tolerance)
    let target = snippetTimes[0];
    for (let i = snippetTimes.length - 1; i >= 0; i--) {
      if (snippetTimes[i] < cur - 1.5) {
        target = snippetTimes[i];
        break;
      }
    }
    await p.seekTo(target);
    setSeekOverride(status.duration > 0 ? target / status.duration : 0);
  };

  const jumpToNextSnippet = async () => {
    const p = playerRef.current;
    if (!p || !status.isLoaded || snippetTimes.length === 0) return;
    const cur = status.currentTime;
    // Find the first snippet that starts after current position
    let target = snippetTimes[snippetTimes.length - 1];
    for (let i = 0; i < snippetTimes.length; i++) {
      if (snippetTimes[i] > cur + 0.5) {
        target = snippetTimes[i];
        break;
      }
    }
    await p.seekTo(target);
    setSeekOverride(status.duration > 0 ? target / status.duration : 0);
  };

  // ------------------------------------------------------------------
  // Helpers
  // ------------------------------------------------------------------
  const formatTime = (seconds: number): string => {
    if (isNaN(seconds) || seconds < 0) return '0:00';
    const totalSeconds = Math.floor(seconds);
    const mins = Math.floor(totalSeconds / 60);
    const secs = totalSeconds % 60;
    return `${mins}:${secs.toString().padStart(2, '0')}`;
  };

  const progress = status.duration > 0 ? status.currentTime / status.duration : 0;

  // ------------------------------------------------------------------
  // Scrubbing (drag on timeline)
  // ------------------------------------------------------------------
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [scrubFraction, setScrubFraction] = useState(0);
  const progressBarWidth = useRef(0);
  const startFractionRef = useRef(0);
  const progressRef = useRef(progress);
  progressRef.current = progress;

  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: () => true,
      onPanResponderGrant: () => {
        startFractionRef.current = progressRef.current;
        setScrubFraction(progressRef.current);
        setIsScrubbing(true);
      },
      onPanResponderMove: (_evt, gestureState) => {
        const barW = progressBarWidth.current || 1;
        const frac = clamp01(startFractionRef.current + gestureState.dx / barW);
        setScrubFraction(frac);
      },
      onPanResponderRelease: (_evt, gestureState) => {
        const barW = progressBarWidth.current || 1;
        const dragDist = Math.abs(gestureState.dx);

        let frac: number;
        if (dragDist < 5) {
          const tapX = _evt.nativeEvent.locationX;
          frac = clamp01(tapX / barW);
        } else {
          frac = clamp01(startFractionRef.current + gestureState.dx / barW);
        }

        seekToPositionRef.current(frac);
        setScrubFraction(frac);
        setIsScrubbing(false);
      },
      onPanResponderTerminate: () => {
        setIsScrubbing(false);
      },
    })
  ).current;

  // After seeking (scrub or tap), temporarily override the displayed
  // progress so the thumb doesn't snap back while polling catches up.
  const [seekOverride, setSeekOverride] = useState<number | null>(null);

  const origSeekToPosition = seekToPosition;
  const wrappedSeekToPosition = async (fraction: number) => {
    setSeekOverride(fraction);
    await origSeekToPosition(fraction);
  };
  seekToPositionRef.current = wrappedSeekToPosition;

  // Clear the override once actual progress is close enough
  useEffect(() => {
    if (seekOverride !== null && Math.abs(progress - seekOverride) < 0.02) {
      setSeekOverride(null);
    }
  }, [progress, seekOverride]);

  const displayProgress = isScrubbing
    ? scrubFraction
    : seekOverride !== null
      ? seekOverride
      : progress;
  const displayTime = isScrubbing
    ? scrubFraction * status.duration
    : seekOverride !== null
      ? seekOverride * status.duration
      : status.currentTime;

  const handleManualSubmit = () => {
    const trimmed = manualCode.trim();
    if (trimmed.length > 0) {
      Keyboard.dismiss();
      setCode(trimmed);
    }
  };

  // ------------------------------------------------------------------
  // Render: Waiting for code
  // ------------------------------------------------------------------
  if (appState === 'waiting' && !code) {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <View style={styles.centeredContent}>
          {/* Cropped logo: only the woman silhouette (left portion) */}
          <View style={styles.logoIconCrop}>
            <Image source={logoImage} style={styles.logoIconImage} resizeMode="contain" />
          </View>
          <Text style={styles.waitingTitle}>Lehisha Player</Text>
          <Text style={styles.waitingSubtitle}>
            Enter a play code or open a link to begin listening
          </Text>

          {/* Manual code input */}
          <View style={styles.manualInputContainer}>
            <View style={styles.inputRow}>
              <TextInput
                style={styles.codeInput}
                placeholder="Enter code (e.g. abc123_1)"
                placeholderTextColor={COLORS.textMuted}
                value={manualCode}
                onChangeText={setManualCode}
                onSubmitEditing={handleManualSubmit}
                returnKeyType="go"
                autoCapitalize="none"
                autoCorrect={false}
              />
              <TouchableOpacity
                style={[
                  styles.goButton,
                  manualCode.trim().length === 0 && styles.goButtonDisabled,
                ]}
                onPress={handleManualSubmit}
                disabled={manualCode.trim().length === 0}
              >
                <Ionicons name="arrow-forward" size={20} color={COLORS.white} />
              </TouchableOpacity>
            </View>
          </View>

          <View style={styles.dividerRow}>
            <View style={styles.dividerLine} />
            <Text style={styles.dividerText}>or open via link</Text>
            <View style={styles.dividerLine} />
          </View>

          <View style={styles.codeInputHint}>
            <Ionicons name="link-outline" size={18} color={COLORS.textMuted} />
            <Text style={styles.hintText}>lehisha-player://?code=...</Text>
          </View>
        </View>
      </View>
    );
  }

  // ------------------------------------------------------------------
  // Render: Loading
  // ------------------------------------------------------------------
  if (appState === 'loading') {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <View style={styles.centeredContent}>
          <ActivityIndicator size="large" color={COLORS.primary} />
          <Text style={styles.loadingText}>Loading encounter...</Text>
        </View>
      </View>
    );
  }

  // ------------------------------------------------------------------
  // Render: Error
  // ------------------------------------------------------------------
  if (appState === 'error') {
    return (
      <View style={styles.container}>
        <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />
        <View style={styles.centeredContent}>
          <View style={styles.errorIconContainer}>
            <Ionicons name="alert-circle" size={64} color={COLORS.error} />
          </View>
          <Text style={styles.errorTitle}>Something went wrong</Text>
          <Text style={styles.errorMessage}>{errorMessage}</Text>
          <TouchableOpacity
            style={styles.retryButton}
            onPress={() => {
              if (code) {
                setAppState('loading');
                setEncounterData(null);
                // Re-trigger fetch by briefly clearing and setting code
                const prevCode = code;
                setCode(null);
                setTimeout(() => setCode(prevCode), 100);
              }
            }}
          >
            <Ionicons name="refresh" size={20} color={COLORS.white} />
            <Text style={styles.retryButtonText}>Try Again</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  // ------------------------------------------------------------------
  // Render: Player (single view, full-screen mode when playing)
  // ------------------------------------------------------------------
  return (
    <View style={fullScreen ? styles.playingContainer : styles.container}>
      <StatusBar barStyle="light-content" backgroundColor={COLORS.bg} />

      {/* --- Normal layout --- */}
      {!fullScreen && (
        <>
          {/* Header */}
          <View style={styles.header}>
            <Text style={styles.headerLabel}>Now Playing</Text>
            <Text style={styles.headerPartner}>
              Partner {encounterData?.partner}
            </Text>
          </View>

          {/* Artwork / Icon area */}
          <View style={styles.artworkContainer}>
            <View style={styles.artworkCircle}>
              <View style={styles.artworkIconCrop}>
                <Image source={logoImage} style={styles.artworkIconImage} resizeMode="contain" />
              </View>
            </View>
          </View>

          {/* Track Info */}
          <View style={styles.trackInfo}>
            <Text style={styles.trackTitle} numberOfLines={2}>
              {encounterData?.title}
            </Text>
            <Text style={styles.trackDescription} numberOfLines={2}>
              {encounterData?.description}
            </Text>
          </View>
        </>
      )}

      {/* --- Full-screen layout --- */}
      {fullScreen && (
        <>
          {/* Close button to exit full-screen */}
          <TouchableOpacity
            style={styles.closeFullScreenButton}
            onPress={() => setFullScreen(false)}
          >
            <Ionicons name="chevron-down" size={28} color={COLORS.textSecondary} />
          </TouchableOpacity>

          <Text style={styles.playingTitle} numberOfLines={1}>
            {encounterData?.title}
          </Text>

          {/* Big play/pause button */}
          <TouchableOpacity
            style={styles.pauseButtonLarge}
            activeOpacity={0.8}
            onPress={togglePlayPause}
          >
            {status.isBuffering ? (
              <ActivityIndicator size="large" color={COLORS.white} />
            ) : (
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={80}
                color={COLORS.white}
                style={!isPlaying ? { marginLeft: 8 } : undefined}
              />
            )}
          </TouchableOpacity>
        </>
      )}

      {/* --- Shared: Progress Bar (tap + drag to scrub) --- */}
      <View style={fullScreen ? styles.playingProgressContainer : styles.progressContainer}>
        <View
          style={styles.progressBarTouchable}
          onLayout={(e) => {
            progressBarWidth.current = e.nativeEvent.layout.width;
          }}
          {...panResponder.panHandlers}
        >
          <View style={styles.progressBarBg}>
            <View
              style={[
                styles.progressBarFill,
                { width: `${displayProgress * 100}%` },
              ]}
            />
            {/* Voice snippet markers */}
            {status.duration > 0 && snippetTimes.map((t, i) => (
              <View
                key={i}
                style={[
                  styles.snippetMarker,
                  {
                    left: 0,
                    transform: [
                      { translateX: (t / status.duration) * (progressBarWidth.current || 0) - 3 },
                    ],
                  },
                ]}
              />
            ))}
            <View
              style={[
                isScrubbing ? styles.progressThumbActive : styles.progressThumb,
                {
                  left: 0,
                  transform: [
                    { translateX: displayProgress * (progressBarWidth.current || 0) - (isScrubbing ? 11 : 7) },
                  ],
                },
              ]}
            />
          </View>
        </View>
        <View style={styles.timeRow}>
          <Text style={styles.timeText}>{formatTime(displayTime)}</Text>
          <Text style={styles.timeText}>{formatTime(status.duration)}</Text>
        </View>
      </View>

      {/* --- Shared: Seek Controls --- */}
      <View style={fullScreen ? styles.fullScreenControls : styles.controlsContainer}>
        {/* Jump to previous snippet */}
        {snippetTimes.length > 0 && (
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={jumpToPrevSnippet}
            disabled={!status.isLoaded}
          >
            <Ionicons
              name="play-skip-back"
              size={26}
              color={status.isLoaded ? COLORS.text : COLORS.textMuted}
            />
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={seekBackward}
          disabled={!status.isLoaded}
        >
          <Ionicons
            name="play-back"
            size={28}
            color={status.isLoaded ? COLORS.text : COLORS.textMuted}
          />
          <Text style={[styles.seekLabel, !status.isLoaded && styles.seekLabelDisabled]}>15s</Text>
        </TouchableOpacity>

        {/* Small play/pause button only in normal view */}
        {!fullScreen && (
          <TouchableOpacity
            style={[
              styles.playButton,
              !status.isLoaded && styles.playButtonDisabled,
            ]}
            onPress={togglePlayPause}
            disabled={!status.isLoaded}
          >
            {status.isBuffering ? (
              <ActivityIndicator size="small" color={COLORS.white} />
            ) : (
              <Ionicons
                name={isPlaying ? 'pause' : 'play'}
                size={36}
                color={COLORS.white}
                style={!isPlaying ? { marginLeft: 4 } : undefined}
              />
            )}
          </TouchableOpacity>
        )}

        <TouchableOpacity
          style={styles.secondaryButton}
          onPress={seekForward}
          disabled={!status.isLoaded}
        >
          <Ionicons
            name="play-forward"
            size={28}
            color={status.isLoaded ? COLORS.text : COLORS.textMuted}
          />
          <Text style={[styles.seekLabel, !status.isLoaded && styles.seekLabelDisabled]}>15s</Text>
        </TouchableOpacity>

        {/* Jump to next snippet */}
        {snippetTimes.length > 0 && (
          <TouchableOpacity
            style={styles.secondaryButton}
            onPress={jumpToNextSnippet}
            disabled={!status.isLoaded}
          >
            <Ionicons
              name="play-skip-forward"
              size={26}
              color={status.isLoaded ? COLORS.text : COLORS.textMuted}
            />
          </TouchableOpacity>
        )}
      </View>


    </View>
  );
}

// ------------------------------------------------------------------
// Styles
// ------------------------------------------------------------------
const { width } = Dimensions.get('window');

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight ?? 40 : 60,
    paddingHorizontal: 32,
  },

  // -- Centered states (waiting, loading, error) --
  centeredContent: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    paddingBottom: 80,
  },
  logoIconCrop: {
    width: 100,
    height: 120,
    overflow: 'hidden',
    alignItems: 'flex-start',
  },
  logoIconImage: {
    width: 280,
    height: 120,
    marginLeft: -5,
  },
  waitingTitle: {
    fontSize: 28,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 12,
  },
  waitingSubtitle: {
    fontSize: 16,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 12,
    lineHeight: 24,
    paddingHorizontal: 20,
  },
  manualInputContainer: {
    width: '100%',
    marginTop: 32,
    paddingHorizontal: 4,
  },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 10,
  },
  codeInput: {
    flex: 1,
    height: 50,
    backgroundColor: COLORS.surface,
    borderRadius: 14,
    paddingHorizontal: 18,
    fontSize: 16,
    color: COLORS.text,
    borderWidth: 1,
    borderColor: COLORS.surfaceLight,
  },
  goButton: {
    width: 50,
    height: 50,
    borderRadius: 14,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
  },
  goButtonDisabled: {
    backgroundColor: COLORS.surfaceLight,
  },
  dividerRow: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 24,
    marginBottom: 4,
    gap: 12,
    paddingHorizontal: 4,
  },
  dividerLine: {
    flex: 1,
    height: 1,
    backgroundColor: COLORS.surfaceLight,
  },
  dividerText: {
    fontSize: 12,
    color: COLORS.textMuted,
  },
  codeInputHint: {
    flexDirection: 'row',
    alignItems: 'center',
    marginTop: 16,
    backgroundColor: COLORS.surface,
    paddingHorizontal: 16,
    paddingVertical: 10,
    borderRadius: 12,
    gap: 8,
  },
  hintText: {
    fontSize: 13,
    color: COLORS.textMuted,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
  },
  loadingText: {
    fontSize: 16,
    color: COLORS.textSecondary,
    marginTop: 16,
  },

  // -- Error --
  errorIconContainer: {
    marginBottom: 8,
  },
  errorTitle: {
    fontSize: 22,
    fontWeight: '700',
    color: COLORS.text,
    marginTop: 8,
  },
  errorMessage: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
    paddingHorizontal: 20,
  },
  retryButton: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    marginTop: 28,
    backgroundColor: COLORS.primaryDark,
    paddingHorizontal: 24,
    paddingVertical: 12,
    borderRadius: 24,
  },
  retryButtonText: {
    fontSize: 16,
    fontWeight: '600',
    color: COLORS.white,
  },

  // -- Header --
  header: {
    alignItems: 'center',
    marginTop: 16,
  },
  headerLabel: {
    fontSize: 13,
    fontWeight: '600',
    color: COLORS.textMuted,
    textTransform: 'uppercase',
    letterSpacing: 1.5,
  },
  headerPartner: {
    fontSize: 14,
    color: COLORS.primaryLight,
    marginTop: 4,
    fontWeight: '500',
  },

  // -- Artwork --
  artworkContainer: {
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 32,
    marginBottom: 28,
  },
  artworkCircle: {
    width: width * 0.42,
    height: width * 0.42,
    borderRadius: width * 0.21,
    backgroundColor: COLORS.surface,
    alignItems: 'center',
    justifyContent: 'center',
    borderWidth: 2,
    borderColor: COLORS.surfaceLight,
    overflow: 'hidden',
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.3,
        shadowRadius: 20,
      },
      android: {
        elevation: 12,
      },
    }),
  },
  artworkIconCrop: {
    width: width * 0.22,
    height: width * 0.27,
    overflow: 'hidden',
    alignItems: 'flex-start',
    marginTop: width * 0.02,
  },
  artworkIconImage: {
    width: width * 0.62,
    height: width * 0.27,
    marginLeft: -width * 0.01,
  },

  // -- Track Info --
  trackInfo: {
    alignItems: 'center',
    paddingHorizontal: 8,
    marginBottom: 32,
  },
  trackTitle: {
    fontSize: 24,
    fontWeight: '700',
    color: COLORS.text,
    textAlign: 'center',
    lineHeight: 32,
  },
  trackDescription: {
    fontSize: 14,
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginTop: 8,
    lineHeight: 20,
  },

  // -- Progress --
  progressContainer: {
    marginBottom: 32,
  },
  progressBarTouchable: {
    paddingVertical: 16,
    justifyContent: 'center' as const,
  },
  progressBarBg: {
    height: 4,
    backgroundColor: COLORS.progressBg,
    borderRadius: 2,
    overflow: 'visible',
    position: 'relative',
  },
  progressBarFill: {
    height: '100%',
    backgroundColor: COLORS.progressTrack,
    borderRadius: 2,
  },
  snippetMarker: {
    position: 'absolute',
    top: -4,
    width: 6,
    height: 12,
    borderRadius: 3,
    backgroundColor: COLORS.primaryLight,
    opacity: 0.7,
  },
  progressThumb: {
    position: 'absolute',
    top: -5,
    width: 14,
    height: 14,
    borderRadius: 7,
    backgroundColor: COLORS.primary,
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.4,
        shadowRadius: 4,
      },
      android: {
        elevation: 4,
      },
    }),
  },
  progressThumbActive: {
    position: 'absolute',
    top: -9,
    width: 22,
    height: 22,
    borderRadius: 11,
    backgroundColor: COLORS.primaryLight,
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 2 },
        shadowOpacity: 0.6,
        shadowRadius: 6,
      },
      android: {
        elevation: 6,
      },
    }),
  },
  timeRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginTop: 8,
  },
  timeText: {
    fontSize: 12,
    color: COLORS.textMuted,
    fontFamily: Platform.OS === 'ios' ? 'Menlo' : 'monospace',
    fontVariant: ['tabular-nums'],
  },

  // -- Controls --
  controlsContainer: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 16,
  },
  secondaryButton: {
    alignItems: 'center',
    justifyContent: 'center',
    width: 44,
    height: 56,
  },
  seekLabel: {
    fontSize: 10,
    color: COLORS.textSecondary,
    marginTop: 2,
    fontWeight: '600',
  },
  seekLabelDisabled: {
    color: COLORS.textMuted,
  },
  playButton: {
    width: 72,
    height: 72,
    borderRadius: 36,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 4 },
        shadowOpacity: 0.5,
        shadowRadius: 12,
      },
      android: {
        elevation: 8,
      },
    }),
  },
  playButtonDisabled: {
    backgroundColor: COLORS.surfaceLight,
  },

  // -- Full-screen playing state --
  playingContainer: {
    flex: 1,
    backgroundColor: COLORS.bg,
    paddingTop: Platform.OS === 'android' ? StatusBar.currentHeight ?? 40 : 60,
    paddingHorizontal: 32,
    alignItems: 'center',
    justifyContent: 'center',
  },
  closeFullScreenButton: {
    position: 'absolute',
    top: Platform.OS === 'android' ? (StatusBar.currentHeight ?? 40) + 8 : 56,
    left: 24,
    width: 44,
    height: 44,
    borderRadius: 22,
    backgroundColor: COLORS.surfaceLight,
    alignItems: 'center',
    justifyContent: 'center',
  },
  playingTitle: {
    fontSize: 18,
    fontWeight: '600',
    color: COLORS.textSecondary,
    textAlign: 'center',
    marginBottom: 48,
  },
  pauseButtonLarge: {
    width: width * 0.45,
    height: width * 0.45,
    borderRadius: width * 0.225,
    backgroundColor: COLORS.primary,
    alignItems: 'center',
    justifyContent: 'center',
    ...Platform.select({
      ios: {
        shadowColor: COLORS.primary,
        shadowOffset: { width: 0, height: 8 },
        shadowOpacity: 0.5,
        shadowRadius: 24,
      },
      android: {
        elevation: 16,
      },
    }),
  },
  fullScreenControls: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 28,
    marginTop: 28,
  },
  playingProgressContainer: {
    width: '100%',
    marginTop: 48,
  },
  playingHint: {
    fontSize: 13,
    color: COLORS.textMuted,
    marginTop: 32,
  },

  // -- Audio loading --
  audioLoadingRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    gap: 8,
    marginTop: 24,
  },
  audioLoadingText: {
    fontSize: 13,
    color: COLORS.primaryLight,
  },
});
