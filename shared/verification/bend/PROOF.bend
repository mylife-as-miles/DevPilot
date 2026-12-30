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

def Laws.unfinished_blocks(rulesIntact, evidenceComplete, checksPassed):
  {==}

def Laws.changed_rules_block(completed, evidenceComplete, checksPassed):
  match completed:
    case False{}:
      {==}
    case True{}:
      {==}

def Laws.incomplete_evidence_blocks(completed, rulesIntact, checksPassed):
  match completed rulesIntact:
    case False{} _:
      {==}
    case True{} False{}:
      {==}
    case True{} True{}:
      {==}

def Laws.failed_checks_block(completed, rulesIntact, evidenceComplete):
  match completed rulesIntact evidenceComplete:
    case False{} _ _:
      {==}
    case True{} False{} _:
      {==}
    case True{} True{} False{}:
      {==}
    case True{} True{} True{}:
      {==}

def Laws.valid_evidence_accepted():
  {==}
