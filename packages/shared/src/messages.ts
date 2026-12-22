/**
 * Validation messages are stable keys rather than English sentences, so the server
 * and client agree on them and the client can translate them (en / sq).
 */
export const VALIDATION_MESSAGES = [
  'email.required',
  'email.invalid',
  'email.tooLong',
  'email.taken',
  'username.required',
  'username.tooShort',
  'username.tooLong',
  'username.mustStartWithLetter',
  'username.invalidChars',
  'username.reserved',
  'username.taken',
  'invite.required',
  'invite.wrong',
  'password.required',
  'password.tooShort',
  'password.tooLong',
  'password.tooSimilar',
  'identifier.required',
  'identifier.tooLong',
  'token.required',
  'token.invalid',
  'displayName.required',
  'displayName.tooLong',
  'displayName.invalidChars',
  'bio.tooLong',
  'bio.invalidChars',
  'settings.graphicsQuality',
  'settings.volume',
  'settings.mouseSensitivity',
  'settings.motionReduced',
  'settings.language',
  'settings.voiceOpenMic',
  'room.codeRequired',
  'room.codeInvalid',
  'room.nameRequired',
  'room.nameTooLong',
  'room.nameInvalid',
  'room.visibility',
  'room.capacity',
  'room.passwordInvalid',
  'room.passwordTooShort',
  'room.passwordTooLong',
  'room.passwordWrong',
  'field.unknown',
  'field.invalid',
] as const;

export type ValidationMessage = (typeof VALIDATION_MESSAGES)[number];

const messageSet: ReadonlySet<string> = new Set(VALIDATION_MESSAGES);

export function isValidationMessage(value: unknown): value is ValidationMessage {
  return typeof value === 'string' && messageSet.has(value);
}
