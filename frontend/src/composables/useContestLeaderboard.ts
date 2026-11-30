import { onBeforeUnmount, ref, watch, type Ref } from 'vue'
import { contestError, getContestLeaderboard, type ContestLeaderboard } from '../api/contests'

export function useContestLeaderboard(id: string, enabled: Ref<boolean>, admin: Ref<boolean>) {
  const page = ref(1)
  const board = ref<ContestLeaderboard>()
  const error = ref('')
  const refreshing = ref(false)
  let controller: AbortController | undefined
  let timer: ReturnType<typeof setTimeout> | undefined

  function stop() {
    controller?.abort()
    clearTimeout(timer)
    refreshing.value = false
  }

  async function refresh() {
    if (!enabled.value) return
    stop()
    const request = new AbortController()
    controller = request
    refreshing.value = true
    try {
      const data = await getContestLeaderboard(id, page.value, admin.value, request.signal)
      if (request.signal.aborted) return
      const lastPage = Math.max(1, Math.ceil(data.total / data.pageSize))
      if (page.value > lastPage) page.value = lastPage
      else board.value = data
      error.value = ''
    } catch (cause) {
      if (!request.signal.aborted) error.value = contestError(cause)
    } finally {
      if (!request.signal.aborted) {
        refreshing.value = false
        timer = setTimeout(refresh, 3000)
      }
    }
  }

  watch(
    [enabled, admin, page],
    () => {
      stop()
      board.value = undefined
      error.value = ''
      void refresh()
    },
    { immediate: true, flush: 'sync' },
  )
  onBeforeUnmount(stop)

  return { board, page, error, refreshing, refresh }
}
