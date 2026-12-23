import Expo
import ExpoModulesCore

public final class ConnectionResetAppDelegateSubscriber: ExpoAppDelegateSubscriber {
  public func application(
    _ application: UIApplication,
    willFinishLaunchingWithOptions launchOptions: [UIApplication.LaunchOptionsKey: Any]? = nil
  ) -> Bool {
    ExpoFetchCustomExtension.setCustomURLSessionConfigurationProvider {
      let configuration = ConnectionPool.makeConfiguration()
      configuration.urlCache = nil
      configuration.protocolClasses = [PooledURLProtocol.self] + (configuration.protocolClasses ?? [])
      return configuration
    }
    return true
  }
}
