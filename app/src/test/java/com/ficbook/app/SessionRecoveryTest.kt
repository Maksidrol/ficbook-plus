package com.ficbook.app

import org.junit.Assert.*
import org.junit.Test

class SessionRecoveryTest {
    private class Rig {
        data class Job(val task: Runnable, val at: Long)
        var now = 0L
        val jobs = mutableListOf<Job>()
        var selected: String? = "reader"
        val open = mutableSetOf("reader", "popup")
        val events = mutableListOf<String>()
        val probes = mutableListOf<(Boolean) -> Unit>()
        var response: Boolean? = true
        var autoRestore = true
        var restoreThrows = false
        val recovery: SessionRecovery<String>

        init {
            recovery = SessionRecovery(
                post = { task, delay -> jobs.add(Job(task, now + delay)) },
                cancel = { task -> jobs.removeAll { it.task === task } },
                selected = { selected },
                isOpen = { it in open },
                probe = { session, result ->
                    events.add("probe:$session")
                    response?.let(result) ?: probes.add(result)
                },
                reattach = { session ->
                    events.add("reattach:$session")
                    jobs.add(Job(Runnable { recovery.painted(session) }, now + 10))
                },
                restore = { session ->
                    events.add("restore:$session")
                    if (restoreThrows) error("Runtime unavailable")
                    open.add(session)
                    if (autoRestore) jobs.add(Job(Runnable {
                        recovery.pageStarted(session)
                        recovery.painted(session)
                        recovery.pageStopped(session, true)
                    }, now + 10))
                },
                healthy = { events.add("healthy:$it") },
                failed = { session, reason -> events.add("failed:$session"); events.add("reason:$reason") },
            )
        }

        fun advance(ms: Long) {
            val end = now + ms
            var count = 0
            while (true) {
                val next = jobs.filter { it.at <= end }.minByOrNull { it.at } ?: break
                check(count++ < 1000) { "Unbounded recovery loop" }
                jobs.remove(next)
                now = next.at
                next.task.run()
            }
            now = end
        }

        fun crash(session: String = "reader") {
            open.remove(session)
            recovery.crashed(session)
        }
        fun actions() = events.filter { it.startsWith("restore:") || it.startsWith("reattach:") }
    }

