package com.ficbook.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.json.JSONArray
import org.json.JSONObject
import org.junit.After
import org.junit.Before
import org.junit.Test
import org.junit.Assert.*
import org.junit.runner.RunWith
import java.util.UUID
import android.content.Intent
import androidx.test.uiautomator.UiDevice
import androidx.test.uiautomator.UiSelector
import java.io.File
import android.os.SystemClock
import android.app.KeyguardManager
import android.view.accessibility.AccessibilityNodeInfo

@RunWith(AndroidJUnit4::class)
class OfflineStoreTest {
    private val context get() = InstrumentationRegistry.getInstrumentation().targetContext
    private lateinit var store: OfflineStore
    private lateinit var name: String
    @Before fun setup() { name = "offline-test-" + UUID.randomUUID() + ".db"; store = OfflineStore(context, name) }
    @After fun cleanup() { store.executor.shutdownNow(); store.imageExecutor.shutdownNow(); store.close(); context.deleteDatabase(name) }
    private fun data(vararg pairs: Pair<String, Any>) = JSONObject().put("work", "123").also { json -> pairs.forEach { json.put(it.first, it.second) } }
    private fun begin(update: Boolean = false, title: String = "Работа"): String = store.request("begin", data("title" to title, "card" to JSONObject().put("title",title).put("summaryHtml","<b>Описание</b>"), "update" to update, "chapters" to JSONArray().put(JSONObject().put("id", "1").put("title", "Глава 1")).put(JSONObject().put("id", "2").put("title", "Глава 2")))).getString("token")
    private fun put(token: String, part: String, html: String = "<div id=content class=js-part-text><p>Текст</p></div>") = store.request("put", data("token" to token, "part" to part, "html" to html))
    private fun fails(action: () -> Unit) { try { action(); fail("Operation unexpectedly succeeded") } catch (_: IllegalStateException) {} catch (_: IllegalArgumentException) {} }
    @Test fun downloadWorkerStartsAndCompletesNativeCommandsWithoutOpeningTheWebsite() {
        val instrumentation=InstrumentationRegistry.getInstrumentation()
        val result=java.util.concurrent.atomic.AtomicReference<org.mozilla.geckoview.GeckoResult<org.mozilla.geckoview.WebExtension>>()
        instrumentation.runOnMainSync {
            result.set(App.runtime.webExtensionController.ensureBuiltIn("resource://android/assets/ficbook_extension/","ficbook-reader@app"))
        }
        val extension=result.get().poll(20000)
        assertNotNull(extension)
        instrumentation.runOnMainSync { App.downloads.attach(extension!!) }
        val deadline=SystemClock.elapsedRealtime()+60000
        var state=JSONObject()
        while (SystemClock.elapsedRealtime()<deadline) {
            instrumentation.runOnMainSync { state=App.downloads.snapshot() }
            if (state.optBoolean("workerReady")) break
            SystemClock.sleep(100)
        }
        assertTrue("Native worker never became ready: $state",state.optBoolean("workerReady"))
        assertFalse(state.optBoolean("busy"))
        // Optional live verification is opt-in; ordinary runs use a completed local copy.
        val liveWork=InstrumentationRegistry.getArguments().getString("downloadWork")
        val work=liveWork ?: ("8"+SystemClock.elapsedRealtime())
        val payload=JSONObject().put("work",work)
        assertNull(runCatching { App.offlineStore.request("work",payload) }.getOrNull())
        try {
            if (liveWork==null) {
                val token=App.offlineStore.request("begin",JSONObject(payload.toString()).put("title","Worker test")
                    .put("chapters",JSONArray().put(JSONObject().put("id","root").put("title","Text")))).getString("token")
                App.offlineStore.request("put",JSONObject(payload.toString()).put("token",token).put("part","root").put("html","<p>Worker test</p>"))
                App.offlineStore.request("finish",JSONObject(payload.toString()).put("token",token))
                instrumentation.runOnMainSync {
                    App.downloads.command(JSONObject(payload.toString()).put("op","start"))
                    App.downloads.command(JSONObject(payload.toString()).put("op","pause"))
                    App.downloads.fail("Test worker failure")
                    state=App.downloads.snapshot()
                }
                assertFalse(state.optBoolean("busy"))
                assertFalse(state.optBoolean("stopping"))
                assertFalse(state.optBoolean("workerReady"))
                assertEquals("paused",state.optString("state"))
            }
            instrumentation.runOnMainSync { App.downloads.command(JSONObject(payload.toString()).put("op","start")) }
            val finishBy=SystemClock.elapsedRealtime()+90000
            do {
                SystemClock.sleep(100)
                instrumentation.runOnMainSync { state=App.downloads.snapshot() }
            } while (state.optBoolean("busy") && SystemClock.elapsedRealtime()<finishBy)
            assertFalse("Worker command did not finish: $state",state.optBoolean("busy"))
            assertEquals("Worker command failed: $state","complete",state.optString("state"))
            val saved=App.offlineStore.request("work",payload)
            assertEquals(saved.getJSONArray("chapters").length(),saved.getInt("saved"))
            for (index in 0 until saved.getJSONArray("chapters").length()) {
                val part=saved.getJSONArray("chapters").getJSONObject(index).getString("id")
                assertTrue(App.offlineStore.request("chapter",JSONObject(payload.toString()).put("part",part)).getString("html").isNotEmpty())
            }
        } finally {
            instrumentation.runOnMainSync { App.downloads.command(JSONObject(payload.toString()).put("op","pause")) }
            App.offlineStore.executor.submit { App.offlineStore.request("delete",payload) }.get()
            instrumentation.runOnMainSync { App.downloads.forgetWork(work) }
        }
    }
    @Test fun partialDownloadsSurviveReopeningAndFinishOnlyWhenComplete() {
        val token = begin(); put(token,"1"); fails { store.request("finish", data("token" to token)) }
        store.executor.shutdownNow();store.imageExecutor.shutdownNow();store.close(); store = OfflineStore(context,name)
        assertEquals(1,store.request("work",data()).getInt("saved"))
        assertEquals("paused",store.request("work",data()).getString("status"));fails { put(token,"2") }
        assertEquals("<b>Описание</b>",store.request("work",data()).getJSONObject("card").getString("summaryHtml"))
        val resumed=begin();put(resumed,"2"); assertEquals("complete",store.request("finish",data("token" to resumed)).getString("status"))
        val refreshed=store.request("card",data("title" to "Новая карточка","card" to JSONObject().put("version",1).put("summaryHtml","<b>Новое описание</b>")))
        assertEquals(2,refreshed.getInt("saved")); assertEquals("complete",refreshed.getString("status"))
        assertEquals("Новая карточка",refreshed.getString("title"));assertEquals("<b>Новое описание</b>",refreshed.getJSONObject("card").getString("summaryHtml"))
    }
    @Test fun cancellationAndDeletionRejectLateWrites() {
        val token = begin(); put(token,"1"); store.request("cancel",data())
        fails { put(token,"2") }; assertEquals(1,store.request("work",data()).getInt("saved"))
        val next = begin(); store.request("delete",data()); fails { put(next,"1") }
        assertEquals(0,store.request("list",JSONObject()).getJSONArray("works").length())
    }
    @Test fun partialResumeRefreshesChangedChaptersAndWaitsForTheExactReadingChapter() {
        fun manifest(revision: String) = data("title" to "Work","chapters" to JSONArray()
            .put(JSONObject().put("id","1").put("title","One").put("revision",revision))
            .put(JSONObject().put("id","2").put("title","Two").put("revision","v1"))
            .put(JSONObject().put("id","3").put("title","Three").put("revision","v1")))
        val first=store.request("begin",manifest("v1")).getString("token")
        put(first,"1","old-one");put(first,"2","unchanged-two")
        val values=JSONObject().put("fic_last_active_123","3").put("fic_pos_123_3","0.7")
        store.request("progress",data("updated" to System.currentTimeMillis(),"values" to values))
        store.request("pause",data("token" to first))
        val resumed=store.request("begin",manifest("v2"))
        assertEquals(1,resumed.getInt("saved"))
        fails { store.request("chapter",data("part" to "1")) }
        assertEquals("unchanged-two",store.request("chapter",data("part" to "2")).getString("html"))
        val listed=store.request("list",JSONObject()).getJSONArray("works").getJSONObject(0)
        assertEquals("3",listed.getString("resumePart"));assertFalse(listed.getBoolean("resumeAvailable"))
        val token=resumed.getString("token");put(token,"1","new-one");put(token,"3","new-three")
        val complete=store.request("finish",data("token" to token))
        assertTrue(complete.getBoolean("resumeAvailable"))
        assertEquals("0.7",complete.getJSONObject("progress").getJSONObject("values").getString("fic_pos_123_3"))
        val initialUpdate=store.request("begin",manifest("v2").put("update",true)).getString("token")
        put(initialUpdate,"1","staged-one");put(initialUpdate,"2","staged-two")
        store.request("pause",data("token" to initialUpdate))
        val next=store.request("begin",manifest("v3").put("update",true))
        assertEquals(1,next.getInt("saved"))
        assertEquals("new-one",store.request("chapter",data("part" to "1")).getString("html"))
        put(next.getString("token"),"1","latest-one");put(next.getString("token"),"3","latest-three")
        store.request("finish",data("token" to next.getString("token")))
        assertEquals("latest-one",store.request("chapter",data("part" to "1")).getString("html"))
        assertEquals("staged-two",store.request("chapter",data("part" to "2")).getString("html"))
        val reset=store.request("reset-progress",data("parts" to JSONArray().put("3"),"updated" to System.currentTimeMillis()+1))
        assertTrue(reset.getJSONObject("values").isNull("fic_last_active_123"))
        val afterReset=store.request("work",data())
        assertFalse(afterReset.getBoolean("hasResume"));assertFalse(afterReset.getBoolean("resumeMissing"))
        assertEquals("1",afterReset.getString("resumePart"));assertTrue(afterReset.getBoolean("resumeAvailable"))
    }
    @Test fun largeUnicodeChapterUsesSmallRowsAndRoundTripsWithoutLoss() {
        val token = begin(); val html = "<div>" + "Текст😀".repeat(220000) + "</div>"; put(token,"1",html)
        assertEquals(html,store.request("chapter",data("part" to "1")).getString("html"))
    }
    @Test fun failedUpdateRetainsTheOldCopyAndCannotFinishPrematurely() {
        val token = begin(); put(token,"1","old-1"); put(token,"2","old-2"); store.request("finish",data("token" to token))
        val update = begin(true,"Новая работа"); put(update,"1","new-1"); fails { store.request("finish",data("token" to update)) }
        assertEquals("Работа",store.request("work",data()).getString("title"))
        assertEquals("old-1",store.request("chapter",data("part" to "1")).getString("html"))
        assertEquals("old-2",store.request("chapter",data("part" to "2")).getString("html"))
        store.executor.shutdownNow();store.imageExecutor.shutdownNow();store.close();store=OfflineStore(context,name)
        fails { put(update,"2") };val resumed=begin(true,"Новая работа")
        assertEquals(1,store.request("download-state",data("token" to resumed)).getInt("saved"))
        assertEquals("old-1",store.request("chapter",data("part" to "1")).getString("html"))
        put(resumed,"2","new-2"); store.request("finish",data("token" to resumed))
        assertEquals("Новая работа",store.request("work",data()).getString("title"))
        assertEquals("new-1",store.request("chapter",data("part" to "1")).getString("html"))
        assertEquals("new-2",store.request("chapter",data("part" to "2")).getString("html"))
        assertEquals(0,store.readableDatabase.rawQuery("SELECT COUNT(*) FROM updates",null).use { it.moveToFirst();it.getInt(0) })
    }
    @Test fun repeatedBeginAndFinishDoNotResetCommittedChapters() {
        val token=UUID.randomUUID().toString();val payload=data("token" to token,"title" to "Работа","chapters" to JSONArray().put(JSONObject().put("id","root").put("title","Текст")))
        store.request("begin",payload);put(token,"root","complete-text")
        assertEquals(1,store.request("begin",payload).getInt("saved"))
        store.request("finish",data("token" to token));assertEquals("complete",store.request("finish",data("token" to token)).getString("status"))
        assertTrue(store.request("download-state",data("token" to token)).getBoolean("owned"))
        assertEquals("complete-text",store.request("chapter",data("part" to "root")).getString("html"))
    }
    @Test fun upgradingLegacyStoragePreservesPublishedTextAndProgress() {
        val legacy=context.openOrCreateDatabase(name,0,null)
        try {
            legacy.execSQL("CREATE TABLE works (id TEXT PRIMARY KEY,meta TEXT NOT NULL,token TEXT NOT NULL,status TEXT NOT NULL,error TEXT NOT NULL DEFAULT '',modified INTEGER NOT NULL)")
            legacy.execSQL("CREATE TABLE chapters (work TEXT NOT NULL,part TEXT NOT NULL,bytes INTEGER NOT NULL,generation TEXT NOT NULL,PRIMARY KEY(work,part))")
            legacy.execSQL("CREATE TABLE chapter_chunks (work TEXT NOT NULL,part TEXT NOT NULL,seq INTEGER NOT NULL,html TEXT NOT NULL,PRIMARY KEY(work,part,seq))")
            legacy.execSQL("CREATE TABLE progress (work TEXT PRIMARY KEY,data TEXT NOT NULL,updated INTEGER NOT NULL)")
            legacy.execSQL("CREATE TABLE settings (id INTEGER PRIMARY KEY,value TEXT NOT NULL,updated INTEGER NOT NULL)")
            val meta=JSONObject().put("id","123").put("title","Старая книга").put("chapters",JSONArray().put(JSONObject().put("id","root").put("title","Текст")))
            legacy.execSQL("INSERT INTO works VALUES(?,?,?,'complete','',1)",arrayOf("123",meta.toString(),UUID.randomUUID().toString()))
            legacy.execSQL("INSERT INTO chapters VALUES('123','root',3,'old')");legacy.execSQL("INSERT INTO chapter_chunks VALUES('123','root',0,'old')")
            legacy.execSQL("INSERT INTO progress VALUES('123',?,1)",arrayOf(JSONObject().put("fic_pos_123_root","0.7").toString()));legacy.version=1
        } finally { legacy.close() }
        val work=store.request("chapter",data("part" to "root"))
        assertEquals(2,store.readableDatabase.version);assertEquals("old",work.getString("html"));assertEquals("Старая книга",work.getString("title"))
        assertEquals("0.7",work.getJSONObject("progress").getJSONObject("values").getString("fic_pos_123_root"))
    }
    @Test fun progressRejectsStaleWritesAndSurvivesDownloadRemoval() {
        begin(); val now = System.currentTimeMillis()
        store.request("progress",data("updated" to now,"values" to JSONObject().put("fic_pos_123_1","0.7")))
        store.request("progress",data("updated" to now-1,"values" to JSONObject().put("fic_pos_123_1","0.1")))
        assertEquals("0.7",store.request("work",data()).getJSONObject("progress").getJSONObject("values").getString("fic_pos_123_1"))
        store.request("delete",data()); begin()
        assertEquals("0.7",store.request("work",data()).getJSONObject("progress").getJSONObject("values").getString("fic_pos_123_1"))
        store.request("delete",data())
        store.request("reset-progress",data("updated" to now+2,"parts" to JSONArray().put("1"))); begin()
        assertTrue(store.request("work",data()).getJSONObject("progress").getJSONObject("values").isNull("fic_pos_123_1"))
        fails { store.request("progress",data("updated" to now+3,"values" to JSONObject().put("fic_pos_999_1","1"))) }
    }
    @Test fun librarySummariesDoNotTransferChapterBodiesAndValidateInput() {
        val token = begin(); put(token,"1")
        val summary = store.request("list",JSONObject()).getJSONArray("works").getJSONObject(0)
        assertFalse(summary.has("chapters")); assertEquals(2,summary.getInt("chapterCount")); assertEquals("1",summary.getString("resumePart"))
        assertFalse(summary.has("card"))
        fails { store.request("begin",data("title" to "Wrong","chapters" to JSONArray().put(JSONObject().put("id","../escape")))) }
        assertEquals("Работа",store.request("work",data()).getString("title"))
    }
    @Test fun localLibraryAndExistingReaderOpenThroughNativeNavigation() {
        val instrumentation = InstrumentationRegistry.getInstrumentation()
        val work = UUID.randomUUID().toString()
        val payload = JSONObject().put("work", work)
        val db = App.offlineStore
        val token = db.request("begin", JSONObject(payload.toString()).put("title", "Проверка офлайн-чтения").put("chapters", JSONArray().put(JSONObject().put("id","root").put("title","Единственная глава")))).getString("token")
        db.request("put", JSONObject(payload.toString()).put("token",token).put("part","root").put("html","<div class=title-area><h2>Единственная глава</h2></div><div id=content class=js-part-text>" + "<p>Сохранённый текст работает без сайта.</p>".repeat(150) + "</div>"))
        db.request("finish",JSONObject(payload.toString()).put("token",token))
        val device = UiDevice.getInstance(instrumentation)
        device.wakeUp(); device.executeShellCommand("wm dismiss-keyguard")
        val offline=InstrumentationRegistry.getArguments().getString("offline")=="true"
        val wifiWasOn=device.executeShellCommand("settings get global wifi_on").trim()=="1"
        val dataWasOn=device.executeShellCommand("settings get global mobile_data").trim()=="1"
        if (offline) { device.executeShellCommand("svc wifi disable"); device.executeShellCommand("svc data disable"); SystemClock.sleep(800) }
        val activity = instrumentation.startActivitySync(Intent(context,MainActivity::class.java).setAction(if (offline) Intent.ACTION_MAIN else MainActivity.ACTION_DOWNLOADS).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK))
        fun capture(name: String) { if (InstrumentationRegistry.getArguments().getString("capture") == "true") device.takeScreenshot(File(context.cacheDir,name)) }
        fun label(text: String) = device.findObject(UiSelector().descriptionContains(text)).takeIf { it.exists() } ?: device.findObject(UiSelector().textContains(text))
        fun waitForLabel(text: String, timeout: Long): Boolean {
            val deadline = SystemClock.uptimeMillis()+timeout
            while (SystemClock.uptimeMillis()<deadline) { if (label(text).exists()) return true; SystemClock.sleep(200) }
            return false
        }
        fun clickLabel(text: String): Boolean {
            fun find(node: AccessibilityNodeInfo): Boolean {
                if ((node.text?.toString() == text || node.contentDescription?.toString() == text) && node.isClickable) {
                    return node.performAction(AccessibilityNodeInfo.ACTION_CLICK)
                }
                for (i in 0 until node.childCount) { val child = node.getChild(i) ?: continue; if (find(child)) return true }
                return false
            }
            // Gecko accessibility bounds can include the status inset twice. Use
            // the semantic click action instead of injecting those coordinates.
            return instrumentation.uiAutomation.rootInActiveWindow?.let { find(it) } ?: false
        }
        try {
            val opened = waitForLabel("Проверка офлайн-чтения",30000)
            capture("offline-library-test.png")
            assertTrue("Local library did not open",opened)
            assertTrue("Saved title was not clickable",clickLabel("Проверка офлайн-чтения"))
            assertTrue("Local work card did not open",waitForLabel("Список глав",10000))
            assertTrue(clickLabel("Читать"))
            val mounted = waitForLabel("Меню настроек",20000)
            SystemClock.sleep(500)
            capture("offline-reader-test.png")
            assertTrue("Existing reader did not mount",mounted)
            SystemClock.sleep(700)
            device.swipe(device.displayWidth/2,device.displayHeight*3/4,device.displayWidth/2,device.displayHeight/4,20)
            fun position() = db.request("work",payload).getJSONObject("progress").getJSONObject("values").optDouble("fic_pos_"+work+"_root",0.0)
            val progressDeadline = SystemClock.uptimeMillis()+10000
            while (position()<=0.01 && SystemClock.uptimeMillis()<progressDeadline) SystemClock.sleep(200)
            // Wait for fling/debounced writes to settle before comparing lifecycle
            // restoration; the first saved value can be mid-swipe.
            var before = position(); var stableSince=SystemClock.uptimeMillis()
            val settleDeadline=stableSince+5000
            while (SystemClock.uptimeMillis()<settleDeadline && SystemClock.uptimeMillis()-stableSince<800) {
                SystemClock.sleep(100); val current=position()
                if (kotlin.math.abs(current-before)>0.0005) { before=current; stableSince=SystemClock.uptimeMillis() }
            }
            capture("offline-reader-scrolled-test.png")
            assertTrue("Reader did not persist its real scroll position",before>0.01)
            if (!context.getSystemService(KeyguardManager::class.java).isDeviceSecure) {
                device.sleep(); SystemClock.sleep(1000); device.wakeUp()
                if (context.getSystemService(KeyguardManager::class.java).isKeyguardLocked) {
                    device.pressMenu(); SystemClock.sleep(300)
                    if (context.getSystemService(KeyguardManager::class.java).isKeyguardLocked) device.swipe(device.displayWidth/2,device.displayHeight-150,device.displayWidth/2,200,20)
                }
                assertTrue(waitForLabel("Меню настроек",20000)); SystemClock.sleep(1700)
            }
            device.pressHome(); SystemClock.sleep(700)
            instrumentation.runOnMainSync { context.startActivity(Intent(context,MainActivity::class.java).setAction(Intent.ACTION_MAIN).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_REORDER_TO_FRONT)) }
            assertTrue("Reader did not return from background",waitForLabel("Меню настроек",20000)); SystemClock.sleep(1700)
            val after = position()
            assertTrue("Foreground return lost the reading position: " + before + " -> " + after,kotlin.math.abs(after-before)<0.03)
            assertTrue(clickLabel("Меню настроек")); SystemClock.sleep(500); device.pressBack()
            assertTrue("Reader controls stopped responding after return",waitForLabel("Меню настроек",10000))
            device.pressBack()
            assertTrue(waitForLabel("Проверка офлайн-чтения",10000))
        } finally {
            instrumentation.runOnMainSync { activity.finish() }; runCatching { db.request("delete",payload) }
            if (offline) { device.executeShellCommand("svc wifi " + if (wifiWasOn) "enable" else "disable"); device.executeShellCommand("svc data " + if (dataWasOn) "enable" else "disable") }
        }
    }
    @Test fun sharedSettingsAreIndependentOfWorkProgressAndIgnoreStaleValues() {
        val now = System.currentTimeMillis()
        store.request("settings",JSONObject().put("value","{\"fontSize\":25}").put("updated",now))
        begin(); store.request("progress",data("updated" to now+1,"values" to JSONObject().put("fic_pos_123_1","0.3")))
        store.request("settings",JSONObject().put("value","{\"fontSize\":12}").put("updated",now-1))
        assertEquals(25,JSONObject(store.request("settings",JSONObject()).getString("value")).getInt("fontSize"))
        assertEquals("0.3",store.request("work",data()).getJSONObject("progress").getJSONObject("values").getString("fic_pos_123_1"))
    }
    @Test fun manyLargeAnchorsCannotExhaustCursorWindowOrLoseChapterPercentages() {
        val chapters = JSONArray(); (1..84).forEach { chapters.put(JSONObject().put("id",it.toString()).put("title","Глава " + it)) }
        store.request("begin",data("title" to "Большая работа","chapters" to chapters))
        val anchor = JSONObject().put("quote","Текст😀".repeat(4000)).toString()
        val now = System.currentTimeMillis()
        for (batch in 0 until 12) {
            val values = JSONObject()
            for (part in batch*7+1..batch*7+7) { values.put("fic_pos_123_"+part,"0.7"); values.put("fic_anchor_123_"+part,anchor) }
            values.put("fic_last_active_123",(batch*7+7).toString())
            store.request("progress",data("updated" to now+batch,"values" to values))
        }
        val values = store.request("work",data()).getJSONObject("progress").getJSONObject("values")
        assertTrue(values.toString().toByteArray(Charsets.UTF_8).size <= 1536*1024)
        (1..84).forEach { assertEquals("0.7",values.getString("fic_pos_123_"+it)) }
        assertEquals(anchor,values.getString("fic_anchor_123_84"))
    }
}
