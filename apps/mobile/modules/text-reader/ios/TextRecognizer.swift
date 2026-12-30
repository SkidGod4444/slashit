import Foundation
import ImageIO
import Vision

struct RecognizedLine {
  let text: String
  /// Position from 0 to 1, starting at the top left of the image.
  let x: Double
  let y: Double
  let width: Double
  let height: Double
}

enum TextRecognizerError: Error {
  case unreadableImage
}

enum TextRecognizer {
  static func recognize(_ url: URL) throws -> [RecognizedLine] {
    guard let source = CGImageSourceCreateWithURL(url as CFURL, nil),
      let image = CGImageSourceCreateImageAtIndex(source, 0, nil)
    else { throw TextRecognizerError.unreadableImage }

    let properties = CGImageSourceCopyPropertiesAtIndex(source, 0, nil) as? [CFString: Any]
    let rotation = (properties?[kCGImagePropertyOrientation] as? UInt32).flatMap(CGImagePropertyOrientation.init) ?? .up

    let request = VNRecognizeTextRequest()
    request.recognitionLevel = .accurate
    request.recognitionLanguages = ["en-US"]
    // Correction is for sentences. It can change names, references and amounts.
    request.usesLanguageCorrection = false
    try VNImageRequestHandler(cgImage: image, orientation: rotation).perform([request])

    return (request.results ?? []).compactMap { result in
      guard let text = result.topCandidates(1).first?.string else { return nil }
      let box = result.boundingBox
      return RecognizedLine(text: text, x: box.minX, y: 1 - box.maxY, width: box.width, height: box.height)
    }
  }
}
