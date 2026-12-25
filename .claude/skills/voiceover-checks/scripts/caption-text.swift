// caption-text <picture>...: "<file name> <text>" for each picture whose text differs from the one before it.
import Foundation
import Vision

var last: String?
for path in CommandLine.arguments.dropFirst() {
  let request = VNRecognizeTextRequest()
  request.recognitionLevel = .accurate
  request.usesLanguageCorrection = false
  do {
    try VNImageRequestHandler(url: URL(fileURLWithPath: path)).perform([request])
  } catch {
    continue // a picture cut off by the end of the pass, not an empty panel
  }
  let lines = (request.results ?? [])
    .sorted { $0.boundingBox.midY > $1.boundingBox.midY }
    .compactMap { $0.topCandidates(1).first?.string }
  let text = lines.joined(separator: " / ")
  if text != last {
    print((path as NSString).lastPathComponent, text)
    last = text
  }
}
