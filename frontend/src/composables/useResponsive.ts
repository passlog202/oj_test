import { useMediaQuery } from '@vueuse/core'

export function useResponsive() {
  const isMobile = useMediaQuery('(max-width: 767px)')
  const isCompact = useMediaQuery('(max-width: 1023px)')
  return { isMobile, isCompact }
}
