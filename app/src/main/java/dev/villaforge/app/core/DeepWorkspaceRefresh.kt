package dev.villaforge.app.core

import org.json.JSONObject

enum class DeepInventoryStatus { LOADING, AVAILABLE, RESTRICTED, UNAVAILABLE }

data class DeepWorkspaceState(
    val completion: JSONObject? = null,
    val refreshFailed: Boolean = false,
    val inventory: JSONObject? = null,
    val inventoryStatus: DeepInventoryStatus = DeepInventoryStatus.LOADING
) {
    internal fun completionLoaded(result: JSONObject) =
        copy(completion = result, refreshFailed = false)

    internal fun completionFailed(transportFailure: Boolean, httpCode: Int?) =
        DeepWorkspaceState(
            completion = completion.takeIf { keepDeepWorkspaceSnapshot(transportFailure, httpCode) },
            refreshFailed = true,
            inventoryStatus = deepInventoryFailure(httpCode)
        )

    internal fun inventoryLoaded(result: JSONObject) =
        copy(inventory = result, inventoryStatus = DeepInventoryStatus.AVAILABLE)

    internal fun inventoryFailed(httpCode: Int?) =
        copy(inventory = null, inventoryStatus = deepInventoryFailure(httpCode))
}

private fun keepDeepWorkspaceSnapshot(transportFailure: Boolean, httpCode: Int?): Boolean =
    if (httpCode == null) transportFailure
    else httpCode == 408 || httpCode == 429 || httpCode in 500..599

private fun deepInventoryFailure(httpCode: Int?): DeepInventoryStatus =
    if (httpCode == 401 || httpCode == 403) DeepInventoryStatus.RESTRICTED else DeepInventoryStatus.UNAVAILABLE
