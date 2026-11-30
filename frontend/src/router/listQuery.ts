import type { LocationQueryValue } from 'vue-router'

export function queryText(value: LocationQueryValue | LocationQueryValue[] | undefined) {
  return typeof value === 'string' ? value.trim() : ''
}

export function queryPage(value: LocationQueryValue | LocationQueryValue[] | undefined) {
  const raw = queryText(value)
  const page = Number(raw)
  return /^[1-9][0-9]*$/.test(raw) && page <= 2147483647 ? page : 1
}
