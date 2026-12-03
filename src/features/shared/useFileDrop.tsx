import { useRef, useState, type DragEvent } from 'react'

interface FileDropOptions {
  /** The picker's `accept` attribute. */
  accept: string
  /** Take every file; without it, only the first. */
  multiple?: boolean
  /** Which dropped files count. The picker's choice always counts, so a wrong file there gets the loader's error instead of nothing. */
  dropFilter?: (f: File) => boolean
  /** Keep drags and drops to this target, away from a page-wide drop handler on `window`. */
  stopPropagation?: boolean
  /** Called with one file or more, never with none. */
  onFiles: (files: File[]) => void
}

/**
 * One drop target and its hidden file picker. Spread `dropProps` on the target, render `input`
 * anywhere inside the component, and call `open` from the visible button.
 */
export function useFileDrop({ accept, multiple = false, dropFilter, stopPropagation = false, onFiles }: FileDropOptions) {
  const inputRef = useRef<HTMLInputElement>(null)
  const [over, setOver] = useState(false)

  const take = (files: File[]) => {
    const taken = multiple ? files : files.slice(0, 1)
    if (taken.length) onFiles(taken)
  }

  const dropProps = {
    onDragOver: (e: DragEvent) => {
      e.preventDefault()
      if (stopPropagation) e.stopPropagation()
      setOver(true)
    },
    onDragLeave: () => setOver(false),
    onDrop: (e: DragEvent) => {
      e.preventDefault()
      if (stopPropagation) e.stopPropagation()
      setOver(false)
      const files = Array.from(e.dataTransfer?.files ?? [])
      take(dropFilter ? files.filter(dropFilter) : files)
    },
  }

  const input = (
    <input
      ref={inputRef}
      type="file"
      accept={accept}
      multiple={multiple}
      className="hidden"
      onChange={(e) => {
        take(Array.from(e.target.files ?? []))
        // Without this, choosing the same file again fires no change.
        e.target.value = ''
      }}
    />
  )

  return { over, dropProps, input, open: () => inputRef.current?.click() }
}
