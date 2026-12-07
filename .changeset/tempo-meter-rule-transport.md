---
'@dawcore/transport': patch
---

`setMeter(numerator, denominator, atTick)` throws, changing nothing, when `atTick` is not on a bar line of the meter there; before, it moved the change forward to the next bar line with a warning (#1144). A meter change at or before an existing one (at tick 0 included) and `removeMeter()` keep every later change at its bar number, and its tick follows; before, a later change that was no longer on a bar line moved forward to the next one in ticks, with a warning (turning the opening 4/4 into 3/4 moved a 7/8 from bar 3 to bar 4; it now stays at bar 3). The meter and tempo checks are core's `meterProblem` and `isValidTempo`; the message for a beat that is not a whole number of ticks now says so ("is not a whole number of ticks").
