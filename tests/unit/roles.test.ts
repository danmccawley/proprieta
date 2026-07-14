import { describe, expect, it } from 'vitest';
import { ADMIN_CREATABLE_ROLES, ROLE_DEFINITIONS, hasCapability, isPlatformRole, type PlatformRole } from '../../src/lib/roles';

const expectedRoles: PlatformRole[] = [
  'admin', 'brokerage', 'agent', 'managed_user', 'buyer', 'seller', 'renter',
  'property_owner', 'service_provider', 'mortgage_lender',
];

describe('canonical stakeholder roles', () => {
  it('defines every supported user type once', () => {
    expect(Object.keys(ROLE_DEFINITIONS).sort()).toEqual([...expectedRoles].sort());
    expect(ADMIN_CREATABLE_ROLES).toHaveLength(expectedRoles.length);
  });

  it.each(expectedRoles)('%s has a useful dashboard fingerprint', (role) => {
    const definition = ROLE_DEFINITIONS[role];
    expect(definition.dashboardTitle.length).toBeGreaterThan(4);
    expect(definition.dashboardFocus.length).toBeGreaterThanOrEqual(4);
    expect(new Set(definition.dashboardFocus).size).toBe(definition.dashboardFocus.length);
  });

  it('recognizes only canonical roles', () => {
    expect(isPlatformRole('buyer')).toBe(true);
    expect(isPlatformRole('superadmin')).toBe(false);
    expect(isPlatformRole('')).toBe(false);
  });

  it('keeps privileged capabilities role-specific', () => {
    expect(hasCapability('admin', 'platform.manage')).toBe(true);
    expect(hasCapability('buyer', 'platform.manage')).toBe(false);
    expect(hasCapability('brokerage', 'users.manage')).toBe(true);
    expect(hasCapability('managed_user', 'users.manage')).toBe(false);
  });
});
