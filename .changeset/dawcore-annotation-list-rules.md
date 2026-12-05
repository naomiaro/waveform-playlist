---
'@dawcore/components': patch
---

A `<daw-annotation-track>`'s annotations follow the rules of a list: all tick-based (both ticks) or all seconds-based, none ending before it starts, no two overlapping (touching is fine) (#960).

- A declared `<daw-annotation>` that would break a rule does not enter: it is detached (`:state(detached)`) with one warning that names the rule, as an element with a duplicate id is. The children are judged in DOM order.
- A page set of `start`, `end`, `startTick` or `endTick` on a live annotation whose result breaks a rule changes nothing and warns. Making one annotation tick-based or seconds-based is refused while the track holds others of the old kind.
- An edge drag works out each move over the track's current list, as the React editor does: an annotation the page adds in the edge's path during the drag stops the edge (before, the drag ran over the list as it was at its start and could overlap it), and with `link-endpoints` an edge that reaches a separated neighbour carries it. A drag of a tick-based annotation moves whole ticks; where no tick fits, the edge stays. An Escape or cancel whose put-back edges would overlap an annotation the page added during the drag writes nothing and warns.
- Any library edit whose list would break a rule changes nothing and warns (`[dawcore] … The change is refused.`); a drag warns once, however many of its writes are refused, and a refused move does not count as moving anything (a cancel puts back only what landed).

- **Peer floor.** `@waveform-playlist/core` is `>=13.0.0-next.27`, the first with the list rules and `updateAnnotationsIfValid` that the track uses.

See "Upgrading" in the README.
