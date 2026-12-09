import type { ComponentType } from 'react'
import {
  Banknote,
  Bike,
  Briefcase,
  Calendar,
  CalendarCheck,
  Clock,
  Coins,
  FileText,
  FolderKanban,
  Headphones,
  Home,
  Inbox,
  Key,
  MoreHorizontal,
  Package,
  Receipt,
  Router,
  Send,
  Settings,
  User,
  Users,
} from 'lucide-react'
import { primaryWorkRole, type UserRole } from './modules'
import {
  getPermittedNav,
  isItemPermitted,
  isMonitorOnlyAccount,
  NAV_ITEMS,
  type NavItem,
} from './navigation'

export interface PhoneTab {
  key: string
  label: string
  path: string
  icon: ComponentType<{ className?: string }>
}

interface PhoneTabCandidate {
  key: string
  navKey?: string
  label: string
  path: string
  icon: ComponentType<{ className?: string }>
}

const HOME_CANDIDATE: PhoneTabCandidate = {
  key: 'home',
  navKey: 'dashboard',
  label: 'Home',
  path: '/dashboard',
  icon: Home,
}

const PROFILE_CANDIDATE: PhoneTabCandidate = {
  key: 'profile',
  label: 'Profile',
  path: '/profile',
  icon: User,
}

