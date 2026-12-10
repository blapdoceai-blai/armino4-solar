/** Red "Required" until a must-do card is filled in, then green "Done" (Billy, 10 Dec 2026). */
export function RequiredPill({ done }: { done: boolean }) {
  return done ? <span className="pill pass req-pill">Done ✓</span> : <span className="pill fail req-pill">Required</span>;
}
