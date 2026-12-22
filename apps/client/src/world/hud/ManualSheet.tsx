import {
  FUEL_MAX,
  type ButtonColor,
  type ButtonRule,
  type CoolingRule,
  type FuelRule,
  type Manual,
} from '@deadair/shared';
import type { ReactNode } from 'react';
import { useT } from '../../i18n';
import { ColorShape, ColorText } from '../ColorShape';

function fuelText(rule: FuelRule): ReactNode {
  switch (rule.kind) {
    case 'count':
      return (
        <ColorText
          id="game.doc.fuel.count"
          colors={{ color: rule.color }}
          vars={{ add: rule.add }}
        />
      );
    case 'digit':
      return <ColorText id={`game.doc.fuel.${rule.place}`} />;
    case 'position':
      return <ColorText id="game.doc.fuel.position" colors={{ color: rule.color }} />;
    case 'tens':
      return <ColorText id="game.doc.fuel.tens" vars={{ minus: rule.minus }} />;
  }
}

function coolingText(rule: CoolingRule): ReactNode {
  switch (rule.kind) {
    case 'above':
      return <ColorText id="game.doc.cooling.above" vars={{ degrees: rule.degrees }} />;
    case 'cable':
      return <ColorText id="game.doc.cooling.cable" colors={{ color: rule.color }} />;
    default:
      return <ColorText id={`game.doc.cooling.${rule.kind}`} />;
  }
}

/** What has to be true, and the button for it. The first line that fits counts. */
function buttonRows(rule: ButtonRule): [ReactNode, ButtonColor][] {
  switch (rule.kind) {
    case 'parity':
      return [
        [<ColorText id="game.doc.button.next" colors={{ a: rule.a, b: rule.b }} />, 'red'],
        [<ColorText id="game.doc.button.even" />, 'green'],
        [<ColorText id="game.doc.button.odd" />, 'white'],
      ];
    case 'compare':
      return [
        [<ColorText id="game.doc.button.more" colors={{ a: rule.a, b: rule.b }} />, 'green'],
        [<ColorText id="game.doc.button.more" colors={{ a: rule.b, b: rule.a }} />, 'white'],
        [<ColorText id="game.doc.button.same" colors={{ a: rule.a, b: rule.b }} />, 'red'],
      ];
    case 'middle':
      return [
        [<ColorText id="game.doc.button.middle" colors={{ a: 'yellow' }} />, 'green'],
        [<ColorText id="game.doc.button.middle2" colors={{ a: 'red', b: 'blue' }} />, 'red'],
        [<ColorText id="game.doc.button.middle2" colors={{ a: 'black', b: 'white' }} />, 'white'],
      ];
    case 'bands':
      return [
        [<ColorText id="game.doc.button.below" vars={{ degrees: 50 }} />, 'green'],
        [<ColorText id="game.doc.button.between" vars={{ from: 50, to: 69 }} />, 'white'],
        [<ColorText id="game.doc.button.over" vars={{ degrees: 70 }} />, 'red'],
      ];
  }
}

/** The manual of the generator: three rules that only make sense in front of the machine. */
export function ManualSheet({ manual }: { manual: Manual }) {
  const t = useT();
  return (
    <>
      <p>{t('game.doc.manualIntro')}</p>
      <ol className="gh-manual">
        <li data-rule={manual.fuel.kind}>
          <strong>{t('game.doc.fuel', { max: FUEL_MAX })}</strong>
          <span>{fuelText(manual.fuel)}</span>
        </li>
        <li data-rule={manual.cooling.kind}>
          <strong>{t('game.doc.cooling')}</strong>
          <span>{coolingText(manual.cooling)}</span>
        </li>
        <li data-rule={manual.button.kind}>
          <strong>{t('game.doc.button')}</strong>
          <ul>
            {buttonRows(manual.button).map(([when, color], i) => (
              <li key={i}>
                <span>{when}</span>
                <b>
                  <ColorShape color={color} />
                  {t(`game.color.${color}`)}
                </b>
              </li>
            ))}
          </ul>
        </li>
      </ol>
      <p className="gh-doc__warning">{t('game.doc.manualWarning')}</p>
    </>
  );
}
