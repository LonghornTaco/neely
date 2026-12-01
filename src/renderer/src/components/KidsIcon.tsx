/** The "branches off" arrow used wherever subagents are counted. */
export function KidsIcon({ size = 14 }: { size?: number }): React.JSX.Element {
  return (
    <svg
      aria-hidden="true"
      width={size}
      height={size}
      viewBox="0 0 14 14"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.4"
    >
      <path d="M3 1v6a3 3 0 0 0 3 3h6M9.5 7.5L12 10l-2.5 2.5" />
    </svg>
  )
}
