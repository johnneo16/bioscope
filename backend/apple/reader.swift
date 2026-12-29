// Runs Apple's on-device model for the backend. Nothing leaves this Mac.
//
// The first line on stdin is the setup: instructions and the allowed answers.
// Every further line is {"text": "..."}; each gets one line of JSON back.
// Never print or log the text: an error line holds only the kind of error.

import Foundation
import FoundationModels

struct Setup: Decodable {
  let instructions: String
  let regions: [String]
  let tags: [String]
}
struct Request: Decodable { let text: String }

func reply(_ object: [String: Any]) {
  let data = try! JSONSerialization.data(withJSONObject: object)
  FileHandle.standardOutput.write(data + Data("\n".utf8))
}

func buildSchema(_ s: Setup) throws -> GenerationSchema {
  // The words come first: the model has to point at the text before it may name a tag.
  let finding = DynamicGenerationSchema(
    name: "Finding",
    properties: [
      .init(name: "words", description: "Copied from the text", schema: DynamicGenerationSchema(type: String.self)),
      .init(name: "tag", schema: DynamicGenerationSchema(name: "Tag", anyOf: s.tags)),
    ])
  let root = DynamicGenerationSchema(
    name: "Reading",
    properties: [
      .init(
        name: "findings",
        schema: DynamicGenerationSchema(
          arrayOf: DynamicGenerationSchema(referenceTo: "Finding"), minimumElements: 0, maximumElements: 8)),
      .init(name: "region", schema: DynamicGenerationSchema(name: "Region", anyOf: s.regions)),
    ])
  return try GenerationSchema(root: root, dependencies: [finding])
}

@main struct Reader {
  static func main() async {
    let model = SystemLanguageModel(guardrails: .permissiveContentTransformations)
    guard case .available = model.availability else {
      return reply(["ready": false, "reason": "\(model.availability)"])
    }
    guard let line = readLine(), let setup = try? JSONDecoder().decode(Setup.self, from: Data(line.utf8)),
      let schema = try? buildSchema(setup)
    else { return reply(["ready": false, "reason": "bad setup"]) }

    // A new session for each text, so that nothing carries over to the next one.
    func session() -> LanguageModelSession {
      let new = LanguageModelSession(model: model, instructions: setup.instructions)
      new.prewarm()
      return new
    }
    var next = session()
    reply(["ready": true])
    while let line = readLine() {
      guard let request = try? JSONDecoder().decode(Request.self, from: Data(line.utf8)) else {
        reply(["error": "bad request"])
        continue
      }
      let current = next
      do {
        let answer = try await current.respond(
          to: request.text, schema: schema, includeSchemaInPrompt: false,
          options: GenerationOptions(samplingMode: .greedy, maximumResponseTokens: 400))
        let json = try JSONSerialization.jsonObject(with: Data(answer.content.jsonString.utf8))
        reply(["reading": json])
      } catch {
        reply(["error": String("\(error)".prefix(while: { $0.isLetter }))])
      }
      next = session()
    }
  }
}
