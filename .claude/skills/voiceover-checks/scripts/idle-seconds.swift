// idle-seconds: whole seconds since somebody last used the keyboard, mouse or trackpad.
import CoreGraphics

let kinds: [CGEventType] = [
  .keyDown, .flagsChanged, .mouseMoved, .leftMouseDown, .rightMouseDown, .leftMouseDragged, .scrollWheel,
]
let idle = kinds.map { CGEventSource.secondsSinceLastEventType(.hidSystemState, eventType: $0) }
print(Int(idle.min()!))
