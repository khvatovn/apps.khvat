import ExpoModulesCore

public final class ConnectionResetModule: Module {
  public func definition() -> ModuleDefinition {
    Name("ConnectionReset")

    AsyncFunction("reset") {
      ConnectionPool.shared.reset()
    }
  }
}
