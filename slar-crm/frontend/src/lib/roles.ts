/** Every role with the name shown on screens, in the order lists show them. */
export const ROLE_OPTIONS = [
  { value: 'ADMIN', label: 'Admin' },
  { value: 'PROJECT_HEAD', label: 'Project Head' },
  { value: 'CALLING_STAFF', label: 'Calling Staff' },
  { value: 'SALESPERSON', label: 'Salesperson' },
  { value: 'DOCUMENTATION', label: 'Documentation' },
  { value: 'WAREHOUSE', label: 'Warehouse' },
  { value: 'INSTALLATION', label: 'Installation' },
  { value: 'ACCOUNTANT', label: 'Accountant' },
  { value: 'DEALER_ADMIN', label: 'Dealer Admin' },
  { value: 'DEALER_STAFF', label: 'Dealer Staff' },
];

const DEALER_ONLY = ['DEALER_ADMIN', 'DEALER_STAFF'];
const MAIN_ONLY = ['ADMIN', 'PROJECT_HEAD'];

/** The roles a person can have in the main company, or at a dealer. */
export const rolesFor = (dealerId?: string | null) =>
  ROLE_OPTIONS.filter((r) => !(dealerId ? MAIN_ONLY : DEALER_ONLY).includes(r.value));

export const roleLabel = (role?: string | null) =>
  ROLE_OPTIONS.find((r) => r.value === role)?.label ?? (role || '').replace(/_/g, ' ');
