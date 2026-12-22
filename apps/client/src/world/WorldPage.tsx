import { Canvas, useFrame } from '@react-three/fiber';
import { Physics } from '@react-three/rapier';
import { Suspense, use, useCallback, useEffect, useRef, useState } from 'react';
import { Link, Navigate, useNavigate, useSearchParams } from 'react-router';
import { Button } from '../components/Button';
import { buttonClass } from '../components/button-class';
import { Alert, Spinner } from '../components/Feedback';
import { Icon } from '../components/Icon';
import { SettingsForm } from '../features/settings/SettingsForm';
import { useT } from '../i18n';
import { useAuthStore } from '../stores/auth';
import { useEffectiveSettings } from '../stores/settings';
import { audio } from './audio/engine';
import { FacilitySound } from './audio/FacilitySound';
import { graph } from './audio/graph';
import { AdaptiveResolution, CinematicCamera } from './cinematic';
import { FrameCap } from './FrameCap';
import { LOBBY_SHOTS } from './shots';
import { PostFX } from './effects/PostFX';
import { loadDisplayFont } from './facility/paint';
import { Facility } from './facility/Facility';
import { useGameStore, worldFx } from './game-store';
import { useTargetStore } from './hand-stores';
import { CarriedThings, Interactor, RaisedRadio, Torches } from './Hands';
import { ComputerScreen } from './hud/ComputerScreen';
import { DocumentOverlay } from './hud/DocumentOverlay';
import { Captions, GameHud, Subtitles } from './hud/GameHud';
import { KeypadPanel } from './hud/KeypadPanel';
import { PlayerVolumes } from './hud/PlayerVolume';
import { RelayPanel } from './hud/RelayPanel';
import { ResultsScreen } from './hud/ResultsScreen';
import { ChatBox, ConnectionBanner, PlayerList, VoiceControls } from './hud/RoomHud';
import { RoomLobby } from './hud/RoomLobby';
import { RoomStatusOverlay } from './hud/RoomStatusOverlay';
import { usePressedKeys, webglSupport } from './input';
import { roomConnection, useRoomStore } from './net/room-store';
import { resetTorch, useTorchStore } from './net/torch-store';
import { voice } from './net/voice';
import { Player } from './Player';
import { createPlayerSnapshot } from './player-state';
import { qualityPreset } from './quality';
import { NetworkSync, OwnWorker, RemotePlayers } from './RemotePlayers';
import { GAME_FOV, RENDERER } from './renderer';
import { myStamina } from './stamina';

/** `ui`: the pointer was released on purpose for the player list, a panel or a result. */
type Mode = 'intro' | 'playing' | 'paused' | 'ui';

const fontReady = loadDisplayFont();

/** Fires once, after the first frame with the physics world and scene in place. */
function ReadySignal({ onReady }: { onReady: () => void }) {
  use(fontReady);
  const fired = useRef(false);
  useFrame(() => {
    if (fired.current) return;
    fired.current = true;
    onReady();
  });
  return null;
}

function ControlsHint() {
  const t = useT();
  const rows: [string, string][] = [
    ['W A S D', t('world.controls.move')],
    ['Shift', t('world.controls.sprint')],
    ['Space', t('world.controls.jump')],
    ['E', t('world.controls.use')],
    ['F', t('world.controls.torch')],
    ['G', t('world.controls.drop')],
    ['R', t('world.controls.radio')],
    ['Tab', t('world.controls.players')],
    ['Esc', t('world.controls.pause')],
  ];
  return (
    <dl className="world-controls">
      {rows.map(([key, action]) => (
        <div key={action}>
          <dt>
            <kbd>{key}</kbd>
          </dt>
          <dd>{action}</dd>
        </div>
      ))}
    </dl>
  );
}

/** The game always runs in a room: the server owns the round. */
export function WorldPage() {
  const [params] = useSearchParams();
  const verified = useAuthStore((s) => s.user?.emailVerified ?? false);
  const code = params.get('room')?.toUpperCase();
  if (!code || !verified) return <Navigate to="/online" replace />;
  return <Round key={code} code={code} />;
}

