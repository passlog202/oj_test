export function avatarUrl(value: string | null | undefined) {
  try {
    const url = new URL(value ?? '')
    if (['https:', 'http:'].includes(url.protocol) && !url.username && !url.password)
      return url.href
  } catch {
    return undefined
  }
  return undefined
}
