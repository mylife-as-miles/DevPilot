import Base
import ./Dispatch.bend as Dispatch
import ./Evidence.bend as Evidence

# Any single failed gate must block dispatch, whatever the other inputs are.
law cancellation_blocks:
  for prerequisitesMet: Bool
  for ownsSlot: Bool
  for approved: Bool
  {Dispatch.canDispatch(True{}, prerequisitesMet, ownsSlot, approved) == False{} : Bool}

law unmet_prerequisites_block:
  for cancelled: Bool
  for ownsSlot: Bool
  for approved: Bool
  {Dispatch.canDispatch(cancelled, False{}, ownsSlot, approved) == False{} : Bool}

law missing_slot_blocks:
  for cancelled: Bool
  for prerequisitesMet: Bool
  for approved: Bool
  {Dispatch.canDispatch(cancelled, prerequisitesMet, False{}, approved) == False{} : Bool}

law missing_approval_blocks:
  for cancelled: Bool
  for prerequisitesMet: Bool
  for ownsSlot: Bool
  {Dispatch.canDispatch(cancelled, prerequisitesMet, ownsSlot, False{}) == False{} : Bool}

# The four safety laws rule out all other cases. This also rules out always denying.
law eligible_worker_dispatches:
  {Dispatch.canDispatch(False{}, True{}, True{}, True{}) == True{} : Bool}

# A missing or failed prerequisite rules out accepting a result.
law unfinished_blocks:
  for rulesIntact: Bool
  for evidenceComplete: Bool
  for checksPassed: Bool
  {Evidence.acceptEvidence(False{}, rulesIntact, evidenceComplete, checksPassed) == False{} : Bool}

law changed_rules_block:
  for completed: Bool
  for evidenceComplete: Bool
  for checksPassed: Bool
  {Evidence.acceptEvidence(completed, False{}, evidenceComplete, checksPassed) == False{} : Bool}

law incomplete_evidence_blocks:
  for completed: Bool
  for rulesIntact: Bool
  for checksPassed: Bool
  {Evidence.acceptEvidence(completed, rulesIntact, False{}, checksPassed) == False{} : Bool}

law failed_checks_block:
  for completed: Bool
  for rulesIntact: Bool
  for evidenceComplete: Bool
  {Evidence.acceptEvidence(completed, rulesIntact, evidenceComplete, False{}) == False{} : Bool}

law valid_evidence_accepted:
  {Evidence.acceptEvidence(True{}, True{}, True{}, True{}) == True{} : Bool}
