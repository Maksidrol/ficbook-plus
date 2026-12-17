package com.ficbook.app

import java.net.URI

internal object OfflinePolicy {
    private val searchSpaces = Regex("[\\s\u00a0\u202f]+")
    fun librarySearchText(value: String): String = java.text.Normalizer.normalize(value,java.text.Normalizer.Form.NFKC)
        .lowercase(java.util.Locale.ROOT).replace('ё','е').replace(searchSpaces," ").trim()
    fun librarySearchMatches(title: String, author: String, query: String): Boolean =
        librarySearchText(title).contains(query) || librarySearchText(author).contains(query)
    fun retryAfterDelay(value: String, now: Long): Long? {
        val text = value.trim().take(256)
        if (text.isEmpty()) return null
        if (text.all { it in '0'..'9' }) {
            val seconds = text.toLongOrNull() ?: return Long.MAX_VALUE
            return if (seconds > Long.MAX_VALUE / 1000) Long.MAX_VALUE else seconds * 1000
        }
        return runCatching {
            val date = java.time.ZonedDateTime.parse(text,java.time.format.DateTimeFormatter.RFC_1123_DATE_TIME).toInstant().toEpochMilli()
            (date - now).coerceAtLeast(0)
        }.getOrNull()
    }
    fun persistedDelay(until: Long, savedAt: Long, now: Long): Long = (until - maxOf(savedAt,now)).coerceAtLeast(0)
    fun shouldPrepareSite(initialLoad: Boolean, failed: Boolean, url: String, hasSavedState: Boolean = false): Boolean {
        if (initialLoad) return !hasSavedState
        if (!failed) return false
        return runCatching {
            val uri = URI(url); val host = uri.host?.lowercase(java.util.Locale.ROOT).orEmpty()
            uri.scheme in listOf("http", "https") && uri.userInfo == null &&
                (host == "ficbook.net" || host.endsWith(".ficbook.net")) && uri.path in listOf("", "/")
        }.getOrDefault(false)
    }
    private val identifier = Regex("(?:[0-9]{1,20}|[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{4}-[0-9a-fA-F]{12})")
    fun id(value: String): Boolean = identifier.matches(value)
    fun part(value: String): Boolean = value == "root" || id(value)
    fun archivePage(value: String, work: String): Boolean = runCatching {
        val uri=URI(value); val prefix="/readfic/$work"
        id(work) && uri.scheme=="https" && uri.host=="ficbook.net" && uri.port==-1 &&
            uri.rawUserInfo==null && uri.rawQuery==null && uri.rawFragment==null &&
            (uri.rawPath==prefix || uri.rawPath.startsWith("$prefix/") && id(uri.rawPath.removePrefix("$prefix/")))
    }.getOrDefault(false)
    fun local(value: String, base: String?): Boolean = runCatching {
        val uri = URI(value); val origin = URI(base ?: return false)
        uri.scheme == "moz-extension" && uri.rawAuthority == origin.rawAuthority &&
            uri.path == origin.path + "offline.html" && uri.userInfo == null
    }.getOrDefault(false)
    fun progressKey(key: String, work: String): Boolean = key == "fic_last_active_$work" ||
        key == "fic_furthest_read_$work" ||
        listOf("fic_pos_${work}_", "fic_anchor_${work}_").any { key.startsWith(it) && part(key.removePrefix(it)) }
    const val MAX_CHAPTER_BYTES = 8 * 1024 * 1024
    const val MAX_LIBRARY_BYTES = 1024L * 1024 * 1024
    fun globalImageLimit(host: String, status: Int, challenge: String): Boolean {
        val name=host.lowercase(java.util.Locale.ROOT)
        return (name=="ficbook.net" || name.endsWith(".ficbook.net")) && (status==429 || challenge.equals("challenge",true))
    }
    fun matchesPendingDownload(requested: String, pending: String, url: String, connection: String, previous: String): Boolean = runCatching {
        val uri=URI(url); val host=uri.host?.lowercase(java.util.Locale.ROOT).orEmpty()
        id(requested) && requested==pending && connection.isNotEmpty() && connection!=previous && uri.userInfo==null &&
            uri.scheme in listOf("http","https") && (host=="ficbook.net" || host.endsWith(".ficbook.net")) && uri.path.trimEnd('/')=="/readfic/$requested"
    }.getOrDefault(false)
    fun imageSampleSize(width: Int, height: Int): Int {
        require(width in 1..32768 && height in 1..32768) { "Неверный размер изображения" }
        var sample=1
        while ((width.toLong()+sample-1)/sample * ((height.toLong()+sample-1)/sample)>4_000_000L) sample*=2
        return sample
    }
}

