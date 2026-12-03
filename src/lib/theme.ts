import { useEffect, useState } from 'react'

export type ThemePreference = 'system' | 'light' | 'dark'
export type ResolvedTheme = 'light' | 'dark'

const THEME_STORAGE_KEY = 'onehub-theme'
const THEME_CHANGE_EVENT = 'onehub-theme-change'

function readSystemDark(): boolean {
  if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') {
    return false
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function getStoredThemePreference(): ThemePreference {
  if (typeof window === 'undefined') return 'system'
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY)
    if (raw === 'light' || raw === 'dark') return raw
  } catch {
    // Storage access can be blocked in private contexts.
  }
  return 'system'
}

export function resolveTheme(preference: ThemePreference): ResolvedTheme {
  if (preference === 'dark') return 'dark'
  if (preference === 'light') return 'light'
  return readSystemDark() ? 'dark' : 'light'
}

export function applyThemePreference(preference: ThemePreference): ResolvedTheme {
  const resolved = resolveTheme(preference)
  if (typeof document !== 'undefined') {
    document.documentElement.classList.toggle('dark', resolved === 'dark')
    const meta = document.querySelector<HTMLMetaElement>('meta[name="color-scheme"]')
    if (meta) {
      meta.content = preference === 'system' ? 'light dark' : preference
    }
  }
  return resolved
}

export function setStoredThemePreference(preference: ThemePreference): ResolvedTheme {
  if (typeof window !== 'undefined') {
    try {
      if (preference === 'system') {
        window.localStorage.removeItem(THEME_STORAGE_KEY)
      } else {
        window.localStorage.setItem(THEME_STORAGE_KEY, preference)
      }
    } catch {
      // Still apply in-memory when persistence is blocked.
    }
    const resolved = applyThemePreference(preference)
    window.dispatchEvent(new Event(THEME_CHANGE_EVENT))
    return resolved
  }
  return applyThemePreference(preference)
}

export function useThemePreference() {
  const [preference, setPreferenceState] = useState<ThemePreference>(() => getStoredThemePreference())
  const [systemDark, setSystemDark] = useState<boolean>(() => readSystemDark())

  useEffect(() => {
    applyThemePreference(preference)
  }, [preference, systemDark])

  useEffect(() => {
    if (typeof window === 'undefined') return undefined

    const media =
      typeof window.matchMedia === 'function'
        ? window.matchMedia('(prefers-color-scheme: dark)')
        : null

    const onMediaChange = (event: MediaQueryListEvent) => {
      setSystemDark(event.matches)
    }
    const onThemeSync = () => {
      setPreferenceState(getStoredThemePreference())
    }
    const onStorage = (event: StorageEvent) => {
      if (event.key === THEME_STORAGE_KEY || event.key === null) {
        setPreferenceState(getStoredThemePreference())
      }
    }

    media?.addEventListener?.('change', onMediaChange)
    window.addEventListener(THEME_CHANGE_EVENT, onThemeSync)
    window.addEventListener('storage', onStorage)

    return () => {
      media?.removeEventListener?.('change', onMediaChange)
      window.removeEventListener(THEME_CHANGE_EVENT, onThemeSync)
      window.removeEventListener('storage', onStorage)
    }
  }, [])

  const setPreference = (next: ThemePreference) => {
    setPreferenceState(next)
    setStoredThemePreference(next)
  }

  const toggleExplicitTheme = () => {
    const currentlyDark = resolveTheme(preference) === 'dark'
    const target: ResolvedTheme = currentlyDark ? 'light' : 'dark'
    const nextPref: ThemePreference = target === (systemDark ? 'dark' : 'light') ? 'system' : target
    setPreference(nextPref)
  }

  const systemTheme: ResolvedTheme = systemDark ? 'dark' : 'light'

  return {
    preference,
    resolvedTheme: resolveTheme(preference),
    systemTheme,
    setPreference,
    toggleExplicitTheme,
  }
}
