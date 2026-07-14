import type { UserType } from './supabase';

export type PlatformRole = 'admin' | UserType;

export type Capability =
  | 'platform.manage'
  | 'workspace.manage'
  | 'users.manage'
  | 'relationships.manage'
  | 'listings.manage'
  | 'transactions.manage'
  | 'applications.manage'
  | 'loans.manage'
  | 'jobs.manage'
  | 'portfolio.manage'
  | 'documents.manage'
  | 'calendar.manage'
  | 'analytics.view';

export type RoleDefinition = {
  value: PlatformRole;
  label: string;
  dashboardTitle: string;
  dashboardFocus: readonly string[];
  capabilities: readonly Capability[];
  canBeCreatedByAdmin: boolean;
};

export const ROLE_DEFINITIONS: Record<PlatformRole, RoleDefinition> = {
  admin: {
    value: 'admin',
    label: 'Administrator',
    dashboardTitle: 'Platform operations',
    dashboardFocus: ['Users', 'Security', 'Workspaces', 'Audit activity'],
    capabilities: ['platform.manage', 'workspace.manage', 'users.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  brokerage: {
    value: 'brokerage',
    label: 'Brokerage',
    dashboardTitle: 'Brokerage performance',
    dashboardFocus: ['Agents', 'Listings', 'Transactions', 'Compliance'],
    capabilities: ['workspace.manage', 'users.manage', 'relationships.manage', 'listings.manage', 'transactions.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  agent: {
    value: 'agent',
    label: 'Agent',
    dashboardTitle: 'Pipeline and next actions',
    dashboardFocus: ['Leads', 'Clients', 'Listings', 'Offers'],
    capabilities: ['relationships.manage', 'listings.manage', 'transactions.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  managed_user: {
    value: 'managed_user',
    label: 'Managed user',
    dashboardTitle: 'Assigned work',
    dashboardFocus: ['Assigned listings', 'Tasks', 'Documents', 'Agent'],
    capabilities: ['listings.manage', 'documents.manage'],
    canBeCreatedByAdmin: true,
  },
  buyer: {
    value: 'buyer',
    label: 'Buyer',
    dashboardTitle: 'Home-buying journey',
    dashboardFocus: ['Viewings', 'Offers', 'Financing', 'Closing'],
    capabilities: ['transactions.manage', 'applications.manage', 'documents.manage', 'calendar.manage'],
    canBeCreatedByAdmin: true,
  },
  seller: {
    value: 'seller',
    label: 'Seller',
    dashboardTitle: 'Sale progress',
    dashboardFocus: ['Listing activity', 'Showings', 'Offers', 'Closing'],
    capabilities: ['listings.manage', 'transactions.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  renter: {
    value: 'renter',
    label: 'Renter',
    dashboardTitle: 'Rental journey',
    dashboardFocus: ['Rentals', 'Viewings', 'Applications', 'Lease'],
    capabilities: ['applications.manage', 'documents.manage', 'calendar.manage'],
    canBeCreatedByAdmin: true,
  },
  property_owner: {
    value: 'property_owner',
    label: 'Property owner',
    dashboardTitle: 'Portfolio operations',
    dashboardFocus: ['Properties', 'Tenants', 'Rent', 'Maintenance'],
    capabilities: ['portfolio.manage', 'applications.manage', 'jobs.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  service_provider: {
    value: 'service_provider',
    label: 'Service provider',
    dashboardTitle: 'Jobs and revenue',
    dashboardFocus: ['Leads', 'Jobs', 'Schedule', 'Invoices'],
    capabilities: ['relationships.manage', 'jobs.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
  mortgage_lender: {
    value: 'mortgage_lender',
    label: 'Mortgage lender',
    dashboardTitle: 'Loan pipeline',
    dashboardFocus: ['Preapprovals', 'Applications', 'Documents', 'Consultations'],
    capabilities: ['relationships.manage', 'loans.manage', 'documents.manage', 'calendar.manage', 'analytics.view'],
    canBeCreatedByAdmin: true,
  },
};

export const ADMIN_CREATABLE_ROLES = Object.values(ROLE_DEFINITIONS).filter(
  (role) => role.canBeCreatedByAdmin,
);

export function isPlatformRole(value: unknown): value is PlatformRole {
  return typeof value === 'string' && value in ROLE_DEFINITIONS;
}

export function hasCapability(role: PlatformRole, capability: Capability): boolean {
  return ROLE_DEFINITIONS[role].capabilities.includes(capability);
}