const ROLE_PHONE_MIDDLE_TABS: Partial<Record<UserRole, PhoneTabCandidate[]>> = {
  service_technician: [
    { key: 'jobs', navKey: 'service-my-jobs', label: 'Jobs', path: '/services/my-jobs', icon: Briefcase },
    { key: 'equipment', navKey: 'my-equipment', label: 'Equipment', path: '/my/assets', icon: Package },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  service_desk: [
    { key: 'queue', navKey: 'service-intake', label: 'Queue', path: '/services/intake', icon: Inbox },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  service_coordinator: [
    { key: 'dispatch', navKey: 'service-dispatch', label: 'Dispatch', path: '/services/dispatch', icon: Send },
    { key: 'bike', navKey: 'service-motorbikes', label: 'Bike', path: '/inventory/motorbikes', icon: Bike },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  service_dispatch_backup: [
    { key: 'dispatch', navKey: 'service-dispatch', label: 'Dispatch', path: '/services/dispatch', icon: Send },
    { key: 'bike', navKey: 'service-motorbikes', label: 'Bike', path: '/inventory/motorbikes', icon: Bike },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  coordinator: [
    { key: 'projects', navKey: 'projects', label: 'Projects', path: '/ops/projects', icon: FolderKanban },
    { key: 'cash', navKey: 'cash', label: 'Cash', path: '/ops/cash', icon: Coins },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  project_manager: [
    { key: 'projects', navKey: 'projects', label: 'Projects', path: '/ops/projects', icon: FolderKanban },
    { key: 'cash', navKey: 'cash', label: 'Cash', path: '/ops/cash', icon: Coins },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  warehouse_manager: [
    { key: 'stock', navKey: 'inventory', label: 'Stock', path: '/inventory', icon: Package },
    { key: 'requests', navKey: 'requests', label: 'Requests', path: '/inventory/requests', icon: Headphones },
    { key: 'float', navKey: 'router-float', label: 'Float', path: '/inventory/router-float', icon: Router },
  ],
  hr_admin: [
    { key: 'people', navKey: 'employees', label: 'People', path: '/people/employees', icon: Users },
    { key: 'attendance', navKey: 'attendance', label: 'Attendance', path: '/people/attendance', icon: CalendarCheck },
    { key: 'leave', navKey: 'leave', label: 'Leave', path: '/people/leave', icon: Calendar },
  ],
  cfo: [
    { key: 'payroll', navKey: 'payroll', label: 'Payroll', path: '/finance/payroll', icon: Banknote },
    { key: 'cash', navKey: 'cash', label: 'Cash', path: '/ops/cash', icon: Coins },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  managing_director: [
    { key: 'projects', navKey: 'projects', label: 'Projects', path: '/ops/projects', icon: FolderKanban },
    { key: 'reports', navKey: 'reports', label: 'Reports', path: '/system/reports', icon: FileText },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  super_admin: [
    { key: 'users', navKey: 'users', label: 'Users', path: '/system/users', icon: Key },
    { key: 'settings', navKey: 'settings', label: 'Settings', path: '/system/settings', icon: Settings },
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
  ],
  employee: [
    { key: 'attendance', navKey: 'my-attendance', label: 'Attendance', path: '/my/attendance', icon: Clock },
    { key: 'leave', navKey: 'my-leave', label: 'Leave', path: '/my/leave', icon: Calendar },
    { key: 'pay', navKey: 'my-payslips', label: 'Pay', path: '/my/payslips', icon: Receipt },
  ],
}

function isCandidatePermitted(
  candidate: PhoneTabCandidate,
  permissionKeys: readonly string[],
  roleKeys?: readonly UserRole[],
): boolean {
  if (!candidate.navKey) return true
  const navItem = NAV_ITEMS.find((item) => item.key === candidate.navKey)
  if (!navItem) return false
  return isItemPermitted(navItem, permissionKeys, roleKeys)
}

export function getPhoneTabs(
  permissionKeys: readonly string[],
  roleKeys?: readonly UserRole[],
): PhoneTab[] {
  if (isMonitorOnlyAccount(roleKeys)) return []

  const primaryRole = primaryWorkRole(roleKeys ?? [])
  const middle =
    (primaryRole ? ROLE_PHONE_MIDDLE_TABS[primaryRole] : undefined) ??
    ROLE_PHONE_MIDDLE_TABS.employee ??
    []

  const result: PhoneTab[] = []
  if (isCandidatePermitted(HOME_CANDIDATE, permissionKeys, roleKeys)) {
    result.push({
      key: HOME_CANDIDATE.key,
      label: HOME_CANDIDATE.label,
      path: HOME_CANDIDATE.path,
      icon: HOME_CANDIDATE.icon,
    })
  }

  for (const candidate of middle) {
    if (result.length >= 4) break
    if (!isCandidatePermitted(candidate, permissionKeys, roleKeys)) continue
    if (result.some((tab) => tab.path === candidate.path)) continue
    result.push({
      key: candidate.key,
      label: candidate.label,
      path: candidate.path,
      icon: candidate.icon,
    })
  }

  const isTechnician = primaryRole === 'service_technician'
  result.push({
    key: PROFILE_CANDIDATE.key,
    label: isTechnician ? 'More' : PROFILE_CANDIDATE.label,
    path: PROFILE_CANDIDATE.path,
    icon: isTechnician ? MoreHorizontal : PROFILE_CANDIDATE.icon,
  })

  return result
}

export function getPhoneWorkTools(
  permissionKeys: readonly string[],
  roleKeys?: readonly UserRole[],
): NavItem[] {
  if (isMonitorOnlyAccount(roleKeys)) return []

  const tabs = getPhoneTabs(permissionKeys, roleKeys)
  const tabPaths = new Set(tabs.map((tab) => tab.path))
  const sections = getPermittedNav(permissionKeys, roleKeys)

  const seenPaths = new Set<string>()
  const tools: NavItem[] = []
  for (const section of sections) {
    for (const item of section.items) {
      if (item.path === '/dashboard') continue
      if (tabPaths.has(item.path)) continue
      if (seenPaths.has(item.path)) continue
      seenPaths.add(item.path)
      tools.push(item)
    }
  }
  return tools
}

export interface PhoneChromeState {
  isTabRoot: boolean
  activeTabPath: string | null
  fallbackBackPath: string
  headerTitle: string
}

const DETAIL_TITLES: Array<{ test: (path: string) => boolean; title: string; parentPaths: string[] }> = [
  { test: (p) => p === '/services/intake/new', title: 'New Ticket', parentPaths: ['/services/intake'] },
  { test: (p) => p.startsWith('/services/requests/'), title: 'Ticket Details', parentPaths: ['/services/my-jobs', '/services/intake', '/services/dispatch'] },
  { test: (p) => p.startsWith('/services/my-float'), title: 'My Router Float', parentPaths: ['/services/my-jobs', '/dashboard'] },
  { test: (p) => p.startsWith('/services/dispatch'), title: 'Dispatch Queue', parentPaths: ['/services/dispatch', '/services/intake'] },
  { test: (p) => p.startsWith('/services/monitor'), title: 'Operations Monitor', parentPaths: ['/services/dispatch', '/dashboard'] },
  { test: (p) => p === '/services', title: 'Service Overview', parentPaths: ['/dashboard'] },
  { test: (p) => p === '/my/profile', title: 'Employee Details', parentPaths: ['/profile'] },
  { test: (p) => p === '/my', title: 'My Workspace', parentPaths: ['/profile', '/dashboard'] },
  { test: (p) => p.startsWith('/my/leave'), title: 'My Leave', parentPaths: ['/my/leave', '/profile'] },
  { test: (p) => p.startsWith('/my/payslips'), title: 'My Pay', parentPaths: ['/my/payslips', '/profile'] },
  { test: (p) => p.startsWith('/my/advances'), title: 'My Advances', parentPaths: ['/profile'] },
  { test: (p) => p.startsWith('/my/assets'), title: 'My Equipment', parentPaths: ['/profile'] },
  { test: (p) => p.startsWith('/my/reimbursements'), title: 'Reimbursements', parentPaths: ['/profile'] },
  { test: (p) => p.startsWith('/my/announcements'), title: 'Announcements', parentPaths: ['/profile'] },
  { test: (p) => p.startsWith('/projects/') || p.startsWith('/tracker/'), title: 'Project Workspace', parentPaths: ['/ops/projects'] },
  { test: (p) => p.startsWith('/ops/cash/'), title: 'Cash Advance', parentPaths: ['/ops/cash'] },
  { test: (p) => p.startsWith('/people/employees/'), title: 'Employee Record', parentPaths: ['/people/employees'] },
  { test: (p) => p.startsWith('/finance/payroll/'), title: 'Payroll Run', parentPaths: ['/finance/payroll'] },
  { test: (p) => p.startsWith('/inventory/requests/'), title: 'Stock Request', parentPaths: ['/inventory/requests'] },
  { test: (p) => p.startsWith('/inventory/router-float'), title: 'Router Float', parentPaths: ['/inventory/router-float', '/inventory'] },
  { test: (p) => p.startsWith('/inventory/motorbikes') || p.startsWith('/services/motorbikes'), title: 'Motorbikes', parentPaths: ['/inventory', '/profile'] },
  { test: (p) => p.startsWith('/inventory'), title: 'Inventory', parentPaths: ['/inventory'] },
  { test: (p) => p.startsWith('/system/settings'), title: 'Company Settings', parentPaths: ['/system/settings', '/profile'] },
]

export function resolvePhoneChrome(
  pathname: string,
  tabs: readonly PhoneTab[],
  options?: { isMonitorOnly?: boolean },
): PhoneChromeState {
  if (options?.isMonitorOnly) {
    const isRoot = pathname === '/services/monitor'
    return {
      isTabRoot: isRoot,
      activeTabPath: null,
      fallbackBackPath: '/services/monitor',
      headerTitle: isRoot ? 'Operations Monitor' : 'OneHub',
    }
  }

  const exactTab = tabs.find((tab) => tab.path === pathname)
  if (exactTab) {
    return {
      isTabRoot: true,
      activeTabPath: exactTab.path,
      fallbackBackPath: exactTab.path,
      headerTitle: exactTab.key === 'home' ? 'OneHub' : exactTab.label,
    }
  }

  for (const entry of DETAIL_TITLES) {
    if (!entry.test(pathname)) continue
    const matchedTab = entry.parentPaths
      .map((candidate) => tabs.find((tab) => tab.path === candidate))
      .find(Boolean)
    return {
      isTabRoot: false,
      activeTabPath: matchedTab?.path ?? null,
      fallbackBackPath: matchedTab?.path ?? tabs[0]?.path ?? '/dashboard',
      headerTitle: entry.title,
    }
  }

  const matchedByPrefix = tabs.find((tab) => tab.path !== '/dashboard' && pathname.startsWith(`${tab.path}/`))
  const navMatch = NAV_ITEMS.find((item) => item.path === pathname || pathname.startsWith(`${item.path}/`))

  return {
    isTabRoot: false,
    activeTabPath: matchedByPrefix?.path ?? null,
    fallbackBackPath: matchedByPrefix?.path ?? tabs[0]?.path ?? '/dashboard',
    headerTitle: navMatch?.label ?? 'OneHub',
  }
}
