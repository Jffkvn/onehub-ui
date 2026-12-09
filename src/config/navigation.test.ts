import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { getPermittedNav, NAV_ITEMS } from './navigation'

// Read authoritative PERMISSIONS.txt list plus Launch migration permissions added after snapshot
// (0039 grants projects.read; 0041 grants cash_advances.view_own; 0101 adds attendance.*; _contract/PERMISSIONS.txt stays read-only).
const permissionsPath = resolve(__dirname, '../_contract/PERMISSIONS.txt')
const contractPermissions = readFileSync(permissionsPath, 'utf-8')
  .split('\n')
  .map((p) => p.trim())
  .filter(Boolean)
const validPermissions = [
  ...new Set([
    ...contractPermissions,
    'users.read', // 0062_user_administration
    'announcements.read',
    'announcements.manage',
    'projects.read',
    'cash_advances.view_own',
    'attendance.clock_self',
    'attendance.read_self',
    'attendance.team_review',
    'attendance.read_all',
    'attendance.manage',
    'service_requests.intake',
    'service_requests.read',
    'service_requests.dispatch',
    'service_requests.review',
    'service_requests.report_provider',
    'service_requests.monitor',
    'insurance.read_self',
    'insurance.read',
    'insurance.manage',
    'equipment_requests.read_self',
    'reimbursements.read_self',
    'reimbursements.read_all',
    'reimbursements.review',
    'reimbursements.pay',
    'service_visits.read_assigned',
    'service_visits.work_assigned',
    'service_evidence.read',
    'service_alerts.read',
    'service_alerts.ack',
    'service_alerts.resolve',
    'router_float.read',
    'organisation.read',
    'inventory.read_all', // 0136 Managing Director inventory oversight
  ]),
]

