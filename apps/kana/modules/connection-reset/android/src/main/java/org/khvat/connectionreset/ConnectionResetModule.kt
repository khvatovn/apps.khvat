package org.khvat.connectionreset

import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

class ConnectionResetModule : Module() {
  override fun definition() = ModuleDefinition {
    Name("ConnectionReset")

    AsyncFunction("reset") {
      HttpClientFactory.connectionPool.evictAll()
    }
  }
}
