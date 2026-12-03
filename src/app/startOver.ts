import { useAnimateStore } from './animateStore'
import { stopDemo, useDemoStore } from './demo'
import { useScanStore } from './scanStore'
import { useAppStore } from './store'

/** Back to the empty start page, dropping the video, the scans and everything made from them. */
export function startOver(): void {
  stopDemo()
  // Drop ?sample, otherwise the start page would load the sample clip again on mount.
  if (location.search) history.replaceState(null, '', location.pathname + location.hash)
  // Each later store builds on the one before: the cut frames, then Animate's original video and exports, then Print's video.
  useScanStore.getState().reset()
  useAnimateStore.getState().reset()
  useAppStore.getState().clearVideo()
  useAppStore.getState().setStep('print')
  useDemoStore.setState({ running: false, label: null, error: null })
}
