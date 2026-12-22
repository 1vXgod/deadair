import {
  LANGUAGES,
  SPEECH_LINES,
  type ButtonRule,
  type CoolingRule,
  type FuelRule,
  type Language,
} from '@deadair/shared';
import { cleanup, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { translate } from '../../i18n';
import { useSettingsStore } from '../../stores/settings';
import { ManualSheet } from './ManualSheet';

const FUEL: FuelRule[] = [
  { kind: 'count', color: 'red', add: 2 },
  { kind: 'digit', place: 'first' },
  { kind: 'digit', place: 'last' },
  { kind: 'position', color: 'black' },
  { kind: 'tens', minus: 3 },
];
const COOLING: CoolingRule[] = [
  { kind: 'above', degrees: 65 },
  { kind: 'cable', color: 'white' },
  { kind: 'digits' },
  { kind: 'ends' },
];
const BUTTON: ButtonRule[] = [
  { kind: 'parity', a: 'red', b: 'blue' },
  { kind: 'compare', a: 'yellow', b: 'black' },
  { kind: 'middle' },
  { kind: 'bands' },
];
const COLOR_WORDS: Record<Language, RegExp> = {
  en: /red|blue|yellow|black|white|green/i,
  sq: /kuq|kaltër|blu|verdh|zi|zez|bardh|gjelb/i,
};

afterEach(cleanup);
describe.each(LANGUAGES)('in %s', (language) => {
  beforeEach(() => useSettingsStore.setState({ language }));

  it('fills in every rule of the manual', () => {
    for (let i = 0; i < 5; i++) {
      const manual = {
        fuel: FUEL[i]!,
        cooling: COOLING[i % 4]!,
        button: BUTTON[i % 4]!,
      };
      const { container } = render(<ManualSheet manual={manual} />);
      const text = container.textContent;
      expect(text, JSON.stringify(manual)).not.toMatch(/[{}]|undefined|game\./);
      expect(text).toMatch(COLOR_WORDS[language]);
      // Each of the three lines of the button rule ends in a colour with its shape.
      expect(container.querySelectorAll('li li svg, li li b')).not.toHaveLength(0);
      expect(container.querySelectorAll('li li b')).toHaveLength(3);
      cleanup();
    }
  });

  it('has words for everything the injured worker says', () => {
    const vars = { value: 41, low: 38, a: 2, b: 3, start: '12', code: '1234' };
    for (const line of SPEECH_LINES) {
      const text = translate(language, `game.speech.${line}`, vars);
      expect(text, line).not.toMatch(/[{}]/);
      expect(text.length).toBeGreaterThan(5);
    }
  });
});
