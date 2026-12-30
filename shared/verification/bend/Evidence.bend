import Base

def acceptEvidence(completed: Bool, rulesIntact: Bool, evidenceComplete: Bool, checksPassed: Bool) -> Bool:
  match completed rulesIntact evidenceComplete:
    case False{} _ _:
      False{}
    case True{} False{} _:
      False{}
    case True{} True{} False{}:
      False{}
    case True{} True{} True{}:
      checksPassed
