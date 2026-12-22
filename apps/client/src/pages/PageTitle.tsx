import { Link } from 'react-router';
import { Icon } from '../components/Icon';
import { useT } from '../i18n';

export function PageTitle({ title }: { title: string }) {
  const t = useT();
  return (
    <div className="page-title">
      <Link
        to="/"
        className="icon-btn"
        aria-label={t('common.backToMenu')}
        title={t('common.backToMenu')}
      >
        <Icon name="arrowLeft" />
      </Link>
      <h1>{title}</h1>
    </div>
  );
}
