---
'@dawcore/components': patch
---

A `<daw-annotation-track>`'s annotations follow the rules of a list: all tick-based (both ticks) or all seconds-based, none ending before it starts, no two overlapping (touching is fine) (#960).

- A declared `<daw-annotation>` that would break a rule does not enter: it is detached (`:state(detached)`) with one warning that names the rule, as an element with a duplicate id is. The children are judged in DOM order.
- A page set of `start`, `end`, `startTick` or `endTick` on a live annotation is judged with the task's other sets; before, each set landed at once. A read (or the microtask after the page's script) lands those that fit and the rest wait, read back by the element, until the end of the task, where those that still break a rule change nothing and warn. Each element's sets are judged in document order, again after a pass that let one land. A framework that reuses nodes one property at a time, a move past a neighbour in either order and a whole track given its ticks in one task all land; in an editor a tick-based annotation's seconds are judged with its tick sets at the end of the task, in either order. An edit of the editor judges the waiting sets first. A set made before a move into another track goes along as a set and is refused alone there when it breaks a rule. A set on a removed element goes with it and is judged when it enters again.
- An edge drag works out each move over the track's current list, as the React editor does: an annotation the page adds in the edge's path during the drag stops the edge (before, the drag ran over the list as it was at its start and could overlap it), and with `link-endpoints` an edge that reaches a separated neighbour carries it. A drag of a tick-based annotation moves whole ticks; where no tick fits, the edge stays. An Escape or cancel whose put-back edges would overlap an annotation that entered during the drag (one the page added, or a waiting child that the drag made room for) writes nothing and warns. `annotationElements` lists the children of the track's kind in the store's order (by start, then end, judged on ticks or the clip-time grid, so a zero-length one comes before one that starts with it), then any of the other kind, which the track refuses, in their own time order; it sorted by the read `start` before.
- Any library edit whose list would break a rule changes nothing and warns (`[dawcore] … The change is refused.`); a refused write of a drag warns once per drag, and a refused move does not count as moving anything (a cancel puts back only what landed).

- **Peer floor.** `@waveform-playlist/core` is `>=13.0.0-next.27`, the first with the list rules and `updateAnnotationsIfValid` that the track uses.

See "Upgrading" in the README.
