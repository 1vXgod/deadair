import { Link } from 'react-router';
import { buttonClass } from '../components/button-class';
import { SettingsForm } from '../features/settings/SettingsForm';
import { useT } from '../i18n';
import { PageTitle } from './PageTitle';

export function SettingsPage() {
  const t = useT();
  return (
    <div className="page-enter">
      <PageTitle title={t('settings.title')} />
      <div className="card panel" style={{ maxWidth: 640 }}>
        <SettingsForm />
      </div>
    </div>
  );
}

const LIBRARIES: [name: string, license: string][] = [
  ['Three.js, React Three Fiber, drei', 'MIT'],
  ['Rapier physics', 'Apache 2.0'],
  ['Colyseus', 'MIT'],
  ['LiveKit', 'Apache 2.0'],
  ['React, React Router, Zustand, Zod', 'MIT'],
  ['Fastify, Drizzle ORM', 'MIT, Apache 2.0'],
  ['Barlow, Barlow Condensed', 'SIL Open Font License 1.1'],
];

/** Details in CREDITS.md. */
const RECORDINGS: [title: string, author: string, url: string][] = [
  ['Heavy Breathing', 'Under7dude', 'https://freesound.org/s/163383/'],
  ['Male_Slow_Breathing_01', 'Artmasterrich', 'https://freesound.org/s/345459/'],
  ['female deep breathing', 'Walter_Odington', 'https://freesound.org/s/18631/'],
  ['Flashlight clicking', 'Marissrar', 'https://freesound.org/s/366897/'],
  ['running on metal', 'laurenmartin236', 'https://freesound.org/s/219303/'],
  ['Walking on Metal 1', 'hello_flowers', 'https://freesound.org/s/39473/'],
  ['paving_17c_boots_run', 'sturmankin', 'https://freesound.org/s/273116/'],
  ['paving_18c_trekkingboots_run', 'sturmankin', 'https://freesound.org/s/273117/'],
  ['running through a puddle', 'hintringer', 'https://freesound.org/s/249930/'],
  ['VSH, metal pipe (12)', 'newagesoup', 'https://freesound.org/s/369088/'],
  ['Knocking on metal door', 'dauser', 'https://freesound.org/s/254981/'],
  ['cemeterygate3', 'celadon_noise', 'https://freesound.org/s/399453/'],
  ['Body fall 01–04', 'Adam_N', 'https://freesound.org/s/346695/'],
  ['Thump', 'Macif', 'https://freesound.org/s/207824/'],
  ['Two thumps', 'Mafon2', 'https://freesound.org/s/203086/'],
  ['Hey', 'AndreOnate', 'https://freesound.org/s/156510/'],
  ['Groan_male_normalised', 'Adam_N', 'https://freesound.org/s/171758/'],
  ['human grunts 2', 'Halgrimm', 'https://freesound.org/s/218894/'],
  ['Injured Grunts', 'trettfilms', 'https://freesound.org/s/128227/'],
  ['FSD50K', 'Fonseca, Favory, Pons, Font, Serra', 'https://zenodo.org/records/4060432'],
];

export function CreditsPage() {
  const t = useT();
  return (
    <div className="page-enter">
      <PageTitle title={t('credits.title')} />
      <div className="card panel credits" style={{ maxWidth: 640 }}>
        <p>{t('credits.assets')}</p>
        <h2>{t('credits.recordings')}</h2>
        <dl>
          {RECORDINGS.map(([title, author, url]) => (
            <div key={url}>
              <dt>
                <a href={url} target="_blank" rel="noreferrer">
                  {t('credits.recordingBy', { title, author })}
                </a>
              </dt>
              <dd>{title === 'FSD50K' ? 'CC BY 4.0' : 'CC0 1.0'}</dd>
            </div>
          ))}
        </dl>
        <h2>{t('credits.libraries')}</h2>
        <dl>
          {LIBRARIES.map(([name, license]) => (
            <div key={name}>
              <dt>{name}</dt>
              <dd>{license}</dd>
            </div>
          ))}
        </dl>
      </div>
    </div>
  );
}

export function NotFoundPage() {
  const t = useT();
  return (
    <div className="screen-center">
      <div className="screen-center__box page-enter">
        <h1 style={{ fontSize: 64, color: 'var(--gold)' }}>404</h1>
        <h2>{t('notFound.title')}</h2>
        <p className="muted">{t('notFound.text')}</p>
        <Link to="/" className={buttonClass({ variant: 'primary' })}>
          {t('common.backToMenu')}
        </Link>
      </div>
    </div>
  );
}
