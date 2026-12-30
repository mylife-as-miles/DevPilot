import Base
import ./Refund.bend as Refund

law no_duplicate:
  for withinPayment: Bool
  {Refund.canRefund(True{}, withinPayment) == False{} : Bool}

law no_excess:
  {Refund.canRefund(False{}, False{}) == False{} : Bool}

law valid_refund:
  {Refund.canRefund(False{}, True{}) == True{} : Bool}
