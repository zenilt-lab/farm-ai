import React from 'react';
import { Link } from 'react-router-dom';
import { MapPin } from 'lucide-react';
import { useI18n } from '../i18n';
import { EmptyState } from './ui';

export function NeedFarm() {
  const { t } = useI18n();
  return (
    <EmptyState
      icon={<MapPin className="h-7 w-7" />}
      title={t('mapFarmCta')}
      body={t('noFarmYet')}
      action={<Link to="/new" className="farm-btn-primary">{t('mapFarmCta')}</Link>}
    />
  );
}
