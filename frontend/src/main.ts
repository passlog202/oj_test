import { createApp } from 'vue'
import { createPinia } from 'pinia'
import App from './App.vue'
import { RouteResourceError, router } from './router'
import { reportError } from './utils/diagnostics'
import '@fontsource-variable/inter'
import '@fontsource-variable/noto-sans-sc'
import '@fontsource-variable/jetbrains-mono'
import './style.css'

const recovery = document.getElementById('startup-recovery')
const notice = document.getElementById('runtime-notice')
const app = createApp(App)
let mounted = false

function showRecovery() {
  if (mounted) {
    mounted = false
    app.unmount()
  }
  if (recovery) recovery.hidden = false
}

window.addEventListener('error', (event) => {
  if (
    event instanceof ErrorEvent &&
    event.isTrusted &&
    (event.error === null || event.error === undefined) &&
    (event.message === 'ResizeObserver loop completed with undelivered notifications.' ||
      event.message === 'ResizeObserver loop limit exceeded')
  )
    return
  if (
    event instanceof ErrorEvent &&
    reportError('script-error', event.error ?? event) &&
    notice &&
    mounted
  )
    notice.hidden = false
})
window.addEventListener('unhandledrejection', (event) => {
  event.preventDefault()
  if (reportError('unhandled-rejection', event.reason) && notice && mounted) notice.hidden = false
})
window.addEventListener('vite:preloadError', (event) => {
  reportError('resource-error', (event as Event & { payload?: unknown }).payload ?? event)
})
document.querySelector('#runtime-notice button')?.addEventListener('click', () => {
  if (notice) notice.hidden = true
})
app.config.errorHandler = (cause) => {
  reportError('app-error', cause)
  queueMicrotask(showRecovery)
}
async function start() {
  try {
    app.use(createPinia()).use(router)
    await router.isReady()
    app.mount('#app')
    mounted = true
    if (recovery) recovery.hidden = true
  } catch (cause) {
    reportError(
      cause instanceof RouteResourceError ? 'resource-error' : 'app-error',
      cause instanceof RouteResourceError ? cause.resourceCause : cause,
    )
    showRecovery()
  }
}
void start()