/** A single batch and one HTTP request, with monotonic timing and persisted server feedback. */
internal class DownloadRequestGate(
    private val clock: () -> Long,
    private val save: (Long,Long,Int) -> Unit,
    initialWait: Long = 0,
    initialBlock: Long = 0,
    initialStrikes: Int = 0,
) {
    data class Permit(val waitMs: Long = 0, val blockedMs: Long = 0)
    companion object { const val INTERVAL = 2000L; const val REQUEST_TIMEOUT = 60000L; const val LEASE_TIMEOUT = 120000L }
    private var next = add(clock(),initialWait.coerceIn(0,REQUEST_TIMEOUT + INTERVAL))
    private var blocked = add(clock(),initialBlock.coerceAtLeast(0))
    private var strikes = initialStrikes.coerceIn(0,8)
    private var lease: String? = null
    private var work = ""
    private var expires = 0L
    private var flight: String? = null
    private var flightUntil = 0L
    private var imageFlight = false
    private var navigationWork: String? = null
    private fun add(time: Long, delay: Long) = if (delay > Long.MAX_VALUE-time) Long.MAX_VALUE else time+delay
    private fun persist() { val now=clock(); save((next-now).coerceAtLeast(0),(blocked-now).coerceAtLeast(0),strikes) }
    @Synchronized fun blockedMs(): Long = (blocked-clock()).coerceAtLeast(0)
    @Synchronized fun navigationWaitMs(): Long {
        val now=clock()
        return (maxOf(next,flightUntil,blocked,if (lease!=null) expires else 0)-now).coerceAtLeast(0)
    }
    @Synchronized fun beginNavigation(id: String): Boolean {
        if (navigationWaitMs()>0) return false
        // Reserve the initial Gecko page too. If its script never arrives, a restart/retry
        // still observes a full timeout plus interval instead of issuing another request.
        next=add(clock(),REQUEST_TIMEOUT+INTERVAL); navigationWork=id; persist(); return true
    }
    @Synchronized fun acquire(id: String): String? {
        val now=clock()
        if (blocked > now || (lease != null && expires > now)) return null
        // The downloader runs after the requested work document arrives. Start the
        // response interval here; a different work cannot consume that reservation.
        if (navigationWork==id) next=add(now,INTERVAL)
        navigationWork=null
        lease=java.util.UUID.randomUUID().toString(); work=id; expires=add(now,LEASE_TIMEOUT)
        // Reserve only actual requests. Acquiring an idle batch is not HTTP traffic.
        persist(); return lease
    }
    @Synchronized fun permit(id: String, token: String, image: Boolean): Permit {
        val now=clock(); check(lease==token && work==id && expires>now) { "Загрузка остановлена" }
        expires=add(now,LEASE_TIMEOUT)
        if (blocked>now) return Permit(blockedMs=blocked-now)
        val wait=maxOf(next,flightUntil)-now
        if (wait>0) return Permit(waitMs=wait)
        flight=token; imageFlight=image; flightUntil=add(now,REQUEST_TIMEOUT)
        next=add(flightUntil,INTERVAL); persist(); return Permit()
    }
    @Synchronized fun granted(token: String, id: String? = null): Boolean = lease==token && expires>clock() && flight==token && imageFlight && (id==null || work==id)
    @Synchronized fun finished(token: String, nativeImage: Boolean = false) {
        if (flight!=token || (imageFlight && !nativeImage)) return
        flight=null; flightUntil=0; imageFlight=false
        next=maxOf(blocked,add(clock(),INTERVAL)); persist()
    }
    @Synchronized fun release(token: String, completed: Boolean = false) {
        if (lease!=token) return
        lease=null; work=""; expires=0
        if (completed) strikes=0
        persist() // Keep an unresolved HTTP reservation even after its document disappears.
    }
    @Synchronized fun interrupt(token: String): String? {
        if (lease!=token) return null
        val id=work; release(token); return id
    }
    @Synchronized fun block(status: Int, retryDelay: Long = 0): Long {
        strikes=(strikes+1).coerceAtMost(8)
        val base = when (status) { 403,0 -> 30*60000L; 429 -> 15*60000L; else -> 5*60000L }
        val delay=maxOf((base * (1L shl (strikes-1))).coerceAtMost(2*60*60000L),retryDelay)
        blocked=maxOf(blocked,add(clock(),delay)); persist(); return blockedMs()
    }
}
