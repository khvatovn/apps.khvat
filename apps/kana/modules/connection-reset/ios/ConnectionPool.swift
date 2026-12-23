import Foundation

final class ConnectionPool: @unchecked Sendable {
  static let shared = ConnectionPool()

  private let lock = NSLock()
  private var session = URLSession(configuration: ConnectionPool.makeConfiguration())

  static func makeConfiguration() -> URLSessionConfiguration {
    let configuration = URLSessionConfiguration.default
    configuration.httpShouldSetCookies = true
    configuration.httpCookieAcceptPolicy = .always
    configuration.httpCookieStorage = HTTPCookieStorage.shared
    return configuration
  }

  func start(_ request: URLRequest, delegate: URLSessionDataDelegate) -> URLSessionDataTask {
    lock.withLock {
      let task = session.dataTask(with: request)
      task.delegate = delegate
      task.resume()
      return task
    }
  }

  func reset() {
    lock.withLock {
      let stuck = session
      session = URLSession(configuration: ConnectionPool.makeConfiguration())
      stuck.finishTasksAndInvalidate()
    }
  }
}
