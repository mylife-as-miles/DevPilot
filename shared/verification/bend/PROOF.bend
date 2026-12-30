import Base
import ./LAWS.bend as Laws

def Laws.cancellation_blocks(prerequisitesMet, ownsSlot, approved):
  {==}

def Laws.unmet_prerequisites_block(cancelled, ownsSlot, approved):
  match cancelled:
    case True{}:
      {==}
    case False{}:
      {==}

def Laws.missing_slot_blocks(cancelled, prerequisitesMet, approved):
  match cancelled prerequisitesMet:
    case True{} _:
      {==}
    case False{} False{}:
      {==}
    case False{} True{}:
      {==}

def Laws.missing_approval_blocks(cancelled, prerequisitesMet, ownsSlot):
  match cancelled prerequisitesMet ownsSlot:
    case True{} _ _:
      {==}
    case False{} False{} _:
      {==}
    case False{} True{} False{}:
      {==}
    case False{} True{} True{}:
      {==}

def Laws.eligible_worker_dispatches():
  {==}
