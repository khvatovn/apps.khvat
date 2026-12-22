package org.khvat.restorekey

import android.content.Context
import android.os.Build
import androidx.credentials.ClearCredentialStateRequest
import androidx.credentials.CreateRestoreCredentialRequest
import androidx.credentials.CreateRestoreCredentialResponse
import androidx.credentials.CredentialManager
import androidx.credentials.GetCredentialRequest
import androidx.credentials.GetRestoreCredentialOption
import androidx.credentials.RestoreCredential
import androidx.credentials.exceptions.GetCredentialProviderConfigurationException
import androidx.credentials.exceptions.NoCredentialException
import androidx.credentials.exceptions.restorecredential.E2eeUnavailableException
import com.google.android.gms.common.ConnectionResult
import com.google.android.gms.common.GoogleApiAvailabilityLight
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.functions.Coroutine
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition

private const val MIN_PLAY_SERVICES = 242200000

class RestoreKeyModule : Module() {
  private val context: Context
    get() = appContext.reactContext ?: throw Exceptions.ReactContextLost()

  private val manager by lazy { CredentialManager.create(context) }

  override fun definition() = ModuleDefinition {
    Name("RestoreKey")

    Function("isSupported") {
      Build.VERSION.SDK_INT >= Build.VERSION_CODES.P &&
        GoogleApiAvailabilityLight.getInstance()
          .isGooglePlayServicesAvailable(context, MIN_PLAY_SERVICES) == ConnectionResult.SUCCESS
    }

    AsyncFunction("create") Coroutine { options: String ->
      try {
        create(options, true)
      } catch (_: E2eeUnavailableException) {
        create(options, false)
      }
    }

    AsyncFunction("get") Coroutine { options: String -> get(options) }

    AsyncFunction("clear") Coroutine { -> clear() }
  }

  private suspend fun create(options: String, cloudBackup: Boolean): String {
    val response = manager.createCredential(context, CreateRestoreCredentialRequest(options, cloudBackup))
    return (response as CreateRestoreCredentialResponse).responseJson
  }

  private suspend fun get(options: String): String? =
    try {
      val request = GetCredentialRequest(listOf(GetRestoreCredentialOption(options)))
      (manager.getCredential(context, request).credential as RestoreCredential).authenticationResponseJson
    } catch (_: NoCredentialException) {
      null
    } catch (_: GetCredentialProviderConfigurationException) {
      null
    }

  private suspend fun clear() {
    manager.clearCredentialState(
      ClearCredentialStateRequest(ClearCredentialStateRequest.TYPE_CLEAR_RESTORE_CREDENTIAL)
    )
  }
}