describe('Navigation Config & Permissions Gating', () => {
  it('uses navigation permissions declared in the contract or a later migration', () => {
    for (const item of NAV_ITEMS) {
      if (item.permission) {
        expect(
          validPermissions.includes(item.permission),
          `Permission "${item.permission}" on route "${item.path}" is NOT in PERMISSIONS.txt!`,
        ).toBe(true)
      }
      if (item.anyOf) {
        for (const perm of item.anyOf) {
          expect(
            validPermissions.includes(perm),
            `anyOf permission "${perm}" on route "${item.path}" is NOT in PERMISSIONS.txt!`,
          ).toBe(true)
        }
      }
    }
  })

  it('correctly gates navigation items for an Employee with minimal permissions', () => {
    const employeePermissions = ['performance.read_self', 'training.read_self']
    const nav = getPermittedNav(employeePermissions, ['employee'])

    const sectionNames = nav.map((n) => n.section)
    expect(sectionNames).toEqual(['Home', 'My Self-Service'])

    const homeItems = nav.find((n) => n.section === 'Home')?.items.map((i) => i.path)
    expect(homeItems).toEqual(['/dashboard'])
    expect(nav.find((n) => n.section === 'Home')?.hideHeader).toBe(true)

    const selfService = nav.find((n) => n.section === 'My Self-Service')
    expect(selfService?.collapsible).toBe(true)
    expect(selfService?.defaultCollapsed).toBe(false)
    expect(selfService?.items.map((i) => i.path)).toEqual([
      '/my',
      '/my/leave',
      '/my/payslips',
      '/my/performance',
      '/my/training',
    ])
  })

  it('limits Organisation Structure to the designated roles with its own grant', () => {
    const visible = (roles: Parameters<typeof getPermittedNav>[1], permissions: string[]) =>
      getPermittedNav(permissions, roles).some((section) => section.items.some((item) => item.path === '/people/organisation'))
    for (const role of ['hr_admin', 'managing_director', 'cfo', 'head_of_projects'] as const) {
      expect(visible([role], ['organisation.read'])).toBe(true)
      expect(visible([role], ['employees.read'])).toBe(false)
    }
    expect(visible(['employee'], ['organisation.read'])).toBe(false)
    expect(visible(['project_manager'], ['organisation.read'])).toBe(false)
  })

  it('keeps the sidebar order of an existing work role when chart access is added', () => {
    const permissions = ['projects.read_operational', 'organisation.read', 'leave.read_self']
    const sections = getPermittedNav(permissions, ['head_of_projects', 'project_manager']).map((section) => section.section)
    expect(sections).toEqual(['Home', 'Operations', 'People', 'My Self-Service'])

    const employeeSections = getPermittedNav(permissions, ['employee', 'head_of_projects']).map((section) => section.section)
    expect(employeeSections.indexOf('My Self-Service')).toBeLessThan(employeeSections.indexOf('People'))
  })

  it('gates announcement reading and management independently', () => {
    const userPaths = (permissions: string[], roles: Parameters<typeof getPermittedNav>[1]) =>
      getPermittedNav(permissions, roles).flatMap((section) => section.items.map((item) => item.path))
    const staff = userPaths(['announcements.read'], ['employee'])
    expect(staff).toContain('/my/announcements')
    expect(staff).not.toContain('/people/announcements')
    expect(userPaths(['announcements.read', 'announcements.manage'], ['hr_admin'])).toContain('/people/announcements')
    expect(userPaths(['announcements.read', 'announcements.manage'], ['service_monitor'])).not.toContain('/my/announcements')
  })

  it('correctly gates navigation for an HR Admin', () => {
    const hrPermissions = [
      'employees.read',
      'leave.manage',
      'performance.manage',
      'training.manage',
      'employees.manage_setup',
      'payroll.read',
      'staff_advances.manage',
      'payroll.prepare',
      'payroll.export',
      'reports.view',
    ]
    const nav = getPermittedNav(hrPermissions, ['hr_admin'])
    const sectionNames = nav.map((n) => n.section)

    expect(sectionNames).toEqual(['Home', 'Finance', 'System', 'People', 'My Self-Service'])
    expect(sectionNames).not.toContain('Inventory')
    expect(sectionNames).not.toContain('Custody')
    expect(nav.find((n) => n.section === 'My Self-Service')?.defaultCollapsed).toBe(true)
  })

  it('correctly gates navigation for a Warehouse Manager', () => {
    const warehousePermissions = [
      'inventory.read',
      'inventory.approve',
      'inventory.request',
      'inventory.receipt',
      'inventory.adjust',
      'inventory.issue',
      'projects.read_operational',
      'reports.view',
    ]
    const nav = getPermittedNav(warehousePermissions, ['warehouse_manager'])
    const sectionNames = nav.map((n) => n.section)

    expect(sectionNames).toEqual(['Home', 'Inventory', 'Custody', 'Operations', 'System', 'My Self-Service'])
    expect(sectionNames).not.toContain('People')
    expect(sectionNames).not.toContain('Finance')
    expect(nav.find((n) => n.section === 'Custody')?.items.map((i) => i.path)).toEqual([
      '/custody/returns',
      '/custody/issued',
    ])
  })

  it('places the MD’s complete Inventory menu under Inventory with the overview first', () => {
    const nav = getPermittedNav(['inventory.read', 'inventory.read_all', 'router_float.read'], ['managing_director'])
    expect(nav.find(({ section }) => section === 'Inventory')?.items.map(({ path }) => path)).toEqual([
      '/inventory', '/inventory/motorbikes', '/inventory/consumables', '/inventory/equipment', '/inventory/requests',
      '/inventory/receiving', '/inventory/ledger', '/inventory/router-float',
    ])
    expect(nav.find(({ section }) => section === 'Custody')?.items.map(({ path }) => path)).toEqual([
      '/custody/returns', '/custody/issued',
    ])
    expect(nav.flatMap(({ items }) => items.map(({ path }) => path))).not.toContain('/inventory/bulk')
  })

  it('keeps receipt history and custody outside an ordinary project reader’s menu', () => {
    const nav = getPermittedNav(['inventory.read', 'inventory.request'], ['project_manager'])
    const paths = nav.flatMap(({ items }) => items.map(({ path }) => path))
    expect(paths).toContain('/inventory')
    expect(paths).not.toContain('/inventory/receiving')
    expect(paths).not.toContain('/custody/issued')
  })

  it('orders operational sections first for Fixed Internet, Tower, and Admin roles with My Self-Service collapsed last', () => {
    const deskNav = getPermittedNav(
      ['service_requests.intake', 'service_requests.read', 'service_requests.report_provider'],
      ['service_desk'],
    )
    expect(deskNav.map((n) => n.section)).toEqual(['Home', 'Service Ops', 'Inventory', 'My Self-Service'])
    expect(deskNav[1].items.map((i) => i.path).slice(0, 2)).toEqual([
      '/services/intake',
      '/services/dispatch',
    ])
    expect(deskNav[2].items.map((i) => i.path)).toContain('/inventory/motorbikes')
    expect(deskNav[3].defaultCollapsed).toBe(true)

    const coordNav = getPermittedNav(
      [
        'service_requests.read',
        'service_requests.dispatch',
        'service_requests.monitor',
        'service_requests.intake',
        'router_float.read',
      ],
      ['service_coordinator'],
    )
    expect(coordNav.map((n) => n.section)).toEqual(['Home', 'Service Ops', 'Inventory', 'My Self-Service'])
    expect(coordNav[1].items.map((i) => i.path).slice(0, 3)).toEqual([
      '/services/dispatch',
      '/services/monitor',
      '/services/intake',
    ])
    expect(coordNav[2].items.map((i) => i.path)).toContain('/inventory/motorbikes')
    expect(coordNav[3].defaultCollapsed).toBe(true)

    const techNav = getPermittedNav(
      ['service_visits.read_assigned', 'service_visits.work_assigned'],
      ['service_technician'],
    )
    expect(techNav.map((n) => n.section)).toEqual(['Home', 'Service Ops', 'Inventory', 'My Self-Service'])
    expect(techNav[1].items.map((i) => i.path)).toEqual([
      '/services/my-jobs',
      '/services',
    ])
    expect(techNav[2].items.map((i) => i.path)).toEqual(['/inventory/motorbikes'])
    expect(techNav[3].defaultCollapsed).toBe(true)

    const adminNav = getPermittedNav(
      ['users.read', 'company.manage', 'audit.read', 'employees.read', 'projects.read_all'],
      ['super_admin'],
    )
    expect(adminNav.map((n) => n.section)).toEqual(['Home', 'System', 'Operations', 'People', 'My Self-Service'])
    expect(adminNav[1].items.map((i) => i.path)).toEqual([
      '/system/users',
      '/system/settings',
      '/system/audit',
    ])
  })

  it('shows stock requests for warehouse staff with only issue permission', () => {
    const sections = getPermittedNav(['inventory.issue'], ['warehouse_manager'])
    expect(sections.flatMap((section) => section.items.map((item) => item.path))).toContain('/inventory/requests')
  })

  it('omits empty sections when no items are permitted in that section', () => {
    const nav = getPermittedNav([])
    const sectionNames = nav.map((n) => n.section)
    expect(sectionNames).toEqual(['Home', 'My Self-Service'])
  })

  it('aligns Project Cash and Projects nav with DEF-01 and Launch projects.read grants', () => {
    const coordNav = getPermittedNav(['cash_advances.request', 'projects.read'], ['coordinator'])
    const coordPaths = coordNav.flatMap((s) => s.items).map((i) => i.path)
    expect(coordPaths).toContain('/ops/projects')
    expect(coordPaths).toContain('/ops/cash')

    const cfoNav = getPermittedNav(['cash_advances.view_all', 'cash_advances.manage'], ['cfo'])
    expect(cfoNav.flatMap((s) => s.items).map((i) => i.path)).toContain('/ops/cash')

    const superAdminNav = getPermittedNav(['cash_advances.manage', 'projects.read_all'], ['super_admin'])
    expect(superAdminNav.flatMap((s) => s.items).map((i) => i.path)).not.toContain('/ops/cash')
  })

  it('gates Batch 4 Attendance self-service and team/HR register routes accurately', () => {
    const employeePaths = getPermittedNav(['attendance.clock_self', 'attendance.read_self'], ['employee'])
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(employeePaths).toContain('/my/attendance')
    expect(employeePaths).not.toContain('/people/attendance')

    const pmPaths = getPermittedNav(
      ['attendance.clock_self', 'attendance.read_self', 'attendance.team_review'],
      ['project_manager'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(pmPaths).toContain('/my/attendance')
    expect(pmPaths).toContain('/people/attendance')

    const mdPaths = getPermittedNav(
      ['attendance.clock_self', 'attendance.read_self', 'attendance.read_all'],
      ['managing_director'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(mdPaths).toContain('/people/attendance')
  })

  it('gates Batch 5 Field Services nav and strictly isolates service_monitor accounts', () => {
    const deskNav = getPermittedNav(
      ['service_requests.intake', 'service_requests.read', 'service_requests.report_provider', 'service_visits.read_assigned', 'attendance.clock_self'],
      ['service_desk'],
    )
    const deskPaths = deskNav.flatMap((s) => s.items).map((i) => i.path)
    expect(deskPaths).toContain('/services')
    expect(deskPaths).toContain('/services/intake')
    expect(deskPaths).toContain('/services/dispatch')
    expect(deskPaths).toContain('/services/my-jobs')
    expect(deskPaths).toContain('/my/attendance')
    expect(deskPaths).not.toContain('/services/monitor')

    const monitorNav = getPermittedNav(['service_requests.monitor', 'service_alerts.read'], ['service_monitor'])
    const monitorPaths = monitorNav.flatMap((s) => s.items).map((i) => i.path)
    expect(monitorPaths).toEqual(['/services/monitor'])
  })

  it('gates Batch 7D health insurance and personal reimbursements nav and excludes service_monitor', () => {
    const empNav = getPermittedNav(['insurance.read_self', 'reimbursements.read_self'], ['employee'])
    const empPaths = empNav.flatMap((s) => s.items).map((i) => i.path)
    expect(empPaths).toContain('/my/insurance')
    expect(empPaths).toContain('/my/reimbursements')
    expect(empPaths).not.toContain('/people/insurance')
    expect(empPaths).not.toContain('/finance/reimbursements')

    const cfoNav = getPermittedNav(
      ['insurance.read', 'insurance.read_self', 'reimbursements.read_all', 'reimbursements.review', 'reimbursements.pay', 'reimbursements.read_self'],
      ['cfo'],
    )
    const cfoPaths = cfoNav.flatMap((s) => s.items).map((i) => i.path)
    expect(cfoPaths).toContain('/people/insurance')
    expect(cfoPaths).toContain('/finance/reimbursements')

    const monitorNav = getPermittedNav(
      ['service_requests.monitor', 'insurance.read', 'reimbursements.read_all'],
      ['service_monitor'],
    )
    const monitorPaths = monitorNav.flatMap((s) => s.items).map((i) => i.path)
    expect(monitorPaths).toEqual(['/services/monitor'])
  })

  it('gates Router Float Pass 1 routes across warehouse, service coordinator, service technicians, and tower roles', () => {
    const whPaths = getPermittedNav(
      ['inventory.read', 'inventory.receipt', 'inventory.issue', 'router_float.read'],
      ['warehouse_manager'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(whPaths).toContain('/inventory/router-float')
    expect(whPaths).not.toContain('/services/my-float')

    const svcCoordPaths = getPermittedNav(
      ['service_requests.read', 'router_float.read', 'service_visits.work_assigned'],
      ['service_coordinator'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(svcCoordPaths).toContain('/inventory/router-float')
    expect(svcCoordPaths).toContain('/services/my-float')

    const techPaths = getPermittedNav(
      ['service_visits.read_assigned', 'service_visits.work_assigned'],
      ['service_technician'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(techPaths).not.toContain('/services/my-float')
    expect(techPaths).not.toContain('/inventory/router-float')

    const towerCoordPaths = getPermittedNav(
      ['projects.read', 'daily_updates.create', 'inventory.read', 'inventory.request', 'cash_advances.request'],
      ['coordinator'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(towerCoordPaths).not.toContain('/services/my-float')
    expect(towerCoordPaths).not.toContain('/inventory/router-float')

    const towerPmPaths = getPermittedNav(
      ['projects.read', 'inventory.read', 'inventory.request', 'service_requests.read'],
      ['project_manager'],
    )
      .flatMap((s) => s.items)
      .map((i) => i.path)
    expect(towerPmPaths).not.toContain('/inventory/router-float')
  })
})
