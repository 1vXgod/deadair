import { VOICE_TOKEN_TTL_SECONDS } from '@deadair/shared';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { LiveKitConfig } from '../config.js';

export interface VoiceTokenRequest {
  /** LiveKit room name: the game room id. */
  roomName: string;
  /** LiveKit identity: the user id. */
  identity: string;
  name: string;
  access: VoiceAccess;
}

/** What a player may do in voice right now. */
export interface VoiceAccess {
  talk: boolean;
  hear: boolean;
}

/**
 * LiveKit access for voice and radio. The game server is the only token issuer; a token
 * admits one user to one LiveKit room for a short time, with microphone-only publishing (no
 * camera, no screen share, no data channel).
 */
export interface VoiceService {
  readonly url: string;
  createToken(request: VoiceTokenRequest): Promise<{ token: string; expiresInSeconds: number }>;
  /**
   * Changes it for someone who is connected. LiveKit then drops their microphone track or
   * stops sending them the others, so a changed client can't get around it.
   */
  setAccess(roomName: string, identity: string, access: VoiceAccess): Promise<void>;
}

function permission({ talk, hear }: VoiceAccess) {
  return {
    canPublish: talk,
    canPublishSources: talk ? [TrackSource.MICROPHONE] : [],
    canSubscribe: hear,
    canPublishData: false,
    canUpdateMetadata: false,
  };
}

function roomClient({ url, apiKey, apiSecret }: LiveKitConfig): RoomServiceClient {
  return new RoomServiceClient(url.replace(/^ws(s?):\/\//, 'http$1://'), apiKey, apiSecret);
}

/** Whether LiveKit answers, and accepts the key and the secret. */
export async function checkLiveKit(
  config: LiveKitConfig,
): Promise<'ok' | 'refused' | 'unreachable'> {
  try {
    await roomClient(config).listRooms();
    return 'ok';
  } catch (error) {
    const { status } = error as { status?: number };
    return status === 401 || status === 403 ? 'refused' : 'unreachable';
  }
}

export function createVoiceService(config: LiveKitConfig): VoiceService {
  const rooms = roomClient(config);

  return {
    url: config.url,

    async createToken({ roomName, identity, name, access }) {
      const token = new AccessToken(config.apiKey, config.apiSecret, {
        identity,
        name,
        ttl: VOICE_TOKEN_TTL_SECONDS,
      });
      const { canPublishSources, ...rest } = permission(access);
      token.addGrant({ roomJoin: true, room: roomName, canPublishSources, ...rest });
      return { token: await token.toJwt(), expiresInSeconds: VOICE_TOKEN_TTL_SECONDS };
    },

    async setAccess(roomName, identity, access) {
      try {
        await rooms.updateParticipant(roomName, identity, { permission: permission(access) });
      } catch (error) {
        // Not in voice (or the LiveKit room does not exist yet): nothing to change. A token
        // issued later carries the access of that moment.
        if (isNotFound(error)) return;
        throw error;
      }
    },
  };
}

function isNotFound(error: unknown): boolean {
  const e = error as { status?: number; code?: string; message?: string };
  return (
    e.status === 404 || e.code === 'not_found' || /not found|does not exist/i.test(e.message ?? '')
  );
}
