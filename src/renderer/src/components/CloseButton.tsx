import type { SessionInfo } from '@shared/types'
import { XIcon } from './XIcon'

/** Closes a session (main asks for confirmation when it is busy); the tile goes on onRemoved. */
export function CloseButton({
  info,
  className
}: {
  info: Pick<SessionInfo, 'id' | 'dirName'>
  className: string
}): React.JSX.Element {
  return (
    <button
      type="button"
      className={className}
      aria-label={`Close ${info.dirName}`}
      title={`Close ${info.dirName}`}
      onClick={(e) => {
        e.stopPropagation()
        void window.am.close(info.id)
      }}
    >
      <XIcon />
    </button>
  )
}
