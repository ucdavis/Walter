import { describe, expect, it } from 'vitest';
import {
  canAccessDepartmentReports,
  canUseAssistant,
  canViewProjectDiscrepancy,
} from '@/shared/auth/roleAccess.ts';

describe('canAccessDepartmentReports', () => {
  it('allows a DepartmentViewer', () => {
    expect(canAccessDepartmentReports(['DepartmentViewer'])).toBe(true);
  });

  it('allows an Admin (mirrors the server AdminBypassHandler)', () => {
    expect(canAccessDepartmentReports(['Admin'])).toBe(true);
  });

  it('denies other roles', () => {
    expect(canAccessDepartmentReports(['Manager', 'AccrualViewer', 'ProjectManager'])).toBe(false);
  });
});

describe('canUseAssistant', () => {
  it('allows an AssistantUser', () => {
    expect(canUseAssistant(['AssistantUser'])).toBe(true);
  });

  it('allows an Admin (mirrors the server AdminBypassHandler)', () => {
    expect(canUseAssistant(['Admin'])).toBe(true);
  });

  it('denies other roles', () => {
    expect(canUseAssistant(['Manager', 'FinancialViewer', 'System'])).toBe(false);
  });
});

describe('canViewProjectDiscrepancy', () => {
  it('allows the PM listed on the project to see it', () => {
    expect(canViewProjectDiscrepancy([], '2000', '2000')).toBe(true);
  });

  it('hides it from a PI viewing their own project', () => {
    expect(canViewProjectDiscrepancy([], '2000', '1000')).toBe(false);
  });

  it('allows a FinancialViewer regardless of who the PM is', () => {
    expect(
      canViewProjectDiscrepancy(['FinancialViewer'], '2000', '3000')
    ).toBe(true);
  });

  it('allows an Admin regardless of who the PM is', () => {
    expect(canViewProjectDiscrepancy(['Admin'], '2000', '3000')).toBe(true);
  });

  it('hides it from a Manager (not in the rule)', () => {
    expect(canViewProjectDiscrepancy(['Manager'], '2000', '3000')).toBe(false);
  });

  it('hides it when the project has no PM and viewer is not FV/Admin', () => {
    expect(canViewProjectDiscrepancy([], null, '1000')).toBe(false);
  });
});
