import { computed, onMounted, onUnmounted, ref, watchEffect } from 'vue'

export type ThemePreference = 'auto' | 'light' | 'dark'

const STORAGE_KEY = 'oj-theme-preference'

function readStoredPreference(): ThemePreference {
  try {
    const raw = localStorage.getItem(STORAGE_KEY)
    if (raw === 'light' || raw === 'dark' || raw === 'auto') return raw
  } catch {
    // Ignore storage access failures in restricted environments.
  }
  return 'auto'
}

const preference = ref<ThemePreference>(readStoredPreference())
const systemDark = ref(
  typeof window !== 'undefined' && typeof window.matchMedia === 'function'
    ? window.matchMedia('(prefers-color-scheme: dark)').matches
    : false,
)

let listenerCount = 0
let mediaQuery: MediaQueryList | null = null

function handleMediaChange(event: MediaQueryListEvent) {
  systemDark.value = event.matches
}

export const isDark = computed(() =>
  preference.value === 'auto' ? systemDark.value : preference.value === 'dark',
)

function syncDocumentTheme() {
  if (typeof document === 'undefined') return
  const root = document.documentElement
  if (preference.value === 'auto') {
    delete root.dataset.theme
  } else {
    root.dataset.theme = preference.value
  }
}

export function useThemeMode() {
  onMounted(() => {
    if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
      if (!mediaQuery) {
        mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
      }
      systemDark.value = mediaQuery.matches
      if (listenerCount === 0) {
        mediaQuery.addEventListener('change', handleMediaChange)
      }
      listenerCount++
    }
    syncDocumentTheme()
  })

  onUnmounted(() => {
    listenerCount = Math.max(0, listenerCount - 1)
    if (listenerCount === 0 && mediaQuery) {
      mediaQuery.removeEventListener('change', handleMediaChange)
    }
  })

  watchEffect(() => {
    syncDocumentTheme()
  })

  function cycleTheme() {
    const order: ThemePreference[] = ['auto', 'light', 'dark']
    const next = order[(order.indexOf(preference.value) + 1) % order.length] ?? 'auto'
    preference.value = next
    try {
      localStorage.setItem(STORAGE_KEY, next)
    } catch {
      // Ignore storage access failures.
    }
  }

  return {
    preference,
    isDark,
    cycleTheme,
  }
}
