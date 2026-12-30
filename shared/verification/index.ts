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

/** The caller derives each signal from the completed run and its original requirements. */
export interface EvidenceFacts {
  readonly completed: boolean
  readonly rulesIntact: boolean
  readonly evidenceComplete: boolean
  readonly checksPassed: boolean
}

export function acceptEvidence(facts: EvidenceFacts): boolean {
  return (
    facts.completed === true &&
    facts.rulesIntact === true &&
    facts.evidenceComplete === true &&
    facts.checksPassed === true
  )
}
