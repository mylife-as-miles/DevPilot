/** Recompute these facts from live state immediately before dispatch. */
export interface DispatchFacts {
  readonly cancelled: boolean
  readonly prerequisitesMet: boolean
  readonly ownsSlot: boolean
  readonly approved: boolean
}

/** One decision for an existing reservation. This never grants permissions or acquires a lock. */
export function canDispatch(facts: DispatchFacts): boolean {
  return (
    facts.cancelled === false &&
    facts.prerequisitesMet === true &&
    facts.ownsSlot === true &&
    facts.approved === true
  )
}
