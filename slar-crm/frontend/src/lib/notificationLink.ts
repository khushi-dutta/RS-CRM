import type { AppNotification } from '../store/notificationStore';

/** The part of the CRM where each role works; its tasks page is in there too. */
const HOME: Record<string, string> = {
  ADMIN: '/admin',
  PROJECT_HEAD: '/project-head',
  DOCUMENTATION: '/documentation',
  WAREHOUSE: '/warehouse',
  INSTALLATION: '/installation',
  ACCOUNTANT: '/accountant',
  SALESPERSON: '/salesperson',
  DEALER_ADMIN: '/dealer',
  DEALER_STAFF: '/dealer',
  CALLING_STAFF: '/calling-staff',
};

/** The page a notification is about, or null when there is none this role can open. */
export function notificationLink(n: Pick<AppNotification, 'entityType' | 'entityId'>, role?: string): string | null {
  if (!role) return null;
  const only = (roles: string[], path: string) => (roles.includes(role) ? path : null);

  switch (n.entityType?.toUpperCase()) {
    case 'CUSTOMER':
      return n.entityId ? `/customer/${n.entityId}` : null;
    case 'LEAD':
      return n.entityId ? only(['SALESPERSON', 'DEALER_ADMIN', 'ADMIN'], `/salesperson/leads/${n.entityId}`) : null;
    case 'RAW_LEAD':
      return only(['CALLING_STAFF', 'DEALER_ADMIN', 'ADMIN'], '/calling-staff/raw-leads');
    case 'STOCK':
    case 'STOCK_ITEM':
      return only(['WAREHOUSE', 'ADMIN'], '/warehouse/inventory');
    case 'PAYMENT':
      return only(['ACCOUNTANT', 'ADMIN'], '/accountant/payments');
    case 'TASK':
      return HOME[role] ? `${HOME[role]}/tasks` : null;
    default:
      return null;
  }
}
