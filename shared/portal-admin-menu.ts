export const adminMenu = [
  { id: 'today', label: 'Aujourd’hui', icon: 'i-tabler-layout-dashboard' },
  { id: 'sales', label: 'Suivi commercial', icon: 'i-tabler-chart-bar' },
  { id: 'commercial', label: 'CRM & finances', icon: 'i-tabler-briefcase' },
  { id: 'operations', label: 'Automatisations', icon: 'i-tabler-automation' },
  { id: 'clients', label: 'Clients', icon: 'i-tabler-users' },
  { id: 'growth', label: 'Croissance & performance', icon: 'i-tabler-chart-line' },
  { id: 'storage', label: 'Stockage', icon: 'i-tabler-database' },
  { id: 'notifications', label: 'Notifications', icon: 'i-tabler-bell' },
  { id: 'account', label: 'Mon compte', icon: 'i-tabler-user' },
  { id: 'assets', label: 'Prompt IA', icon: 'i-tabler-photo' },
] as const

export type AdminMenuId = typeof adminMenu[number]['id']
