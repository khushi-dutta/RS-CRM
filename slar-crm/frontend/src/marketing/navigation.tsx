import { Activity, CalendarDays, BarChart3, CheckCheck, Clock, FileText, GalleryHorizontal,
  LayoutDashboard, Mail, Megaphone, Percent, Settings, Share2, Users } from 'lucide-react';
import '../i18n/config';
import { useTranslation } from 'react-i18next';
import type { NavGroup } from '../layouts/AppShell';
import { useAccess } from './api';

export const pages = [
  ['overview', LayoutDashboard, 0], ['calendar', CalendarDays, 5], ['promotions', Megaphone, 5],
  ['discounts', Percent, 6], ['campaigns', Clock, 10], ['emails', Mail, 8],
  ['social-posts', Share2, 9], ['content-studio', GalleryHorizontal, 11],
  ['templates', FileText, 7], ['audiences', Users, 7], ['approvals', CheckCheck, 6],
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
