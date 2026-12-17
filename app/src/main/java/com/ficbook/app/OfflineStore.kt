package com.ficbook.app

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper
import org.json.JSONArray
import org.json.JSONObject
import java.util.UUID
import java.util.concurrent.Executors
import java.net.URL
import java.io.ByteArrayOutputStream
import java.util.Base64
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import org.mozilla.geckoview.GeckoWebExecutor
import org.mozilla.geckoview.GeckoResult
import org.mozilla.geckoview.WebRequest
import java.util.concurrent.TimeoutException

/** One persistent queue and transactional chapter copies; never stores account credentials. */
internal class OfflineStore(context: Context, name: String = "offline_library.db") : SQLiteOpenHelper(context, name, null, 2) {
    val executor = Executors.newSingleThreadExecutor()
    val imageExecutor = Executors.newSingleThreadExecutor()
    private val storageDirectory = context.filesDir
    @Volatile private var storeClosed = false
    private var reclaimScheduled = false
    private val imagePrefs=context.getSharedPreferences("offline_image_blocks",Context.MODE_PRIVATE)
    private val webExecutor by lazy { GeckoWebExecutor(App.runtime) }
    private val requestPrefs = context.getSharedPreferences("offline_requests",Context.MODE_PRIVATE)
    private val requestSavedAt = requestPrefs.getLong("saved",0)
    internal val requests = DownloadRequestGate(
        { android.os.SystemClock.elapsedRealtime() },
        { wait,block,strikes ->
            val now=System.currentTimeMillis()
            fun deadline(delay: Long) = if (delay>Long.MAX_VALUE-now) Long.MAX_VALUE else now+delay
            check(requestPrefs.edit().putLong("next",deadline(wait)).putLong("blocked",deadline(block)).putLong("saved",now).putInt("strikes",strikes).commit()) { "Не удалось сохранить паузу загрузки" }
        },
        OfflinePolicy.persistedDelay(requestPrefs.getLong("next",0),requestSavedAt,System.currentTimeMillis()),
        OfflinePolicy.persistedDelay(requestPrefs.getLong("blocked",0),requestSavedAt,System.currentTimeMillis()),
        requestPrefs.getInt("strikes",0),
    )
    private fun requestState(): JSONObject {
        val delay=requests.blockedMs(); val now=System.currentTimeMillis()
        return JSONObject().put("blockedMs",delay).put("blockedUntil",if (delay>Long.MAX_VALUE-now) Long.MAX_VALUE else now+delay)
    }
    private fun downloadControl(data: JSONObject): JSONObject {
        val token=data.optString("lease")
        return when(data.optString("op")) {
            "state" -> requestState()
            "acquire" -> { val id=data.getString("work"); require(OfflinePolicy.id(id)); val lease=requests.acquire(id); requestState().put("lease",lease ?: JSONObject.NULL).put("busy",lease==null && requests.blockedMs()==0L) }
            "permit" -> { val permit=requests.permit(data.getString("work"),token,data.optString("kind")=="image"); requestState().put("waitMs",permit.waitMs) }
            "finished" -> { requests.finished(token); JSONObject() }
            "release" -> { requests.release(token,data.optBoolean("completed")); JSONObject() }
            "block" -> { val status=data.optInt("status"); require(status==0 || status==403 || status==429 || status in 500..599); requests.block(status,OfflinePolicy.retryAfterDelay(data.optString("retryAfter"),System.currentTimeMillis()) ?: 0); requestState() }
            else -> error("Неизвестная операция загрузки")
        }
    }
    override fun onConfigure(db: SQLiteDatabase) { if (db.version == 0) db.execSQL("PRAGMA auto_vacuum=INCREMENTAL") }
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE works (id TEXT PRIMARY KEY, meta TEXT NOT NULL, token TEXT NOT NULL, status TEXT NOT NULL, error TEXT NOT NULL DEFAULT '', modified INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE chapters (work TEXT NOT NULL, part TEXT NOT NULL, bytes INTEGER NOT NULL, generation TEXT NOT NULL, PRIMARY KEY(work,part))")
        // Small rows also work with the 2 MiB CursorWindow on older Android versions.
        db.execSQL("CREATE TABLE chapter_chunks (work TEXT NOT NULL, part TEXT NOT NULL, seq INTEGER NOT NULL, html TEXT NOT NULL, PRIMARY KEY(work,part,seq))")
        db.execSQL("CREATE TABLE progress (work TEXT PRIMARY KEY, data TEXT NOT NULL, updated INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE settings (id INTEGER PRIMARY KEY CHECK(id=1), value TEXT NOT NULL, updated INTEGER NOT NULL)")
        createUpdateTables(db)
    }
    private fun createUpdateTables(db: SQLiteDatabase) {
        db.execSQL("CREATE TABLE updates (work TEXT PRIMARY KEY, meta TEXT NOT NULL, generation TEXT NOT NULL, complete_copy INTEGER NOT NULL)")
        db.execSQL("CREATE TABLE update_chapters (work TEXT NOT NULL, part TEXT NOT NULL, bytes INTEGER NOT NULL, generation TEXT NOT NULL, PRIMARY KEY(work,part))")
        db.execSQL("CREATE TABLE update_chunks (work TEXT NOT NULL, part TEXT NOT NULL, seq INTEGER NOT NULL, html TEXT NOT NULL, PRIMARY KEY(work,part,seq))")
    }
    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        require(oldVersion == 1 && newVersion == 2) { "Unsupported offline database version" }
        createUpdateTables(db)
    }
    override fun onOpen(db: SQLiteDatabase) {
        super.onOpen(db)
        if (!db.isReadOnly) {
            db.execSQL("UPDATE works SET status='paused',token=? WHERE status='downloading'",arrayOf(UUID.randomUUID().toString()))
            reclaimSpace()
        }
    }
    override fun close() { storeClosed = true; super.close() }
    private fun update(id: String): JSONObject? = readableDatabase.rawQuery("SELECT meta,generation,complete_copy FROM updates WHERE work=?",arrayOf(id)).use { c ->
        if (!c.moveToFirst()) null else JSONObject().put("meta",JSONObject(c.getString(0))).put("generation",c.getString(1)).put("completeCopy",c.getInt(2)==1)
    }
    private fun work(id: String): JSONObject? = readableDatabase.rawQuery("SELECT meta,status,error,modified FROM works WHERE id=?", arrayOf(id)).use { c ->
        if (!c.moveToFirst()) null else JSONObject(c.getString(0)).put("status", c.getString(1)).put("error", c.getString(2)).put("modified", c.getLong(3))
    }
    private fun progress(id: String): JSONObject = readableDatabase.rawQuery("SELECT data,updated FROM progress WHERE work=?", arrayOf(id)).use { c ->
        if (c.moveToFirst()) JSONObject().put("values", JSONObject(c.getString(0))).put("updated", c.getLong(1)) else JSONObject().put("values", JSONObject()).put("updated", 0)
    }
    private fun hasProgress(id: String): Boolean = readableDatabase.rawQuery("SELECT 1 FROM progress WHERE work=?", arrayOf(id)).use { it.moveToFirst() }
    private fun boundedProgress(id: String, values: JSONObject): String {
        val limit = 1536 * 1024
        var json = values.toString(); var bytes = json.toByteArray(Charsets.UTF_8).size
        if (bytes <= limit) return json
        val current = values.optString("fic_last_active_" + id)
        val furthest = runCatching { JSONObject(values.optString("fic_furthest_read_" + id)).optString("partId") }.getOrDefault("")
        val protected = setOf("fic_pos_${id}_$current", "fic_anchor_${id}_$current", "fic_pos_${id}_$furthest", "fic_anchor_${id}_$furthest")
        // Keep every percentage for the downloaded index, plus exact current/furthest anchors.
        // Old text anchors are a cache: bounding them avoids Android CursorWindow failures.
        val manifest = work(id)?.getJSONArray("chapters")
        val parts = if (manifest == null) emptySet() else (0 until manifest.length()).map { manifest.getJSONObject(it).getString("id") }.toSet()
        val keys = values.keys().asSequence().toList()
        keys.filter { it !in protected && (it.startsWith("fic_pos_${id}_") || it.startsWith("fic_anchor_${id}_")) && it.substringAfter("${id}_") !in parts }.forEach(values::remove)
        json = values.toString(); bytes = json.toByteArray(Charsets.UTF_8).size
        for (key in values.keys().asSequence().toList().filter { it.startsWith("fic_anchor_${id}_") && it !in protected }.sorted()) {
            if (bytes <= limit - 65536) break
            bytes -= key.toByteArray(Charsets.UTF_8).size + values.opt(key)?.toString().orEmpty().toByteArray(Charsets.UTF_8).size + 6
            values.remove(key)
        }
        json = values.toString()
        check(json.toByteArray(Charsets.UTF_8).size <= limit) { "Слишком много данных прогресса" }
        return json
    }
    private fun describe(id: String, downloading: Boolean = false): JSONObject {
        val published = work(id) ?: error("Работа не загружена")
        val pending = update(id)
        val result = if (downloading && pending!=null) JSONObject(pending.getJSONObject("meta").toString())
            .put("status",published.getString("status")).put("error",published.getString("error")).put("modified",published.getLong("modified")) else published
        if (pending!=null) result.put("update",true).put("hasCompleteCopy",pending.getBoolean("completeCopy"))
        if (downloading && pending!=null) result.put("staged",true)
        val table = if (downloading && pending!=null) "update_chapters" else "chapters"
        val saved = mutableMapOf<String, Long>()
        readableDatabase.rawQuery("SELECT part,bytes FROM $table WHERE work=?", arrayOf(id)).use { c -> while (c.moveToNext()) saved[c.getString(0)] = c.getLong(1) }
        val chapters = result.getJSONArray("chapters")
        var count = 0
        for (i in 0 until chapters.length()) { val item = chapters.getJSONObject(i); val exists = saved.containsKey(item.getString("id")); item.put("saved", exists); if (exists) count++ }
        val record=progress(id)
        val values=record.getJSONObject("values"); val lastKey="fic_last_active_"+id
        val last=if (values.isNull(lastKey)) "" else values.optString(lastKey)
        val target=last.ifEmpty { if (chapters.length()>0) chapters.getJSONObject(0).getString("id") else "" }
        val resume=(0 until chapters.length()).map { chapters.getJSONObject(it) }.firstOrNull { it.getString("id")==target }
        return result.put("saved", count).put("bytes", saved.values.sum()).put("progress",record)
            .put("resumePart",target).put("resumeAvailable",resume?.optBoolean("saved")==true)
            .put("hasResume",last.isNotEmpty()).put("resumeMissing",last.isNotEmpty() && resume==null)
    }
    private fun token(db: SQLiteDatabase, id: String, supplied: String) {
        val valid = db.rawQuery("SELECT token,status FROM works WHERE id=?", arrayOf(id)).use { it.moveToFirst() && it.getString(0) == supplied && it.getString(1) == "downloading" }
        check(valid) { "Загрузка остановлена" }
    }
    private fun transaction(block: (SQLiteDatabase) -> JSONObject): JSONObject {
        val db = writableDatabase; db.beginTransaction()
        return try { val result = block(db); db.setTransactionSuccessful(); result } finally { db.endTransaction() }
    }
    private fun ownsToken(id: String, supplied: String): Boolean = readableDatabase.rawQuery("SELECT token FROM works WHERE id=?",arrayOf(id)).use { it.moveToFirst() && it.getString(0)==supplied }
    internal fun interrupt(lease: String) {
        val id=requests.interrupt(lease) ?: return
        writableDatabase.execSQL("UPDATE works SET status='paused',token=?,error='' WHERE id=? AND status='downloading'",arrayOf(UUID.randomUUID().toString(),id))
    }
    @Synchronized private fun reclaimSpace() {
        if (reclaimScheduled || storeClosed || executor.isShutdown) return
        reclaimScheduled = true
        fun step() {
            var again = false
            try {
                if (!storeClosed) {
                    val db=writableDatabase
                    fun free()=db.rawQuery("PRAGMA freelist_count",null).use { it.moveToFirst(); it.getLong(0) }
                    val before=free()
                    if (before>0) db.rawQuery("PRAGMA incremental_vacuum(512)",null).use { while(it.moveToNext()) { /* Drain every vacuum step. */ } }
                    val after=free(); again=after>0 && after<before
                }
            } catch (_: Exception) { /* A committed deletion remains successful. */ }
            synchronized(this) {
                if (again && !storeClosed && !executor.isShutdown) executor.execute { step() } else reclaimScheduled=false
            }
        }
        executor.execute { step() }
    }
    fun request(action: String, data: JSONObject): JSONObject {
        if (action == "download-control") return downloadControl(data)
        if (action == "image") return image(data.getString("url"),data.getString("lease"),data.getString("work"))
        if (action == "download-page") return downloadPage(data.getString("url"),data.getString("lease"),data.getString("work"))
        if (action == "settings") return transaction { db ->
            val current = db.rawQuery("SELECT value,updated FROM settings WHERE id=1", null).use { c -> if (c.moveToFirst()) JSONObject().put("value",c.getString(0)).put("updated",c.getLong(1)) else JSONObject().put("value",JSONObject.NULL).put("updated",0) }
            if (data.has("value")) {
                val value = data.getString("value"); require(value.length <= 32000); JSONObject(value)
                val updated = data.getLong("updated"); require(updated in 0..System.currentTimeMillis()+60000)
                if (updated > current.getLong("updated")) {
                    db.execSQL("INSERT OR REPLACE INTO settings(id,value,updated) VALUES(1,?,?)", arrayOf<Any>(value, updated))
                    return@transaction JSONObject().put("value",value).put("updated",updated)
                }
            }
            current
        }
        if (action == "list") {
            val result = JSONArray()
            val offset = data.optInt("offset", 0).coerceAtLeast(0)
            require(!data.has("query") || data.opt("query") is String) { "Неверный поисковый запрос" }
            val text=data.optString("query"); require(text.length<=200) { "Слишком длинный поисковый запрос" }
            val query=OfflinePolicy.librarySearchText(text)
            val libraryTotal=readableDatabase.rawQuery("SELECT COUNT(*) FROM works",null).use { it.moveToFirst(); it.getInt(0) }
            val ids=mutableListOf<String>()
            val total: Int
            if (query.isEmpty()) {
                readableDatabase.rawQuery("SELECT w.id FROM works w LEFT JOIN progress p ON p.work=w.id ORDER BY COALESCE(p.updated,w.modified) DESC,w.modified DESC,w.id ASC LIMIT 40 OFFSET ?", arrayOf(offset.toString())).use { c -> while (c.moveToNext()) ids.add(c.getString(0)) }
                total=libraryTotal
            } else {
                var matches=0
                // SQLite LIKE folds only ASCII on older Android versions. Scan metadata
                // with Unicode matching before pagination; do not read chapter bodies.
                readableDatabase.rawQuery("SELECT w.id,w.meta FROM works w LEFT JOIN progress p ON p.work=w.id ORDER BY COALESCE(p.updated,w.modified) DESC,w.modified DESC,w.id ASC",null).use { c -> while (c.moveToNext()) {
                    val meta=JSONObject(c.getString(1))
                    if (!OfflinePolicy.librarySearchMatches(meta.optString("title"),meta.optString("author"),query)) continue
                    if (matches>=offset && ids.size<40) ids.add(c.getString(0))
                    matches++
                } }
                total=matches
            }
            for (id in ids) {
                val info = describe(id); val chapters = info.getJSONArray("chapters"); val record = info.getJSONObject("progress")
                info.put("chapterCount", chapters.length())
                info.remove("chapters"); info.remove("card"); info.put("progress", JSONObject().put("updated", record.getLong("updated")))
                result.put(info)
            }
            return JSONObject().put("works", result).put("total", total).put("libraryTotal",libraryTotal).put("offset", offset).put("query",query)
        }
        val id = data.optString("work")
        require(OfflinePolicy.id(id)) { "Неверный идентификатор работы" }
        return when (action) {
            "work" -> describe(id)
            "download-state" -> describe(id,true).put("owned",ownsToken(id,data.optString("token")))
            "chapter" -> {
                val part = data.getString("part"); require(OfflinePolicy.part(part))
                val html = readableDatabase.rawQuery("SELECT html FROM chapter_chunks WHERE work=? AND part=? ORDER BY seq", arrayOf(id, part)).use { c -> buildString { while (c.moveToNext()) append(c.getString(0)) } }.takeIf { it.isNotEmpty() } ?: error("Эта глава ещё не скачана")
                describe(id).put("html", html).put("part", part)
            }
            "card" -> transaction { db ->
                val meta=work(id) ?: error("Работа не скачана")
                if (meta.optString("status")!="downloading" && update(id)==null) {
                    val card=data.getJSONObject("card")
                    require(card.toString().toByteArray(Charsets.UTF_8).size<=256*1024) { "Карточка работы слишком большая" }
                    val title=data.getString("title").trim(); require(title.isNotEmpty() && title.length<=2000)
                    listOf("status","error","modified").forEach(meta::remove)
                    meta.put("card",card).put("title",title).put("author",data.optString("author").take(2000)).put("description",data.optString("description").take(16000))
                    require(meta.toString().toByteArray(Charsets.UTF_8).size<=1024*1024) { "Карточка работы слишком большая" }
                    db.execSQL("UPDATE works SET meta=? WHERE id=?",arrayOf(meta.toString(),id))
                }
                describe(id)
            }
            "begin" -> transaction { db ->
                val title = data.getString("title").trim(); require(title.isNotEmpty() && title.length <= 2000)
                val chapters = data.getJSONArray("chapters"); require(chapters.length() in 1..10000)
                val seen = mutableSetOf<String>(); val clean = JSONArray()
                for (i in 0 until chapters.length()) { val item = chapters.getJSONObject(i); val part = item.getString("id"); require(OfflinePolicy.part(part) && seen.add(part)); clean.put(JSONObject().put("id", part).put("title", item.optString("title").take(2000)).put("revision",item.optString("revision").take(2000))) }
                val incomingCover = data.optString("cover"); require(incomingCover.length <= 128 * 1024 && (incomingCover.isEmpty() || Regex("data:image/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+").matches(incomingCover)))
                val cover = incomingCover.ifEmpty { work(id)?.optString("cover") ?: "" }
                val meta = JSONObject().put("id", id).put("title", title).put("cover", cover).put("chapters", clean).put("update", data.optBoolean("update"))
                    .put("author", data.optString("author").take(2000)).put("description", data.optString("description").take(16000))
                val card=data.optJSONObject("card")?.takeIf { it.length()>0 } ?: work(id)?.optJSONObject("card")
                if (card!=null) {
                    require(card.toString().toByteArray(Charsets.UTF_8).size<=256*1024) { "Карточка работы слишком большая" }
                    meta.put("card",card)
                }
                require(meta.toString().toByteArray(Charsets.UTF_8).size <= 1024 * 1024) { "Оглавление слишком большое" }
                val token = data.optString("token").ifEmpty { UUID.randomUUID().toString() }; require(Regex("[0-9a-fA-F]{8}(?:-[0-9a-fA-F]{4}){3}-[0-9a-fA-F]{12}").matches(token))
                if (ownsToken(id,token)) return@transaction describe(id,true).put("token",token)
                val previous=update(id); val published=work(id)
                val incoming=(0 until clean.length()).associate { val c=clean.getJSONObject(it); c.getString("id") to c }
                fun pruneChanged(old: JSONArray, table: String, chunks: String) {
                    for (i in 0 until old.length()) {
                        val c=old.getJSONObject(i); val part=c.getString("id"); val next=incoming[part]
                        if (next==null || c.optString("title")!=next.optString("title") || c.optString("revision")!=next.optString("revision")) {
                            db.execSQL("DELETE FROM $table WHERE work=? AND part=?",arrayOf(id,part))
                            db.execSQL("DELETE FROM $chunks WHERE work=? AND part=?",arrayOf(id,part))
                        }
                    }
                }
                if (previous!=null || (published!=null && (data.optBoolean("update") || published.optString("status")=="complete"))) {
                    val generation=previous?.getString("generation") ?: UUID.randomUUID().toString()
                    if (previous!=null) {
                        pruneChanged(previous.getJSONObject("meta").getJSONArray("chapters"),"update_chapters","update_chunks")
                    }
                    meta.put("update",true)
                    db.execSQL("INSERT OR REPLACE INTO updates(work,meta,generation,complete_copy) VALUES(?,?,?,?)",arrayOf<Any>(id,meta.toString(),generation,if (previous?.optBoolean("completeCopy")==true || published?.optString("status")=="complete") 1 else 0))
                    db.execSQL("UPDATE works SET token=?,status='downloading',error='',modified=? WHERE id=?",arrayOf<Any>(token,System.currentTimeMillis(),id))
                } else {
                    if (published!=null) pruneChanged(published.getJSONArray("chapters"),"chapters","chapter_chunks")
                    meta.put("update",false)
                    db.execSQL("INSERT OR REPLACE INTO works(id,meta,token,status,error,modified) VALUES(?,?,?,'downloading','',?)", arrayOf<Any>(id, meta.toString(), token, System.currentTimeMillis()))
                }
                describe(id,true).put("token", token)
            }.also { reclaimSpace() }
            "put" -> transaction { db ->
                token(db, id, data.getString("token")); val part = data.getString("part")
                val pending=update(id); val table=if (pending==null) "chapters" else "update_chapters"; val chunks=if (pending==null) "chapter_chunks" else "update_chunks"
                val manifest = (pending?.getJSONObject("meta") ?: work(id)!!).getJSONArray("chapters"); require((0 until manifest.length()).any { manifest.getJSONObject(it).getString("id") == part })
                val html = data.getString("html"); val bytes = html.toByteArray(Charsets.UTF_8).size
                require(bytes in 1..OfflinePolicy.MAX_CHAPTER_BYTES) { "Глава слишком большая" }
                val current = listOf("chapters","update_chapters").sumOf { source ->
                    val condition=if (source==table) " WHERE NOT(work=? AND part=?)" else ""
                    db.rawQuery("SELECT COALESCE(SUM(bytes),0) FROM $source$condition",if (source==table) arrayOf(id,part) else null).use { it.moveToFirst(); it.getLong(0) }
                }
                check(current + bytes <= OfflinePolicy.MAX_LIBRARY_BYTES && storageDirectory.usableSpace > bytes + 20L * 1024 * 1024) { "Недостаточно места для загрузки" }
                db.execSQL("INSERT OR REPLACE INTO $table(work,part,bytes,generation) VALUES(?,?,?,?)", arrayOf<Any>(id, part, bytes, pending?.getString("generation") ?: data.getString("token")))
                db.execSQL("DELETE FROM $chunks WHERE work=? AND part=?", arrayOf(id, part))
                var offset = 0; var seq = 0
                while (offset < html.length) {
                    var end = minOf(html.length, offset + 128000)
                    if (end < html.length && Character.isHighSurrogate(html[end - 1]) && Character.isLowSurrogate(html[end])) end--
                    db.execSQL("INSERT INTO $chunks(work,part,seq,html) VALUES(?,?,?,?)", arrayOf<Any>(id, part, seq++, html.substring(offset, end))); offset = end
                }
                describe(id,true)
            }
            "finish" -> transaction { db ->
                if (ownsToken(id,data.getString("token")) && work(id)?.optString("status")=="complete") return@transaction describe(id)
                token(db, id, data.getString("token")); val pending=update(id); val info = describe(id,true); val chapters = info.getJSONArray("chapters")
                check(info.getInt("saved") == chapters.length()) { "Не все главы скачаны" }
                if (pending!=null) {
                    val refreshed = db.rawQuery("SELECT part FROM update_chapters WHERE work=? AND generation=?", arrayOf(id, pending.getString("generation"))).use { c -> buildSet { while (c.moveToNext()) add(c.getString(0)) } }
                    check((0 until chapters.length()).all { chapters.getJSONObject(it).getString("id") in refreshed }) { "Обновление не завершено" }
                    val oldBytes=db.rawQuery("SELECT COALESCE(SUM(bytes),0) FROM chapters WHERE work=?",arrayOf(id)).use { it.moveToFirst();it.getLong(0) }
                    val newBytes=info.getLong("bytes")
                    check(storageDirectory.usableSpace>newBytes+maxOf(oldBytes,newBytes)+20L*1024*1024) { "Недостаточно места для завершения обновления" }
                    db.execSQL("DELETE FROM chapters WHERE work=?",arrayOf(id)); db.execSQL("DELETE FROM chapter_chunks WHERE work=?",arrayOf(id))
                    db.execSQL("INSERT INTO chapters(work,part,bytes,generation) SELECT work,part,bytes,generation FROM update_chapters WHERE work=?",arrayOf(id))
                    db.execSQL("INSERT INTO chapter_chunks(work,part,seq,html) SELECT work,part,seq,html FROM update_chunks WHERE work=?",arrayOf(id))
                    db.execSQL("UPDATE works SET meta=? WHERE id=?",arrayOf(pending.getJSONObject("meta").put("update",false).toString(),id))
                    db.execSQL("DELETE FROM update_chapters WHERE work=?",arrayOf(id)); db.execSQL("DELETE FROM update_chunks WHERE work=?",arrayOf(id)); db.execSQL("DELETE FROM updates WHERE work=?",arrayOf(id))
                }
                val parts = (0 until chapters.length()).map { chapters.getJSONObject(it).getString("id") }.toSet()
                val orphaned = mutableListOf<String>()
                db.rawQuery("SELECT part FROM chapters WHERE work=?", arrayOf(id)).use { c -> while (c.moveToNext()) if (c.getString(0) !in parts) orphaned.add(c.getString(0)) }
                orphaned.forEach { db.execSQL("DELETE FROM chapters WHERE work=? AND part=?", arrayOf(id, it)); db.execSQL("DELETE FROM chapter_chunks WHERE work=? AND part=?", arrayOf(id, it)) }
                db.execSQL("UPDATE works SET status='complete',error='',modified=? WHERE id=?", arrayOf<Any>(System.currentTimeMillis(), id)); describe(id)
            }.also { reclaimSpace() }
            "pause", "cancel" -> transaction { db ->
                if (action == "pause") token(db, id, data.getString("token"))
                db.execSQL("UPDATE works SET status='paused',token=?,error=? WHERE id=?", arrayOf(UUID.randomUUID().toString(), data.optString("error").take(500), id)); JSONObject()
            }
            "delete" -> transaction { db ->
                for (table in listOf("chapters","chapter_chunks","works","updates","update_chapters","update_chunks")) db.execSQL("DELETE FROM $table WHERE "+(if (table=="works") "id" else "work")+"=?",arrayOf(id))
                JSONObject()
            }.also { reclaimSpace() }
            "progress" -> transaction { db ->
                // Download removal intentionally preserves reading progress.
                if (work(id) == null && !hasProgress(id) && !data.optBoolean("pendingDownload")) return@transaction JSONObject()
                val incoming = data.getJSONObject("values"); require(incoming.toString().length <= 256000)
                val updated = data.getLong("updated"); require(updated in 0..System.currentTimeMillis() + 60000)
                val current = progress(id)
                if (updated <= current.getLong("updated")) return@transaction current
                val values = current.getJSONObject("values")
                incoming.keys().forEach { key ->
                    require(OfflinePolicy.progressKey(key, id) || key == "ficbook_m3_settings")
                    if (incoming.isNull(key)) values.put(key, JSONObject.NULL) else { val value = incoming.getString(key); require(value.length <= 32000); values.put(key, value) }
                }
                db.execSQL("INSERT OR REPLACE INTO progress(work,data,updated) VALUES(?,?,?)", arrayOf<Any>(id, boundedProgress(id, values), updated)); progress(id)
            }
            "reset-progress" -> transaction { db ->
                if (work(id) == null && !hasProgress(id)) return@transaction JSONObject()
                val parts = data.getJSONArray("parts"); require(parts.length() in 1..10000)
                val cleared = (0 until parts.length()).map { parts.getString(it).also { part -> require(OfflinePolicy.part(part)) } }.toSet()
                val record = progress(id); val updated = data.getLong("updated"); require(updated in 0..System.currentTimeMillis()+60000)
                if (updated <= record.getLong("updated")) return@transaction record
                val values = record.getJSONObject("values")
                cleared.forEach { part -> values.put("fic_pos_${id}_$part",JSONObject.NULL); values.put("fic_anchor_${id}_$part",JSONObject.NULL) }
                if (values.optString("fic_last_active_" + id) in cleared) values.put("fic_last_active_" + id, JSONObject.NULL)
                val furthest = runCatching { JSONObject(values.optString("fic_furthest_read_" + id)).optString("partId") }.getOrDefault("")
                if (furthest in cleared) values.put("fic_furthest_read_" + id, JSONObject.NULL)
                db.execSQL("INSERT OR REPLACE INTO progress(work,data,updated) VALUES(?,?,?)",arrayOf<Any>(id,boundedProgress(id,values),updated)); progress(id)
            }
            else -> error("Неизвестная операция")
        }
    }
    private fun downloadPage(source: String, lease: String, work: String): JSONObject {
        require(OfflinePolicy.archivePage(source,work)) { "Неверный адрес работы" }
        check(requests.granted(lease,work)) { "Загрузка остановлена" }
        val deadline=System.nanoTime()+30_000_000_000L
        try {
            if (requests.blockedMs()>0) return requestState().put("limited",true)
            // Gecko uses the same site's cookie jar without navigating either visible session.
            val request=WebRequest.Builder(source).referrer("https://ficbook.net/readfic/$work").cacheMode(WebRequest.CACHE_MODE_NO_STORE).build()
            val response=awaitImage(webExecutor.fetch(request,GeckoWebExecutor.FETCH_FLAGS_NO_REDIRECTS),lease,deadline)
            fun header(name: String)=response.headers.entries.firstOrNull { it.key.equals(name,true) }?.value.orEmpty()
            try {
                val status=response.statusCode
                if (status==403 || status==429 || status in 500..599 || header("cf-mitigated").equals("challenge",true)) {
                    requests.block(if(header("cf-mitigated").equals("challenge",true))0 else status,OfflinePolicy.retryAfterDelay(header("Retry-After"),System.currentTimeMillis()) ?: 0)
                    return requestState().put("limited",true)
                }
                check(status !in 300..399) { "Сайт перенаправил запрос. Откройте работу на сайте" }
                check(status in 200..299 && !response.requestExternalApp) { "Ошибка загрузки: HTTP $status" }
                val type=header("Content-Type").substringBefore(';').trim().lowercase(java.util.Locale.ROOT)
                require(type.isEmpty() || type in setOf("text/html","application/xhtml+xml")) { "Сервер вернул не HTML" }
                val maxBytes=8*1024*1024
                require((header("Content-Length").toLongOrNull() ?: -1)<=maxBytes) { "Страница слишком большая" }
                response.setReadTimeoutMillis(5000)
                val bytes=ByteArrayOutputStream()
                (response.body ?: error("Сайт не вернул страницу")).use { input ->
                    val buffer=ByteArray(16384)
                    while (true) {
                        check(requests.granted(lease,work)) { "Загрузка остановлена" }
                        if (System.nanoTime()>=deadline) throw TimeoutException("Сайт не ответил")
                        val count=input.read(buffer); if (count<0) break
                        require(bytes.size()+count<=maxBytes) { "Страница слишком большая" }; bytes.write(buffer,0,count)
                    }
                }
                return JSONObject().put("html",bytes.toString("UTF-8"))
            } finally { runCatching { response.body?.close() } }
        } catch (error: Exception) {
            if (error is java.io.IOException || error is TimeoutException || error is org.mozilla.geckoview.WebRequestError)
                throw IllegalStateException("Нет подключения или сайт не отвечает",error)
            throw error
        } finally { requests.finished(lease,true) }
    }
    private fun image(source: String, lease: String, work: String): JSONObject {
        check(requests.granted(lease)) { "Загрузка остановлена" }
        try {
            if (requests.blockedMs()>0) return requestState().put("limited",true)
            return imageRequest(source,lease,work)
        } catch (error: Exception) {
            if (requests.granted(lease) && (error is java.io.IOException || error is TimeoutException || error is org.mozilla.geckoview.WebRequestError))
                return pauseImageHost(URL(source).host.lowercase(java.util.Locale.ROOT),60000)
            throw error
        } finally { requests.finished(lease,true) }
    }
    private fun pauseImageHost(host: String, pause: Long): JSONObject {
        val now=System.currentTimeMillis();val until=if(pause>Long.MAX_VALUE-now)Long.MAX_VALUE else now+pause
        imagePrefs.edit().putLong(host,until).commit()
        return JSONObject().put("data","").put("host",host).put("hostBlockedMs",pause)
    }
    private fun <T:Any> awaitImage(result: GeckoResult<T>, lease: String, deadline: Long): T {
        var received=false
        try {
            while (System.nanoTime()<deadline) {
                check(requests.granted(lease) && !Thread.currentThread().isInterrupted) { "Загрузка остановлена" }
                try { val value=result.poll(minOf(1000L,((deadline-System.nanoTime())/1_000_000).coerceAtLeast(1))); received=true; return value ?: error("Изображение не ответило") }
                catch (_: TimeoutException) { /* Poll ownership without blocking cancellation. */ }
            }
            throw TimeoutException("Изображение не ответило")
        } finally { if (!received) runCatching { result.cancel() } }
    }
    private fun imageRequest(source: String, lease: String, work: String): JSONObject {
        require(source.length<=8192 && OfflinePolicy.id(work))
        var url=URL(source); val deadline=System.nanoTime()+45_000_000_000L
        repeat(4) { attempt ->
            if (attempt>0) while (true) {
                val permit=requests.permit(work,lease,true)
                if (permit.blockedMs>0) return requestState().put("limited",true)
                if (permit.waitMs==0L) break
                check(System.nanoTime()<deadline) { "Изображение не ответило" }; Thread.sleep(minOf(permit.waitMs,1000))
            }
            require(url.protocol=="https" && url.userInfo==null)
            val host=url.host.lowercase(java.util.Locale.ROOT)
            val hostWait=(imagePrefs.getLong(host,0)-System.currentTimeMillis()).coerceAtLeast(0)
            if (hostWait>0) return JSONObject().put("data","").put("host",host).put("hostBlockedMs",hostWait)
            val addresses=awaitImage(webExecutor.resolve(host),lease,deadline)
            require(addresses.isNotEmpty() && addresses.none { it.isAnyLocalAddress || it.isLoopbackAddress || it.isLinkLocalAddress || it.isSiteLocalAddress || it.isMulticastAddress })
            val request=WebRequest.Builder(url.toString()).referrer("https://ficbook.net/readfic/$work").cacheMode(WebRequest.CACHE_MODE_NO_STORE).build()
            val response=awaitImage(webExecutor.fetch(request,GeckoWebExecutor.FETCH_FLAGS_NO_REDIRECTS),lease,deadline)
            fun header(name: String)=response.headers.entries.firstOrNull { it.key.equals(name,true) }?.value.orEmpty()
            try {
                val status=response.statusCode
                val challenge=header("cf-mitigated")
                if (status==403 || status==429 || status in 500..599 || challenge.equals("challenge",true)) {
                    val delay=OfflinePolicy.retryAfterDelay(header("Retry-After"),System.currentTimeMillis()) ?: 0
                    if (OfflinePolicy.globalImageLimit(host,status,challenge)) { requests.block(if(challenge.equals("challenge",true))0 else status,delay); return requestState().put("limited",true).put("status",status) }
                    return pauseImageHost(host,maxOf(delay,if (status==403 || challenge.equals("challenge",true)) 30*60000L else if(status==429) 15*60000L else 5*60000L))
                }
                if (status in 300..399) { url=URL(url,header("Location").ifEmpty { error("Неверный адрес изображения") }); requests.finished(lease,true); return@repeat }
                check(status==200 && !response.requestExternalApp)
                val type=header("Content-Type").substringBefore(';').lowercase(java.util.Locale.ROOT)
                require(type in setOf("image/png","image/jpeg","image/webp"))
                require((header("Content-Length").toLongOrNull() ?: -1)<=2*1024*1024)
                response.setReadTimeoutMillis(minOf(5000L,((deadline-System.nanoTime())/1_000_000).coerceAtLeast(1)))
                val bytes=ByteArrayOutputStream()
                (response.body ?: error("Изображение не ответило")).use { input ->
                    val buffer=ByteArray(16384)
                    while (true) {
                        check(requests.granted(lease)) { "Загрузка остановлена" }
                        if(System.nanoTime()>=deadline)throw TimeoutException("Изображение не ответило")
                        val count=input.read(buffer); if(count<0) break
                        require(bytes.size()+count<=2*1024*1024); bytes.write(buffer,0,count)
                    }
                }
                return normalizedImage(bytes.toByteArray(),type)
            } finally { runCatching { response.body?.close() } }
        }
        error("Слишком много перенаправлений изображения")
    }
    private fun normalizedImage(bytes: ByteArray, type: String): JSONObject {
        val bounds=BitmapFactory.Options().apply { inJustDecodeBounds=true }; BitmapFactory.decodeByteArray(bytes,0,bytes.size,bounds)
        val sample=OfflinePolicy.imageSampleSize(bounds.outWidth,bounds.outHeight)
        if (sample==1) return JSONObject().put("data","data:$type;base64,"+Base64.getEncoder().encodeToString(bytes))
        val options=BitmapFactory.Options().apply { inSampleSize=sample }
        val bitmap=BitmapFactory.decodeByteArray(bytes,0,bytes.size,options) ?: error("Неверное изображение")
        try {
            require(bitmap.width.toLong()*bitmap.height<=4_000_000L)
            val output=ByteArrayOutputStream(); check(bitmap.compress(Bitmap.CompressFormat.WEBP,85,output))
            require(output.size()<=2*1024*1024) { "Изображение слишком большое" }
            return JSONObject().put("data","data:image/webp;base64,"+Base64.getEncoder().encodeToString(output.toByteArray()))
        } finally { bitmap.recycle() }
    }
}
