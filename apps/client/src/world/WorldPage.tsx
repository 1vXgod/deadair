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
import { AdaptiveResolution, CinematicCamera } from './cinematic';
import { FrameCap } from './FrameCap';
import { LOBBY_SHOTS } from './shots';
import { PostFX } from './effects/PostFX';
import { loadDisplayFont } from './facility/decals';
import { Facility } from './facility/Facility';
import { useGameStore } from './game-store';
import { useTargetStore, useTorchStore } from './hand-stores';
import { CarriedFuse, Interactor, Torches } from './Hands';
import { DocumentOverlay } from './hud/DocumentOverlay';
import { Captions, GameHud } from './hud/GameHud';
import { ResultsScreen } from './hud/ResultsScreen';
import { ChatBox, ConnectionBanner, PlayerList, VoiceControls } from './hud/RoomHud';
import { RoomLobby } from './hud/RoomLobby';
import { RoomStatusOverlay } from './hud/RoomStatusOverlay';
import { usePressedKeys, webglSupport } from './input';
import { roomConnection, useRoomStore } from './net/room-store';
import { voice } from './net/voice';
import { Player } from './Player';
import { createPlayerSnapshot } from './player-state';
import { qualityPreset } from './quality';
import { NetworkSync, OwnWorker, RemotePlayers } from './RemotePlayers';
import { GAME_FOV, RENDERER } from './renderer';

/** `ui`: the pointer was released on purpose for the chat, the player list or a result. */
type Mode = 'intro' | 'playing' | 'paused' | 'ui';
type Panel = 'chat' | 'players' | null;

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
    ['V', t('world.controls.talk')],
    ['Enter', t('world.controls.chat')],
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
  const [panel, setPanel] = useState<Panel>(null);
  /** Set right before we release the pointer ourselves, so it doesn't open the pause menu. */
  const releasing = useRef(false);

  const joined =
    netStatus === 'connected' || netStatus === 'reconnected' || netStatus === 'reconnecting';
  const inRound = joined && phase === 'playing';
  const active = mode === 'playing' && inRound;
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
    voice.configure({
      openMic: settings.voiceOpenMic,
      masterVolume: settings.masterVolume,
      voiceVolume: settings.voiceVolume,
    });
    audio.setVolumes({
      master: settings.masterVolume,
      music: settings.musicVolume,
      sfx: settings.sfxVolume,
    });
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

  const releasePointer = useCallback(() => {
    if (document.pointerLockElement) {
      releasing.current = true;
      document.exitPointerLock();
    } else {
      setMode('ui');
    }
  }, []);

  const openPanel = useCallback(
    (next: Exclude<Panel, null>) => {
      setPanel(next);
      releasePointer();
    },
    [releasePointer],
  );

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
        setPanel(null);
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
    setPanel(null);
    setShowSettings(false);
    setMode(phase !== 'playing' ? 'ui' : document.pointerLockElement ? 'playing' : 'intro');
  }
  useEffect(() => {
    if (phase === 'playing') useTorchStore.setState({ on: false });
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
      target: () => useTargetStore.getState().target?.id ?? null,
      setRoundSeconds: (seconds: number) => roomConnection.setRoundSeconds(seconds),
    };
    return () => void delete target.__deadairGame;
  }, []);

  const onReady = useCallback(() => setReady(true), []);
  // Full speed only while playing; menus over the scene save power and heat.
  const frameCap = ready && mode === 'paused' ? 10 : phase === 'playing' ? null : 60;

  const closePanel = useCallback(() => {
    setPanel(null);
    if (useGameStore.getState().view.phase === 'playing') requestLock();
  }, [requestLock]);

  // Enter = chat, Tab = player list, V = push-to-talk.
  useEffect(() => {
    const typing = () => {
      const tag = document.activeElement?.tagName;
      return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT';
    };
    const down = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'KeyV' && !event.repeat && !typing()) {
        voice.setPushToTalk(true);
        return;
      }
      if (event.code === 'Tab' && (active || (mode === 'ui' && panel === 'players'))) {
        event.preventDefault();
        if (panel === 'players') closePanel();
        else openPanel('players');
        return;
      }
      if (active && (event.code === 'Enter' || event.code === 'NumpadEnter')) {
        event.preventDefault();
        openPanel('chat');
      }
    };
    const up = (event: globalThis.KeyboardEvent) => {
      if (event.code === 'KeyV') voice.setPushToTalk(false);
    };
    const blur = () => voice.setPushToTalk(false);
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, [active, mode, panel, openPanel, closePanel]);

  const start = useCallback(() => {
    // Inside the click: the host goes straight in, without a second click.
    requestLock();
    roomConnection.startRound();
  }, [requestLock]);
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
          <RemotePlayers />
          <Interactor active={active} snapshot={snapshot} />
          <CarriedFuse />
          <Torches remote={preset.bloom} />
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
        <RoomLobby code={code} openMic={settings.voiceOpenMic} onStart={start} onLeave={leave} />
      )}
      {inRound && (
        <>
          <GameHud playing={active} />
          <Captions />
          <DocumentOverlay enabled={active} />
        </>
      )}
      {finished && <ResultsScreen onAgain={start} onLeave={leave} />}

      {joined && (
        <>
          <ConnectionBanner />
          {!finished && (
            <ChatBox
              open={panel === 'chat' && mode === 'ui'}
              docked={phase === 'lobby'}
              onClose={closePanel}
            />
          )}
          {panel === 'players' && mode === 'ui' && inRound && <PlayerList onClose={closePanel} />}
        </>
      )}

      {ready && inRound && (mode === 'intro' || (mode === 'ui' && panel === null)) && (
        <div className="world__overlay">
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
                <SettingsForm compact />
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
