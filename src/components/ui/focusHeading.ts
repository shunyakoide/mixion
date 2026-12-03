/** Focus the page's heading, so keyboard and screen reader users land on the screen that replaced the focused control. */
export function focusMainHeading() {
  const heading = document.querySelector<HTMLElement>('main h1')
  if (!heading) return
  heading.tabIndex = -1
  heading.focus()
  // WebKit does not scroll on focus(); bring the heading in below the sticky header (scroll-padding-top in index.css).
  heading.scrollIntoView({ block: 'nearest' })
}
