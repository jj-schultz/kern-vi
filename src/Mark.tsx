/** Compact monogram uses the current ink only. The Dock variant lives in public/kern.svg. */
export function Mark(p: { size?: number }) {
  return (
    <svg
      width={p.size ?? 28}
      height={p.size ?? 28}
      viewBox="12 10 78 80"
      fill="currentColor"
      aria-hidden="true"
    >
      <path d="M17 21 36 12V79L17 88ZM42 61 54 49 86 83H62Z" />
      <path d="M42 53V33L63 14H85Z" />
    </svg>
  );
}
