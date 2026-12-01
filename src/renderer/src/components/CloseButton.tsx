import type { SessionInfo } from '@shared/types'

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
      <svg
        aria-hidden="true"
        width="10"
        height="10"
        viewBox="0 0 10 10"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.6"
        strokeLinecap="round"
      >
        <path d="M1.5 1.5l7 7M8.5 1.5l-7 7" />
      </svg>
    </button>
  )
}
