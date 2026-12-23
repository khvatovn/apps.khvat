import Foundation

final class PooledURLProtocol: URLProtocol, URLSessionDataDelegate, @unchecked Sendable {
  private var pooledTask: URLSessionDataTask?
  private var clientRunLoop: CFRunLoop?
  private var clientMode: CFRunLoopMode?
  private var isStopped = false

  override class func canInit(with request: URLRequest) -> Bool {
    ["http", "https"].contains(request.url?.scheme?.lowercased())
  }

  override class func canonicalRequest(for request: URLRequest) -> URLRequest {
    request
  }

  override func startLoading() {
    clientRunLoop = CFRunLoopGetCurrent()
    clientMode = CFRunLoopCopyCurrentMode(clientRunLoop)

    var pooledRequest = request
    if let stream = request.httpBodyStream {
      pooledRequest.httpBody = Self.read(stream)
    }

    pooledTask = ConnectionPool.shared.start(pooledRequest, delegate: self)
  }

  override func stopLoading() {
    isStopped = true
    pooledTask?.cancel()
    pooledTask = nil
  }

  func urlSession(
    _ session: URLSession,
    task: URLSessionTask,
    willPerformHTTPRedirection response: HTTPURLResponse,
    newRequest request: URLRequest,
    completionHandler: @escaping (URLRequest?) -> Void
  ) {
    completionHandler(nil)
    notifyClient { protocolInstance, client in
      client.urlProtocol(protocolInstance, wasRedirectedTo: request, redirectResponse: response)
    }
  }

  func urlSession(
    _ session: URLSession,
    dataTask: URLSessionDataTask,
    didReceive response: URLResponse,
    completionHandler: @escaping (URLSession.ResponseDisposition) -> Void
  ) {
    completionHandler(.allow)
    notifyClient { protocolInstance, client in
      client.urlProtocol(protocolInstance, didReceive: response, cacheStoragePolicy: .notAllowed)
    }
  }

  func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) {
    notifyClient { protocolInstance, client in
      client.urlProtocol(protocolInstance, didLoad: data)
    }
  }

  func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: Error?) {
    notifyClient { protocolInstance, client in
      if let error {
        client.urlProtocol(protocolInstance, didFailWithError: error)
      } else {
        client.urlProtocolDidFinishLoading(protocolInstance)
      }
    }
  }

  private func notifyClient(_ notify: @escaping (URLProtocol, URLProtocolClient) -> Void) {
    guard let clientRunLoop else { return }
    let mode: CFRunLoopMode = clientMode ?? .defaultMode

    CFRunLoopPerformBlock(clientRunLoop, mode.rawValue) { [self] in
      guard !isStopped, let client else { return }
      notify(self, client)
    }
    CFRunLoopWakeUp(clientRunLoop)
  }

  private static func read(_ stream: InputStream) -> Data {
    stream.open()
    defer { stream.close() }

    var body = Data()
    var buffer = [UInt8](repeating: 0, count: 64 * 1024)
    while true {
      let count = stream.read(&buffer, maxLength: buffer.count)
      guard count > 0 else { return body }
      body.append(buffer, count: count)
    }
  }
}
