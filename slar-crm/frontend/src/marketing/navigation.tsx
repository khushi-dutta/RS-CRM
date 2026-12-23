import { Activity, CalendarDays, BarChart3, CheckCheck, Clock, FileText, GalleryHorizontal,
  LayoutDashboard, Mail, Megaphone, Percent, Settings, Share2, Users } from 'lucide-react';
import '../i18n/config';
import { useTranslation } from 'react-i18next';
import type { NavGroup } from '../layouts/AppShell';
import { useAccess } from './api';

export const pages = [
  ['overview', LayoutDashboard, 0], ['calendar', CalendarDays, 0], ['promotions', Megaphone, 0],
  ['discounts', Percent, 0], ['campaigns', Clock, 10], ['emails', Mail, 0],
  ['social-posts', Share2, 0], ['content-studio', GalleryHorizontal, 11],
  ['templates', FileText, 0], ['audiences', Users, 0], ['approvals', CheckCheck, 0],
  ['analytics', BarChart3, 11], ['settings', Settings, 0], ['audit-logs', Activity, 0],
] as const;

export function useMarketingNav(): NavGroup[] {
  const { access } = useAccess();
  const { t } = useTranslation(undefined, { keyPrefix: 'marketing' });
  if (!access) return [];
  return [{
    group: t('title'),
    items: pages.filter(([slug]) => slug !== 'audit-logs' || access.canAudit)
      .map(([slug, Icon, phase]) => ({
        key: access.base + (slug === 'overview' ? '' : '/' + slug),
        label: t(slug === 'overview' ? 'heading' : slug), icon: <Icon size={17} strokeWidth={1.6} />,
        badge: phase ? t('later') : undefined,
      })),
  }];
}
