import { VOICE_TOKEN_TTL_SECONDS } from '@deadair/shared';
import { AccessToken, RoomServiceClient, TrackSource } from 'livekit-server-sdk';
import type { LiveKitConfig } from '../config.js';

export interface VoiceTokenRequest {
  /** LiveKit room name: the game room id. */
  roomName: string;
  /** LiveKit identity: the user id. */
  identity: string;
  name: string;
  /** False for players the host has muted. */
  canPublish: boolean;
}

/**
 * LiveKit access for proximity voice. The game server is the only token issuer; a
 * token admits one user to one LiveKit room for a short time, with microphone-only
 * publishing (no camera, no screen share, no data channel).
 */
export interface VoiceService {
  readonly url: string;
  createToken(request: VoiceTokenRequest): Promise<{ token: string; expiresInSeconds: number }>;
  /** Server-side mute: revokes (or restores) the participant's permission to publish. */
  setMuted(roomName: string, identity: string, muted: boolean): Promise<void>;
}

export function publishPermission(canPublish: boolean) {
  return {
    canPublish,
    canPublishSources: canPublish ? [TrackSource.MICROPHONE] : [],
    canSubscribe: true,
    canPublishData: false,
    canUpdateMetadata: false,
  };
}

export function createVoiceService(config: LiveKitConfig): VoiceService {
  const httpUrl = config.url.replace(/^ws(s?):\/\//, 'http$1://');
  const rooms = new RoomServiceClient(httpUrl, config.apiKey, config.apiSecret);

  return {
    url: config.url,

    async createToken({ roomName, identity, name, canPublish }) {
      const token = new AccessToken(config.apiKey, config.apiSecret, {
        identity,
        name,
        ttl: VOICE_TOKEN_TTL_SECONDS,
      });
      const { canPublishSources, ...rest } = publishPermission(canPublish);
      token.addGrant({ roomJoin: true, room: roomName, canPublishSources, ...rest });
      return { token: await token.toJwt(), expiresInSeconds: VOICE_TOKEN_TTL_SECONDS };
    },

    async setMuted(roomName, identity, muted) {
      try {
        await rooms.updateParticipant(roomName, identity, {
          permission: publishPermission(!muted),
        });
      } catch (error) {
        // Not in voice (or the LiveKit room does not exist yet): nothing to revoke. The
        // muted flag is still applied to any token issued later.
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
