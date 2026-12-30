import Base
import ./Dispatch.bend as Dispatch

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
