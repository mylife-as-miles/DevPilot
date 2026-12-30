import Base

# A worker may start only after all four checks pass.
def canDispatch(cancelled: Bool, prerequisitesMet: Bool, ownsSlot: Bool, approved: Bool) -> Bool:
  match cancelled:
    case True{}:
      False{}
    case False{}:
      match prerequisitesMet:
        case False{}:
          False{}
        case True{}:
          match ownsSlot:
            case False{}:
              False{}
            case True{}:
              approved
