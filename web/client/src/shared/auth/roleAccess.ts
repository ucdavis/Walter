export const ROLE_NAMES = {
  accrualViewer: 'AccrualViewer',
  admin: 'Admin',
  assistantUser: 'AssistantUser',
  departmentViewer: 'DepartmentViewer',
  financialViewer: 'FinancialViewer',
  manager: 'Manager',
  projectManager: 'ProjectManager',
  system: 'System',
} as const;

export type AppRole = (typeof ROLE_NAMES)[keyof typeof ROLE_NAMES];

const ELEVATED_ROLES = new Set<AppRole>([
  ROLE_NAMES.admin,
  ROLE_NAMES.manager,
]);

const PI_NAV_ROLES = new Set<AppRole>([
  ROLE_NAMES.financialViewer,
  ROLE_NAMES.projectManager,
]);

export const hasRole = (
  roles: readonly string[],
  allowedRoles: ReadonlySet<AppRole>
) => roles.some((role): role is AppRole => allowedRoles.has(role as AppRole));

export const hasAdminRole = (roles: readonly string[]) =>
  roles.includes(ROLE_NAMES.admin);

export const hasManagerRole = (roles: readonly string[]) =>
  roles.includes(ROLE_NAMES.manager);

export const hasSystemRole = (roles: readonly string[]) =>
  roles.includes(ROLE_NAMES.system);

const hasNonSystemSpecialRole = (roles: readonly string[]) =>
  hasRole(
    roles,
    new Set<AppRole>([
      ROLE_NAMES.admin,
      ROLE_NAMES.manager,
      ROLE_NAMES.accrualViewer,
      ROLE_NAMES.financialViewer,
      ROLE_NAMES.projectManager,
    ])
  );

const isDefaultNavUser = (roles: readonly string[]) =>
  !hasNonSystemSpecialRole(roles);

export const canAccessAdminDashboard = (roles: readonly string[]) =>
  hasRole(roles, ELEVATED_ROLES);

export const canAccessAdminUsers = (roles: readonly string[]) =>
  hasManagerRole(roles);

export const canAccessProjectsNav = (roles: readonly string[]) =>
  isDefaultNavUser(roles);

export const canAccessPersonnelNav = (roles: readonly string[]) =>
  isDefaultNavUser(roles);

export const canAccessPrincipalInvestigatorsNav = (roles: readonly string[]) =>
  hasRole(roles, PI_NAV_ROLES);

export const canAccessReportsNav = (roles: readonly string[]) =>
  roles.includes(ROLE_NAMES.accrualViewer) || roles.includes(ROLE_NAMES.departmentViewer) || hasRole(roles, ELEVATED_ROLES);

// GL Balance Review and Staffing List. Mirrors the server's CanViewDepartmentBalances
// policy, where AdminBypassHandler lets Admin through every policy.
export const canAccessDepartmentReports = (roles: readonly string[]) =>
  hasAdminRole(roles) || roles.includes(ROLE_NAMES.departmentViewer);

// Mirrors the server's CanUseAssistant policy, including the Admin bypass.
export const canUseAssistant = (roles: readonly string[]) =>
  hasAdminRole(roles) || roles.includes(ROLE_NAMES.assistantUser);

export const canViewProjectDiscrepancy = (
  roles: readonly string[],
  projectPmEmployeeId: string | null,
  userEmployeeId: string
) =>
  roles.includes(ROLE_NAMES.admin) ||
  roles.includes(ROLE_NAMES.financialViewer) ||
  projectPmEmployeeId === userEmployeeId;
