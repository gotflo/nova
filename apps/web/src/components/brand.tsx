/** Un N tracé d'un seul geste, comme une voix : un point de départ, un point d'arrivée. */
export function Mark() {
  return (
    <svg className="mark" viewBox="0 0 64 48" fill="none" aria-hidden="true">
      <path
        d="M7 39.5C15.5 39 13.5 8.5 22.5 8.5c10 0 8.5 31 18.5 31 9.5 0 7-29.5 15.5-31"
        stroke="currentColor"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
      <circle cx="7" cy="39.5" r="4.4" className="mark-start" />
      <circle cx="56.5" cy="8.5" r="5.6" className="mark-end" />
    </svg>
  );
}

export function Brand() {
  return (
    <div className="brand">
      <Mark />
      Nova
    </div>
  );
}
