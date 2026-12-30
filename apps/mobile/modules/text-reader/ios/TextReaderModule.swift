import ExpoModulesCore

public class TextReaderModule: Module {
  public func definition() -> ModuleDefinition {
    Name("TextReader")

    AsyncFunction("readText") { (url: URL) -> [[String: Any]] in
      try TextRecognizer.recognize(url).map {
        ["text": $0.text, "x": $0.x, "y": $0.y, "width": $0.width, "height": $0.height]
      }
    }
  }
}
