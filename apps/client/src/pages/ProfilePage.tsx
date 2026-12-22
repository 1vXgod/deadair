import {
  BIO_MAX_LENGTH,
  DISPLAY_NAME_MAX_LENGTH,
  updateProfileSchema,
  type OwnProfile,
} from '@deadair/shared';
import { useEffect, useId, useState, type FormEvent } from 'react';
import { Button } from '../components/Button';
import { Alert, Spinner } from '../components/Feedback';
import { TextField } from '../components/TextField';
import { useFormErrors } from '../features/auth/useFormErrors';
import { useErrorMessage, useLanguage, useT } from '../i18n';
import { api } from '../lib/api';
import { formatDate } from '../lib/format';
import { useAuthStore } from '../stores/auth';
import { PageTitle } from './PageTitle';

type LoadState = { kind: 'loading' } | { kind: 'ready' } | { kind: 'error'; error: unknown };

export function ProfilePage() {
  const t = useT();
  const language = useLanguage();
  const errorMessage = useErrorMessage();
  const bioId = useId();
  const user = useAuthStore((state) => state.user);
  /** Invited players have no email address. */
  const invite = useAuthStore((state) => state.invite);
  const errors = useFormErrors<'displayName' | 'bio'>();
  const [load, setLoad] = useState<LoadState>({ kind: 'loading' });
  const [profile, setProfile] = useState<OwnProfile | null>(null);
  const [displayName, setDisplayName] = useState('');
  const [bio, setBio] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);

  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    api.getProfile().then(
      (next) => {
        if (!active) return;
        setProfile(next);
        setDisplayName(next.displayName);
        setBio(next.bio);
        setLoad({ kind: 'ready' });
      },
      (error: unknown) => active && setLoad({ kind: 'error', error }),
    );
    return () => {
      active = false;
    };
  }, [attempt]);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    errors.reset();
    setSaved(false);
    const parsed = updateProfileSchema.safeParse({ displayName, bio });
    if (!parsed.success) {
      errors.fromZod(parsed.error);
      return;
    }
    setSaving(true);
    try {
      const next = await api.updateProfile(parsed.data);
      setProfile(next);
      setDisplayName(next.displayName);
      setBio(next.bio);
      setSaved(true);
    } catch (error) {
      errors.fromApi(error);
    } finally {
      setSaving(false);
    }
  }

  if (load.kind === 'loading') {
    return (
      <div className="page-enter">
        <PageTitle title={t('profile.title')} />
        <Spinner large label={t('common.loading')} />
      </div>
    );
  }
  if (load.kind === 'error' || !profile) {
    return (
      <div className="page-enter" style={{ display: 'grid', gap: 16, justifyItems: 'start' }}>
        <PageTitle title={t('profile.title')} />
        <Alert tone="error">
          {t('profile.loadError')} {load.kind === 'error' ? errorMessage(load.error) : ''}
        </Alert>
        <Button
          onClick={() => {
            setLoad({ kind: 'loading' });
            setAttempt((n) => n + 1);
          }}
        >
          {t('common.retry')}
        </Button>
      </div>
    );
  }

  const dirty = displayName !== profile.displayName || bio !== profile.bio;
  const bioError = errors.fieldError('bio');

  return (
    <div className="page-enter">
      <PageTitle title={t('profile.title')} />
      <div className="panel-grid">
        <aside className="card panel panel--side">
          <span className="avatar avatar--lg" aria-hidden="true">
            {profile.displayName.slice(0, 1)}
          </span>
          <dl className="facts">
            <div>
              <dt>{t('profile.username')}</dt>
              <dd>@{profile.username}</dd>
            </div>
            {!invite && (
              <div>
                <dt>{t('profile.email')}</dt>
                <dd>
                  {user?.email}{' '}
                  {user?.emailVerified ? (
                    <span className="badge badge--ok">{t('profile.verified')}</span>
                  ) : (
                    <span className="badge badge--warn">{t('profile.unverified')}</span>
                  )}
                </dd>
              </div>
            )}
            <div>
              <dt>{t('profile.memberSince')}</dt>
              <dd>{formatDate(profile.createdAt, language)}</dd>
            </div>
          </dl>
        </aside>

        <form className="card panel form" onSubmit={(event) => void handleSubmit(event)} noValidate>
          {errors.formError && <Alert tone="error">{errors.formError}</Alert>}
          <TextField
            label={t('profile.displayName')}
            name="displayName"
            value={displayName}
            maxLength={DISPLAY_NAME_MAX_LENGTH + 10}
            onChange={(event) => {
              setDisplayName(event.target.value);
              errors.clearField('displayName');
              setSaved(false);
            }}
            error={errors.fieldError('displayName')}
            hint={t('profile.displayNameHint')}
            labelAside={
              <span className="muted" style={{ fontWeight: 500 }}>
                {t('profile.charCount', {
                  count: displayName.length,
                  max: DISPLAY_NAME_MAX_LENGTH,
                })}
              </span>
            }
          />
          <div className={`field${bioError ? ' field--invalid' : ''}`}>
            <label className="field__label" htmlFor={bioId}>
              <span>{t('profile.bio')}</span>
              <span className="muted" style={{ fontWeight: 500 }}>
                {t('profile.charCount', { count: bio.length, max: BIO_MAX_LENGTH })}
              </span>
            </label>
            <textarea
              id={bioId}
              className="field__input"
              name="bio"
              value={bio}
              rows={5}
              placeholder={t('profile.bioPlaceholder')}
              aria-invalid={bioError ? true : undefined}
              onChange={(event) => {
                setBio(event.target.value);
                errors.clearField('bio');
                setSaved(false);
              }}
            />
            {bioError && (
              <p className="field__error" role="alert">
                {bioError}
              </p>
            )}
          </div>
          {saved && <Alert tone="success">{t('profile.saved')}</Alert>}
          <div className="form-actions">
            <Button type="submit" variant="primary" loading={saving} disabled={!dirty}>
              {saving ? t('common.saving') : t('common.save')}
            </Button>
          </div>
        </form>
      </div>
    </div>
  );
}
