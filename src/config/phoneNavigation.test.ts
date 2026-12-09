import { describe, expect, it } from 'vitest'
import { getPhoneTabs, getPhoneWorkTools, resolvePhoneChrome } from './phoneNavigation'
import { MOCK_ROLE_PERMISSIONS } from '@/components/patterns/DevRoleSwitcher'

describe('phoneNavigation', () => {
  it('gives technicians Home · Jobs · Equipment · Attendance · More and keeps Bike in More / Work tools', () => {
    const perms = MOCK_ROLE_PERMISSIONS.service_technician
    const tabs = getPhoneTabs(perms, ['service_technician'])

    expect(tabs.map((t) => [t.label, t.path])).toEqual([
      ['Home', '/dashboard'],
      ['Jobs', '/services/my-jobs'],
      ['Equipment', '/my/assets'],
      ['Attendance', '/my/attendance'],
      ['More', '/profile'],
    ])

    const workTools = getPhoneWorkTools(perms, ['service_technician'])
    expect(workTools.map(({ path }) => path)).toContain('/inventory/motorbikes')
    expect(workTools.map(({ path }) => path)).not.toContain('/my/assets')
    expect(workTools.map(({ path }) => path)).not.toContain('/services/my-float')
    expect(workTools.some((item) => item.path === '/services/my-jobs')).toBe(false)
    expect(workTools.some((item) => item.path === '/my/attendance')).toBe(false)

    const equipChrome = resolvePhoneChrome('/my/assets', tabs)
    expect(equipChrome.isTabRoot).toBe(true)
    expect(equipChrome.activeTabPath).toBe('/my/assets')
    expect(equipChrome.headerTitle).toBe('Equipment')
  })

  it('gives Service Desk Home · Queue · Attendance · Profile', () => {
    const perms = MOCK_ROLE_PERMISSIONS.service_desk
    const tabs = getPhoneTabs(perms, ['service_desk'])

    expect(tabs.map((t) => [t.label, t.path])).toEqual([
      ['Home', '/dashboard'],
      ['Queue', '/services/intake'],
      ['Attendance', '/my/attendance'],
      ['Profile', '/profile'],
    ])

    const workTools = getPhoneWorkTools(perms, ['service_desk'])
    expect(workTools.some((item) => item.path === '/services/dispatch')).toBe(true)
    expect(workTools.some((item) => item.path === '/services/intake')).toBe(false)
  })

  it('includes My Training and My Performance in Work tools for general employees', () => {
    const perms = MOCK_ROLE_PERMISSIONS.employee
    const tabs = getPhoneTabs(perms, ['employee'])
    expect(tabs.map((t) => t.label)).toEqual(['Home', 'Attendance', 'Leave', 'Pay', 'Profile'])

    const workTools = getPhoneWorkTools(perms, ['employee'])
    const labels = workTools.map((item) => item.label)
    expect(labels).toEqual([
      'My Workspace',
      'My Advances',
      'My Performance',
      'My Training',
      'Announcements',
      'My Insurance',
      'My Reimbursements',
    ])

    const withEquipment = getPhoneWorkTools([...perms, 'equipment_requests.read_self'], ['employee'])
    expect(withEquipment.map((item) => item.label)).toContain('My Equipment')
  })

  it('keeps monitor-only Back pointed at Operations Monitor without staff bottom tabs', () => {
    const perms = MOCK_ROLE_PERMISSIONS.service_monitor
    const tabs = getPhoneTabs(perms, ['service_monitor'])
    expect(tabs).toEqual([])
    expect(getPhoneWorkTools(perms, ['service_monitor'])).toEqual([])

    const monitorRoot = resolvePhoneChrome('/services/monitor', tabs, { isMonitorOnly: true })
    expect(monitorRoot.isTabRoot).toBe(true)
    expect(monitorRoot.fallbackBackPath).toBe('/services/monitor')
    expect(monitorRoot.headerTitle).toBe('Operations Monitor')

    const monitorSub = resolvePhoneChrome('/profile', tabs, { isMonitorOnly: true })
    expect(monitorSub.isTabRoot).toBe(false)
    expect(monitorSub.fallbackBackPath).toBe('/services/monitor')
  })

  it('shows Back on detail routes and highlights the parent tab', () => {
    const deskTabs = getPhoneTabs(MOCK_ROLE_PERMISSIONS.service_desk, ['service_desk'])
    const newReqChrome = resolvePhoneChrome('/services/intake/new', deskTabs)
    expect(newReqChrome.isTabRoot).toBe(false)
    expect(newReqChrome.activeTabPath).toBe('/services/intake')
    expect(newReqChrome.fallbackBackPath).toBe('/services/intake')
    expect(newReqChrome.headerTitle).toBe('New Ticket')

    const techTabs = getPhoneTabs(MOCK_ROLE_PERMISSIONS.service_technician, ['service_technician'])
    const jobDetailChrome = resolvePhoneChrome('/services/requests/123', techTabs)
    expect(jobDetailChrome.isTabRoot).toBe(false)
    expect(jobDetailChrome.activeTabPath).toBe('/services/my-jobs')
    expect(jobDetailChrome.fallbackBackPath).toBe('/services/my-jobs')
    expect(jobDetailChrome.headerTitle).toBe('Ticket Details')

    const rootChrome = resolvePhoneChrome('/dashboard', techTabs)
    expect(rootChrome.isTabRoot).toBe(true)
    expect(rootChrome.activeTabPath).toBe('/dashboard')
    expect(rootChrome.headerTitle).toBe('OneHub')
  })
})
