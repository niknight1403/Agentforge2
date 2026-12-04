package dev.villaforge.app.ui

/** Main-thread request generation; invalidate older responses even for A → B → A. */
internal class LatestRequest {
    var current: Long = 0
        private set

    fun next(): Long = ++current
    fun isCurrent(request: Long): Boolean = request == current
}
