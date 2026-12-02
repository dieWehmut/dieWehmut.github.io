import { ref } from 'vue'

const dynamicBackgroundEnabled = ref(false)
export const pointerEffectsSuspended = ref(false)
let pointerEffectsSuspensionCount = 0
let initialized = false

function applyClass(enabled: boolean) {
  if (typeof document === 'undefined') return
  document.documentElement.classList.toggle('dynamic-background-enabled', enabled)
  document.documentElement.classList.toggle('pointer-effects-suspended', pointerEffectsSuspended.value)
}

function initBackgroundPreference() {
  if (initialized) return
  initialized = true

  try {
    dynamicBackgroundEnabled.value = localStorage.getItem('dynamicBackgroundEnabled') === '1'
  } catch {
    dynamicBackgroundEnabled.value = false
  }

  applyClass(dynamicBackgroundEnabled.value)
}

function setDynamicBackgroundEnabled(enabled: boolean) {
  dynamicBackgroundEnabled.value = enabled
  applyClass(enabled)

  try {
    localStorage.setItem('dynamicBackgroundEnabled', enabled ? '1' : '0')
  } catch {
    // Local storage may be blocked; keep the in-memory preference.
  }
}

export function suspendPointerEffects(): () => void {
  initBackgroundPreference()
  pointerEffectsSuspensionCount += 1
  pointerEffectsSuspended.value = true
  applyClass(dynamicBackgroundEnabled.value)

  return () => {
    pointerEffectsSuspensionCount = Math.max(0, pointerEffectsSuspensionCount - 1)
    pointerEffectsSuspended.value = pointerEffectsSuspensionCount > 0
    applyClass(dynamicBackgroundEnabled.value)
  }
}

export function useBackgroundPreference() {
  initBackgroundPreference()

  return {
    dynamicBackgroundEnabled,
    setDynamicBackgroundEnabled,
    toggleDynamicBackground: () => setDynamicBackgroundEnabled(!dynamicBackgroundEnabled.value),
  }
}
