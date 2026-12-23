package org.khvat.connectionreset

import android.content.Context
import com.facebook.react.modules.network.OkHttpClientFactory
import com.facebook.react.modules.network.OkHttpClientProvider
import java.io.File
import java.util.concurrent.TimeUnit
import okhttp3.Cache
import okhttp3.ConnectionPool
import okhttp3.OkHttpClient

private const val PING_INTERVAL_SECONDS = 10L
private const val CACHE_SIZE_BYTES = 10L * 1024 * 1024

class HttpClientFactory(context: Context) : OkHttpClientFactory {
  private val cache = Cache(File(context.cacheDir, "http-cache"), CACHE_SIZE_BYTES)

  override fun createNewNetworkModuleClient(): OkHttpClient =
    OkHttpClientProvider.createClientBuilder()
      .cache(cache)
      .connectionPool(connectionPool)
      .pingInterval(PING_INTERVAL_SECONDS, TimeUnit.SECONDS)
      .build()

  companion object {
    val connectionPool = ConnectionPool()
  }
}