function Round({ code }: { code: string }) {
  const t = useT();
  const navigate = useNavigate();
  const settings = useEffectiveSettings();
  const preset = qualityPreset(settings.graphicsQuality);
  const [supported] = useState(() => webglSupport() !== 'none');
  const [ready, setReady] = useState(false);
  const [mode, setMode] = useState<Mode>('intro');
  const [showSettings, setShowSettings] = useState(false);
  const [lockError, setLockError] = useState(false);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const snapshot = useRef(createPlayerSnapshot());
  const netStatus = useRoomStore((s) => s.status);
  const phase = useGameStore((s) => s.view.phase);
  const practice = useGameStore((s) => s.view.practice);
  const amHost = useRoomStore((s) =>
    s.players.some((p) => p.sessionId === s.sessionId && p.isHost),
  );
  const panel = useGameStore((s) => s.panel);
  const atComputer = useGameStore((s) => s.screen !== null);
  const [showPlayers, setShowPlayers] = useState(false);
  /** Set right before we release the pointer ourselves, so it doesn't open the pause menu. */
  const releasing = useRef(false);

  const joined =
    netStatus === 'connected' || netStatus === 'reconnected' || netStatus === 'reconnecting';
  const inRound = joined && phase === 'playing';
  /** At the relay board, the code lock or the computer: the mouse is free, the round goes on. */
  const working = inRound && (panel !== null || atComputer);
  const active = mode === 'playing' && inRound && !working;
  const keys = usePressedKeys(active);

  // Join (or restore after a reload) the room in the URL; leave when the page closes.
  useEffect(() => {
    roomConnection.enter(code);
    return () => {
      voice.leave();
      roomConnection.exit();
    };
  }, [code]);

  useEffect(() => {
    voice.configure({ openMic: settings.voiceOpenMic });
    graph.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
      voice: settings.voiceVolume,
    });
    audio.setSpeechVolume((settings.masterVolume / 100) * (settings.sfxVolume / 100));
  }, [
    settings.voiceOpenMic,
    settings.masterVolume,
    settings.voiceVolume,
    settings.musicVolume,
    settings.sfxVolume,
  ]);

  // Any click in the lobby is enough for the browser to allow sound.
  useEffect(() => {
    const unlock = () => audio.unlock();
    window.addEventListener('pointerdown', unlock);
    return () => window.removeEventListener('pointerdown', unlock);
  }, []);

  /** Gives the mouse back without opening the pause menu. */
  const releaseMouse = useCallback(() => {
    if (document.pointerLockElement) {
      releasing.current = true;
      document.exitPointerLock();
    } else {
      setMode('ui');
    }
  }, []);
  const openPlayers = useCallback(() => {
    setShowPlayers(true);
    releaseMouse();
  }, [releaseMouse]);

  const requestLock = useCallback(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    setLockError(false);
    try {
      // Browsers refuse a re-lock right after Esc; the user can simply click again.
      const result = canvas.requestPointerLock() as unknown as Promise<void> | undefined;
      void result?.catch(() => setLockError(true));
    } catch {
      setLockError(true);
    }
  }, []);

  useEffect(() => {
    const onChange = () => {
      const locked =
        document.pointerLockElement === canvasRef.current && canvasRef.current !== null;
      if (locked) {
        setMode('playing');
        setShowSettings(false);
        setShowPlayers(false);
      } else if (releasing.current) {
        releasing.current = false;
        setMode('ui');
      } else {
        // Esc (or losing focus) releases the pointer: open the pause menu.
        setMode((current) => (current === 'playing' ? 'paused' : current));
      }
    };
    const onError = () => setLockError(true);
    document.addEventListener('pointerlockchange', onChange);
    document.addEventListener('pointerlockerror', onError);
    return () => {
      document.removeEventListener('pointerlockchange', onChange);
      document.removeEventListener('pointerlockerror', onError);
      if (document.pointerLockElement) document.exitPointerLock();
    };
  }, []);

  // A round begins: everyone who hasn't captured the mouse is asked to click once.
  // A round ends: give the mouse back for the result screen.
  const [seenPhase, setSeenPhase] = useState(phase);
  if (seenPhase !== phase) {
    setSeenPhase(phase);
    setShowPlayers(false);
    setShowSettings(false);
    setMode(phase !== 'playing' ? 'ui' : document.pointerLockElement ? 'playing' : 'intro');
  }
  useEffect(() => {
    if (phase === 'playing') resetTorch();
    else if (document.pointerLockElement) {
      releasing.current = true;
      document.exitPointerLock();
    }
  }, [phase]);

  // Development builds let the browser tests look around and read what is under the crosshair.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    const target = window as unknown as Record<string, unknown>;
    target.__deadairGame = {
      position: () => snapshot.current.center.toArray(),
      look: (yaw: number, pitch: number) => Object.assign(snapshot.current, { yaw, pitch }),
      view: () => useGameStore.getState().view,
      document: () => useGameStore.getState().document,
      screen: () => useGameStore.getState().screen,
      speech: () => useGameStore.getState().speech,
      gauge: () => worldFx.gauge,
      stamina: () => ({ ...myStamina }),
      flashlight: () => useTorchStore.getState(),
      target: () => useTargetStore.getState().target?.id ?? null,
      setRoundSeconds: (seconds: number) => roomConnection.setRoundSeconds(seconds),
    };
    return () => void delete target.__deadairGame;
  }, []);

  const onReady = useCallback(() => setReady(true), []);
  // Full speed only while playing; menus over the scene save power and heat.
  const frameCap = ready && mode === 'paused' ? 10 : phase === 'playing' ? null : 60;

  const closePlayers = useCallback(() => {
    setShowPlayers(false);
    if (useGameStore.getState().view.phase === 'playing') requestLock();
  }, [requestLock]);

  // Something to work on opened in front of the player, or closed again, by them or by the server.
  useEffect(() => {
    if (!working) return;
    if (document.pointerLockElement) {
      releasing.current = true;
      document.exitPointerLock();
    }
    return () => {
      if (useGameStore.getState().view.phase === 'playing') requestLock();
    };
  }, [working, requestLock]);
  const stopWorking = useCallback(() => {
    if (useGameStore.getState().screen) roomConnection.useComputer({ action: 'leave' });
    useGameStore.setState({ panel: null });
  }, []);

  // Tab = player list, R = radio. V talks only outside a round.
  useEffect(() => {
    const typing = () => {
      const tag = document.activeElement?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };
    const down = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'KeyV' && !event.repeat && phase !== 'playing' && !typing()) {
        voice.setPushToTalk(true);
        return;
      }
      if (event.code === 'KeyR' && !event.repeat && (active || working)) {
        if (!voice.setRadioKey(true)) audio.radioRefused();
        return;
      }
      const listed = mode === 'ui' && showPlayers;
      if (event.code === 'Tab' && (active || listed)) {
        event.preventDefault();
        if (showPlayers) closePlayers();
        else openPlayers();
      } else if (event.code === 'Escape' && listed) closePlayers();
    };
    const up = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'KeyV') voice.setPushToTalk(false);
      if (event.code === 'KeyR') voice.setRadioKey(false);
    };
    const blur = () => {
      voice.setPushToTalk(false);
      voice.setRadioKey(false);
    };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [active, working, mode, phase, showPlayers, openPlayers, closePlayers]);

  const start = useCallback(
    (alone = false) => {
      // Inside the click: the host goes straight in, without a second click.
      requestLock();
      roomConnection.startRound(alone);
    },
    [requestLock],
  );
  const leave = useCallback(() => void navigate('/'), [navigate]);

  if (!supported) {
    return (
      <div className="screen-center">
        <div className="screen-center__box">
          <Alert tone="error">{t('world.unsupported')}</Alert>
          <Link to="/" className={buttonClass({ variant: 'primary' })}>
            {t('world.exit')}
          </Link>
        </div>
      </div>
    );
  }

  const finished = joined && (phase === 'won' || phase === 'lost');

  return (
    <div
      className="world"
      data-testid="world"
      data-ready={ready ? 'true' : 'false'}
      data-mode={mode}
      data-net={netStatus}
      data-phase={phase}
    >
      <Canvas
        // Shadow settings change the renderer, so rebuild it; the player snapshot keeps their place.
        key={`${preset.shadows}-${preset.bloom}`}
        className="world__canvas"
        frameloop={frameCap ? 'demand' : 'always'}
        shadows={preset.shadows ? 'percentage' : false}
        dpr={preset.dpr}
        gl={{ ...RENDERER, antialias: !preset.bloom }}
        camera={{ fov: GAME_FOV, near: 0.05, far: 90, position: [-7.5, 1.7, 8] }}
        onCreated={({ gl }) => {
          canvasRef.current = gl.domElement;
        }}
        onClick={() => {
          if (inRound && mode !== 'playing') requestLock();
        }}
      >
        {frameCap && <FrameCap fps={frameCap} />}
        <Suspense fallback={null}>
          <ReadySignal onReady={onReady} />
          <Physics timeStep="vary">
            <Facility preset={preset} />
            <Player
              keys={keys}
              active={active}
              cinematic={!joined || phase === 'lobby'}
              mouseSensitivity={settings.mouseSensitivity}
              motionReduced={settings.motionReduced}
              snapshot={snapshot}
            />
          </Physics>
          {(!joined || phase === 'lobby') && (
            <>
              <CinematicCamera still={settings.motionReduced} shots={LOBBY_SHOTS} />
              <OwnWorker snapshot={snapshot} />
            </>
          )}
          <NetworkSync snapshot={snapshot} />
          <RemotePlayers motionReduced={settings.motionReduced} />
          <Interactor active={active} snapshot={snapshot} />
          <CarriedThings />
          <RaisedRadio />
          <Torches mates={preset.mateTorches} calm={settings.motionReduced} />
          <FacilitySound />
          <AdaptiveResolution range={preset.dpr} />
          {preset.bloom && <PostFX preset={preset} />}
        </Suspense>
      </Canvas>

      {!ready && (
        <div className="world__overlay world__overlay--solid">
          <div className="world__loading">
            <Spinner large label={t('world.loading')} />
            <p>{t('world.loading')}</p>
          </div>
        </div>
      )}

      {ready && joined && phase === 'lobby' && (
        <RoomLobby
          code={code}
          openMic={settings.voiceOpenMic}
          onStart={() => start()}
          onPractice={() => start(true)}
          onLeave={leave}
        />
      )}
      {inRound && (
        <>
          <GameHud playing={active} atComputer={atComputer && mode !== 'paused'} />
          <Captions />
          <Subtitles />
          <DocumentOverlay enabled={active} />
          {mode !== 'paused' && panel === 'relays' && <RelayPanel onClose={stopWorking} />}
          {mode !== 'paused' && panel === 'keypad' && <KeypadPanel onClose={stopWorking} />}
          {mode !== 'paused' && atComputer && <ComputerScreen onClose={stopWorking} />}
        </>
      )}
      {finished && (
        <ResultsScreen
          code={code}
          openMic={settings.voiceOpenMic}
          onAgain={() => start(practice)}
          onLeave={leave}
        />
      )}

      {joined && (
        <>
          <ConnectionBanner />
          {phase === 'lobby' && <ChatBox />}
          {showPlayers && mode === 'ui' && inRound && <PlayerList onClose={closePlayers} />}
        </>
      )}

      {ready && inRound && (mode === 'intro' || (mode === 'ui' && !showPlayers && !working)) && (
        <div className="world__overlay world__overlay--late">
          <div className="world__card">
            <Button variant="primary" size="lg" onClick={requestLock} data-testid="click-to-play">
              <Icon name="play" />
              {t('world.clickToPlay')}
            </Button>
            {lockError && <p className="muted">{t('world.relockHint')}</p>}
            <ControlsHint />
          </div>
        </div>
      )}

      {mode === 'paused' && inRound && (
        <div className="world__overlay">
          <div
            className="world__card world__card--menu"
            role="dialog"
            aria-modal="true"
            aria-labelledby="pause-title"
          >
            <h2 id="pause-title">{showSettings ? t('world.settings') : t('world.paused')}</h2>
            {showSettings ? (
              <>
                <SettingsForm compact inRound players={<PlayerVolumes />} />
                <Button variant="ghost" onClick={() => setShowSettings(false)}>
                  <Icon name="arrowLeft" />
                  {t('common.back')}
                </Button>
              </>
            ) : (
              <>
                <p className="muted">{t('world.pausedHint')}</p>
                <Button variant="primary" size="lg" block onClick={requestLock} autoFocus>
                  {t('world.resume')}
                </Button>
                {lockError && <p className="muted">{t('world.relockHint')}</p>}
                <VoiceControls code={code} openMic={settings.voiceOpenMic} />
                <Button block onClick={() => setShowSettings(true)}>
                  <Icon name="cog" />
                  {t('world.settings')}
                </Button>
                {practice && amHost && (
                  <Button
                    block
                    onClick={() => roomConnection.returnToLobby()}
                    data-testid="end-practice"
                  >
                    {t('world.endPractice')}
                  </Button>
                )}
                <Button variant="ghost" block onClick={leave} data-testid="leave-round">
                  <Icon name="arrowLeft" />
                  {t('world.exit')}
                </Button>
              </>
            )}
          </div>
        </div>
      )}
      <RoomStatusOverlay code={code} />
    </div>
  );
}
