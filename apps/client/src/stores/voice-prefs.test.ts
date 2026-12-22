import { describe, expect, it } from 'vitest';
import { PLAYER_VOLUME_MAX, readVoicePrefs, useVoicePrefs, voicePrefs } from './voice-prefs';

describe('voice preferences', () => {
  it('reads what it stored and ignores rubbish', () => {
    const nothing = { microphone: null, volumes: {}, baselines: {} };
    expect(readVoicePrefs(null)).toEqual(nothing);
    expect(readVoicePrefs('{oops')).toEqual(nothing);
    expect(readVoicePrefs('null')).toEqual(nothing);
    expect(readVoicePrefs('{"microphone":7,"volumes":[1],"baselines":{"a":"x"}}')).toEqual({
      ...nothing,
      volumes: { 0: 1 },
    });
    expect(readVoicePrefs('{"microphone":"m","volumes":{"u":9000,"v":-3}}')).toEqual({
      microphone: 'm',
      volumes: { u: PLAYER_VOLUME_MAX, v: 0 },
      baselines: {},
    });
  });

  it('remembers volumes in this browser, newest last, and forgets the oldest', () => {
    for (let i = 0; i < 230; i++) voicePrefs.setVolume(`user-${i}`, 80);
    voicePrefs.setVolume('user-229', 140);
    const { volumes } = useVoicePrefs.getState();
    expect(Object.keys(volumes)).toHaveLength(200);
    expect(volumes['user-0']).toBeUndefined();
    expect(volumes['user-229']).toBe(140);
    expect(readVoicePrefs(localStorage.getItem('deadair.voice')).volumes['user-229']).toBe(140);
  });
});
