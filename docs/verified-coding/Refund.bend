import Base

def canRefund(alreadyRefunded: Bool, withinPayment: Bool) -> Bool:
  match alreadyRefunded:
    case True{}:
      False{}
    case False{}:
      withinPayment