    @Test fun healthyForegroundReturnPreservesTheDocument() {
        val r = Rig()
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.events.contains("healthy:reader"))
        assertTrue(r.actions().isEmpty())
    }

    @Test fun killedBackgroundSessionWaitsForForegroundAndRestoresOnce() {
        val r = Rig()
        r.crash()
        r.advance(60_000)
        assertTrue(r.events.isEmpty())
        r.recovery.setReady(true)
        r.advance(3000)
        assertEquals(listOf("restore:reader"), r.actions())
        assertTrue(r.events.contains("healthy:reader"))
    }

    @Test fun lostPaintRepairsDisplayWithoutReloadingResponsivePage() {
        val r = Rig()
        r.recovery.paintReset("reader")
        r.recovery.setReady(true)
        r.advance(3000)
        assertEquals(listOf("reattach:reader"), r.actions())
        assertTrue(r.events.contains("healthy:reader"))
    }

    @Test fun firstPaintBeforeCheckNeedsNoRepair() {
        val r = Rig()
        r.recovery.paintReset("reader")
        r.recovery.setReady(true)
        r.recovery.painted("reader")
        r.advance(1000)
        assertTrue(r.actions().isEmpty())
    }

    @Test fun staleProbeAfterHidingCannotReloadOrMarkPageHealthy() {
        val r = Rig()
        r.response = null
        r.recovery.setReady(true)
        r.advance(800)
        r.recovery.setReady(false)
        r.probes.first()(false)
        r.advance(20_000)
        assertEquals(listOf("probe:reader"), r.events)
        r.recovery.setReady(true)
        r.advance(800)
        r.probes.last()(true)
        assertTrue(r.events.contains("healthy:reader"))
        assertTrue(r.actions().isEmpty())
    }

    @Test fun switchingSessionsDiscardsOldProbeAndDefersParentRecovery() {
        val r = Rig()
        r.response = null
        r.recovery.setReady(true)
        r.advance(800)
        r.selected = "popup"
        r.recovery.select()
        r.crash("reader")
        r.probes.first()(false)
        r.advance(800)
        r.probes.last()(true)
        assertTrue(r.actions().isEmpty())
        r.response = true
        r.selected = "reader"
        r.recovery.select()
        r.advance(3000)
        assertEquals(listOf("restore:reader"), r.actions())
    }

    @Test fun normalSlowNavigationIsNotAutomaticallyReloaded() {
        val r = Rig()
        r.recovery.pageStarted("reader")
        r.recovery.setReady(true)
        r.advance(60_000)
        assertTrue(r.events.isEmpty())
        r.recovery.pageStopped("reader", true)
        r.advance(1000)
        assertTrue(r.events.contains("healthy:reader"))
        assertTrue(r.actions().isEmpty())
    }

    @Test fun visibleContentCanRecoverItsDisplayWhileImagesAreStillLoading() {
        val r = Rig()
        r.recovery.pageStarted("reader")
        r.recovery.contentPainted("reader")
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.actions().isEmpty())
        r.recovery.setReady(false)
        r.recovery.paintReset("reader")
        r.recovery.setReady(true)
        r.advance(3000)
        assertEquals(listOf("reattach:reader"),r.actions())
    }

    @Test fun pendingPopupOpeningRemainsOwnedByGecko() {
        val r = Rig()
        r.selected = "popup"
        r.open.remove("popup")
        r.recovery.pageStarted("popup")
        r.recovery.setReady(true)
        r.advance(60_000)
        assertTrue(r.actions().isEmpty())
        r.open.add("popup")
        r.recovery.pageStopped("popup",true)
        r.advance(1000)
        assertTrue(r.events.contains("healthy:popup"))
    }

    @Test fun networkErrorWithoutContentOffersRetryWithoutAutomaticReload() {
        val r = Rig()
        r.response = false
        r.recovery.pageStopped("reader", false)
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.events.contains("reason:PAGE_LOAD"))
        assertFalse(r.events.contains("healthy:reader"))
        assertTrue(r.actions().isEmpty())
        r.recovery.setReady(false)
        r.recovery.setReady(true)
        r.advance(60_000)
        assertTrue(r.actions().isEmpty())
        r.response = true
        r.recovery.retry()
        r.advance(3000)
        assertTrue(r.events.contains("healthy:reader"))
    }

    @Test fun failedLoadPreservesResponsivePaintedContent() {
        val r = Rig()
        r.recovery.contentPainted("reader")
        r.recovery.pageStopped("reader", false)
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.events.contains("healthy:reader"))
        assertTrue(r.actions().isEmpty())
    }

    @Test fun laterSuccessfulStopCannotEraseLoadErrorUntilNewNavigation() {
        val r = Rig()
        r.recovery.pageStarted("reader")
        r.recovery.pageStopped("reader", false)
        r.recovery.pageStopped("reader", true)
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.events.contains("reason:PAGE_LOAD"))
        r.events.clear()
        r.recovery.pageStarted("reader")
        r.recovery.pageStopped("reader", true)
        r.advance(1000)
        assertEquals(listOf("probe:reader", "healthy:reader"), r.events)
    }

    @Test fun networkFailureCannotAcceptAnUnpaintedOrDetachedPageAsHealthy() {
        val r = Rig()
        r.recovery.contentPainted("reader")
        r.recovery.paintReset("reader")
        r.recovery.pageStopped("reader", false)
        r.recovery.setReady(true)
        r.advance(1000)
        assertTrue(r.events.contains("reason:PAGE_LOAD"))
        assertTrue(r.actions().isEmpty())
    }

    @Test fun unresponsivePageGetsOneDisplayRepairThenOneRestoreAndStops() {
        val r = Rig()
        r.response = false
        r.recovery.setReady(true)
        r.advance(60_000)
        assertEquals(listOf("reattach:reader", "restore:reader"), r.actions())
        assertTrue(r.events.contains("failed:reader"))
        val count = r.actions().size
        r.recovery.setReady(false)
        r.recovery.setReady(true)
        r.advance(60_000)
        assertEquals(count, r.actions().size)
    }

    @Test fun recoveryNavigationCannotCancelItsOwnWatchdog() {
        val r = Rig()
        r.autoRestore = false
        r.response = false
        r.crash()
        r.recovery.setReady(true)
        r.advance(800)
        r.recovery.pageStarted("reader")
        r.advance(60_000)
        assertEquals(2, r.actions().size)
        assertTrue(r.events.contains("failed:reader"))
    }

    @Test fun exceptionsAreBoundedAndExplicitRetryCanRecover() {
        val r = Rig()
        r.restoreThrows = true
        r.crash()
        r.recovery.setReady(true)
        r.advance(60_000)
        assertEquals(2, r.actions().size)
        assertTrue(r.events.contains("failed:reader"))
        r.restoreThrows = false
        r.recovery.retry()
        r.advance(3000)
        assertTrue(r.events.contains("healthy:reader"))
    }

    @Test fun destroyedOrForgottenSessionsCannotActOnLateCallbacks() {
        val r = Rig()
        r.response = null
        r.recovery.setReady(true)
        r.advance(800)
        r.recovery.close()
        r.probes.first()(false)
        r.crash()
        r.recovery.retry()
        r.advance(60_000)
        assertTrue(r.actions().isEmpty())
    }
}
