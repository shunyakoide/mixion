import { useAnnouncer } from './announce'

/**
 * The page's two live regions, rendered once and always present: screen readers
 * miss the first message of a region that is added together with its content.
 * `announce` puts text in them.
 */
export function Announcer() {
  const { status, alert } = useAnnouncer()
  return (
    <div className="sr-only">
      <div role="status">
        <span key={status.n}>{status.text}</span>
      </div>
      <div role="alert">
        <span key={alert.n}>{alert.text}</span>
      </div>
    </div>
  )
}
