package com.ficbook.app

/** Lifecycle/recovery policy, independent of Android and Gecko for deterministic JVM tests. */
internal class SessionRecovery<S : Any>(
    private val post: (Runnable, Long) -> Unit,
    private val cancel: (Runnable) -> Unit,
    private val selected: () -> S?,
    private val isOpen: (S) -> Boolean,
    private val probe: (S, (Boolean) -> Unit) -> Unit,
    private val reattach: (S) -> Unit,
    private val restore: (S) -> Unit,
    private val healthy: (S) -> Unit,
    private val failed: (S, Failure) -> Unit,
) {
    enum class Failure { PAGE_LOAD, UNRESPONSIVE }
    private class State {
        var dead = false
        var loading = false
        var paintPending = false
        var contentReady = false
        var networkError = false
        var recovering = false
        var attempts = 0
    }
    private val states = mutableMapOf<S, State>()
    private var ready = false
    private var closed = false
    private var generation = 0L
    private var task: Runnable? = null

    private fun invalidate() {
        generation++
        task?.let(cancel)
        task = null
    }

    fun setReady(value: Boolean) {
        if (closed || ready == value) return
        ready = value
        invalidate()
        if (ready) schedule(750)
    }

    fun select() {
        if (closed) return
        invalidate()
        if (ready) schedule(750)
    }

    fun pageStarted(session: S) {
        if (closed) return
        val state = states.getOrPut(session, ::State).apply { loading = true; networkError = false; contentReady = false }
        if (session == selected()) {
            if (state.recovering) schedule(15_000) else invalidate()
        }
    }

    fun pageStopped(session: S, success: Boolean) {
        if (closed) return
        states.getOrPut(session, ::State).apply {
            loading = false
            // onLoadError can precede a successful stop of the retained/blank document.
            networkError = networkError || !success
        }
        if (session == selected()) schedule(750)
    }

    fun paintReset(session: S) {
        if (closed) return
        val state = states.getOrPut(session, ::State)
        state.paintPending = true
        if (session == selected()) schedule(750)
    }

    fun painted(session: S) {
        if (closed) return
        val state = states.getOrPut(session, ::State)
        state.paintPending = false
        if (state.recovering && session == selected()) schedule(750)
    }

    fun contentPainted(session: S) {
        if (closed) return
        val state = states.getOrPut(session, ::State)
        state.contentReady = true
        painted(session)
        if (session == selected()) schedule(750)
    }

    fun crashed(session: S) {
        if (closed) return
        states.getOrPut(session, ::State).apply { dead = true; loading = false; networkError = false }
        if (session == selected()) schedule(0)
    }

    fun forget(session: S) {
        states.remove(session)
        invalidate()
        if (ready && !closed) schedule(750)
    }

    fun retry() {
        if (closed) return
        val session = selected() ?: return
        states[session] = State().apply { dead = true }
        schedule(0)
    }

    private fun schedule(delay: Long) {
        invalidate()
        if (!ready || closed) return
        val version = generation
        val target = selected() ?: return
        val next = Runnable {
            task = null
            if (!valid(version, target)) return@Runnable
            val state = states.getOrPut(target, ::State)
            if (state.loading && !state.dead && !state.recovering && !isOpen(target)) {
                // Gecko owns opening a new session returned from onNewSession.
                return@Runnable
            } else if (state.dead || !isOpen(target)) {
                recover(target, state, true)
            } else if (state.loading && !state.recovering && !state.contentReady) {
                // A slow normal navigation is not a dead renderer.
                return@Runnable
            } else if (state.networkError) {
                // A null onLoadError result halts loading; Gecko provides no error UI.
                // Preserve usable content, otherwise offer an explicit retry without a reload loop.
                probe(target) { responds ->
                    if (!valid(version, target)) return@probe
                    state.recovering = false
                    if (responds && state.contentReady && !state.paintPending) {
                        state.attempts = 0
                        healthy(target)
                    } else failed(target, Failure.PAGE_LOAD)
                }
            } else {
                probe(target) { responds ->
                    if (!valid(version, target)) return@probe
                    if (responds && !state.paintPending) {
                        state.attempts = 0
                        state.recovering = false
                        healthy(target)
                    } else recover(target, state, false)
                }
            }
        }
        task = next
        post(next, delay)
    }

    private fun valid(version: Long, target: S) =
        !closed && ready && generation == version && selected() == target

    private fun recover(target: S, state: State, reopen: Boolean) {
        if (state.attempts >= 2) { failed(target, Failure.UNRESPONSIVE); return }
        val restoreNeeded = reopen || state.attempts > 0
        state.attempts++
        state.recovering = true
        state.dead = false
        val succeeded = runCatching {
            if (restoreNeeded) restore(target) else reattach(target)
        }.isSuccess
        schedule(if (succeeded && restoreNeeded) 15_000 else 1_000)
    }

    fun close() {
        closed = true
        ready = false
        invalidate()
        states.clear()
    }
}
