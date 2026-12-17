package com.ficbook.app

import org.junit.Assert.*
import org.junit.Test

class OfflinePolicyTest {
    @Test fun librarySearchMatchesUnicodeTitlesAndAuthorsAsLiteralSubstrings() {
        val title="Снежный лёд — 100%_"; val author="Мария Петрова"
        for (query in listOf("  ЛЕД  ","пЕТРО","100%_")) assertTrue(query,OfflinePolicy.librarySearchMatches(title,author,OfflinePolicy.librarySearchText(query)))
        assertEquals("мария петрова",OfflinePolicy.librarySearchText("  МАРИЯ\u00a0  ПЕТРОВА ") )
        assertEquals("aé",OfflinePolicy.librarySearchText("Ａe\u0301"))
        for (query in listOf("Марк","100_","%100","' OR 1=1 --")) assertFalse(query,OfflinePolicy.librarySearchMatches(title,author,OfflinePolicy.librarySearchText(query)))
        assertTrue(OfflinePolicy.librarySearchMatches(title,author,""))
    }
    @Test fun archivePagesStayOnTheRequestedWorkWithoutRedirectsOrExtraPaths() {
        for (url in listOf("https://ficbook.net/readfic/123","https://ficbook.net/readfic/123/456","https://ficbook.net/readfic/123/01a22cf3-3586-7089-964e-841dcf512850"))
            assertTrue(url,OfflinePolicy.archivePage(url,"123"))
        for (url in listOf("http://ficbook.net/readfic/123","https://evil.test/readfic/123","https://ficbook.net.evil.test/readfic/123","https://user@ficbook.net/readfic/123","https://ficbook.net:443/readfic/123","https://ficbook.net/readfic/456","https://ficbook.net/readfic/123/foo/456","https://ficbook.net/readfic/123/thanks-author-page","https://ficbook.net/readfic/123/../456","https://ficbook.net/readfic/123/%34%35%36","https://ficbook.net/readfic/123?extra=1","https://ficbook.net/readfic/123#part"))
            assertFalse(url,OfflinePolicy.archivePage(url,"123"))
    }
    @Test fun archiveRequestsWaitAfterEveryResponseAndExcludeOtherBatches() {
        var now=0L; var savedWait=0L
        val gate=DownloadRequestGate({now},{wait,_,_->savedWait=wait})
        val lease=gate.acquire("123")!!
        assertNull(gate.acquire("456")); assertEquals(0L,gate.permit("123",lease,false).waitMs)
        gate.finished(lease)
        now=10000; assertEquals(0L,gate.permit("123",lease,false).waitMs)
        now=16000; gate.finished(lease); assertEquals(2000L,savedWait)
        assertEquals(2000L,gate.permit("123",lease,false).waitMs)
        now=26000; assertEquals(0L,gate.permit("123",lease,true).waitMs)
        assertTrue(gate.granted(lease));assertTrue(gate.granted(lease,"123"));assertFalse(gate.granted(lease,"456"))
        now=30000;gate.finished(lease,true);assertFalse(gate.granted(lease))
        gate.release(lease,true);val next=gate.acquire("456")!!
        assertEquals(2000L,gate.permit("456",next,false).waitMs)
    }
    @Test fun cancellationAndStaleMessagesCannotClearAnotherRequest() {
        var now=0L
        val gate=DownloadRequestGate({now},{_,_,_->})
        val first=gate.acquire("123")!!; now=10000; gate.permit("123",first,true)
        gate.finished(first); assertEquals(62000L,gate.permit("123",first,true).waitMs)
        gate.release(first);assertFalse(gate.granted(first))
        assertThrows(IllegalStateException::class.java) { gate.permit("123",first,true) }
        val second=gate.acquire("456")!!
        gate.release(first); gate.finished("unrelated",true)
        assertNull(gate.acquire("789")); assertEquals(62000L,gate.permit("456",second,false).waitMs)
        // The real native image finishes after cancellation. Its response still starts the interval.
        now=12000; gate.finished(first,true); assertEquals(2000L,gate.permit("456",second,false).waitMs)
        assertNull(gate.interrupt(first)); assertEquals("456",gate.interrupt(second)); assertNull(gate.interrupt(second))
        val third=gate.acquire("789")!!;assertEquals(2000L,gate.permit("789",third,false).waitMs)
    }
    @Test fun expiredOwnershipAndPersistedReservationRecoverConservatively() {
        var now=0L;var savedWait=0L
        val gate=DownloadRequestGate({now},{wait,_,_->savedWait=wait})
        val first=gate.acquire("123")!!;now=10000;gate.permit("123",first,false)
        assertEquals(62000L,savedWait)
        val restored=DownloadRequestGate({now},{_,_,_->},savedWait)
        val second=restored.acquire("456")!!;assertEquals(62000L,restored.permit("456",second,false).waitMs)
        now=140000;assertNotNull(gate.acquire("456"))
        assertEquals(5000L,OfflinePolicy.persistedDelay(15000,10000,5000))
        assertEquals(0L,OfflinePolicy.persistedDelay(15000,10000,20000))
    }
    @Test fun serverBackoffPersistsIncreasesAndNeverShortensRetryAfter() {
        var now=0L;var block=0L;var strikes=0
        val gate=DownloadRequestGate({now},{_,b,s->block=b;strikes=s})
        assertEquals(900000L,gate.block(429));assertNull(gate.acquire("123"))
        now=900000;assertEquals(1800000L,gate.block(429))
        assertEquals(10800000L,gate.block(403,10800000))
        assertEquals(10800000L,block)
        val restored=DownloadRequestGate({now},{_,_,_->},initialBlock=block,initialStrikes=strikes)
        assertNull(restored.acquire("123"));assertEquals(block,restored.blockedMs())
        now+=10800000;assertNotNull(restored.acquire("123"))
    }
    @Test fun retryAfterSupportsSecondsHttpDatesAndInvalidValues() {
        val now=java.time.Instant.parse("2026-12-12T12:00:00Z").toEpochMilli()
        assertEquals(120000L,OfflinePolicy.retryAfterDelay(" 120 ",now))
        assertEquals(120000L,OfflinePolicy.retryAfterDelay("Sat, 12 Dec 2026 12:02:00 GMT",now))
        assertEquals(0L,OfflinePolicy.retryAfterDelay("Sat, 12 Dec 2026 11:00:00 GMT",now))
        for(value in listOf("","-1","bad date"))assertNull(OfflinePolicy.retryAfterDelay(value,now))
        assertEquals(Long.MAX_VALUE,OfflinePolicy.retryAfterDelay("9999999999999999999999",now))
    }
    @Test fun openingAWorkForDownloadCannotBypassAnActiveBatchOrItsRequestInterval() {
        var now=0L
        val gate=DownloadRequestGate({now},{_,_,_->})
        assertEquals(0L,gate.navigationWaitMs())
        val lease=gate.acquire("123")!!;assertEquals(120000L,gate.navigationWaitMs())
        now=10000;gate.permit("123",lease,true);gate.release(lease)
        assertEquals(62000L,gate.navigationWaitMs())
        now=15000;gate.finished(lease,true);assertEquals(2000L,gate.navigationWaitMs())
        now=25000;assertEquals(0L,gate.navigationWaitMs())
        assertEquals(900000L,gate.block(429));assertEquals(900000L,gate.navigationWaitMs())
    }
    @Test fun initialGeckoWorkRequestIsReservedUntilItsDocumentArrives() {
        var now=0L;var wait=0L
        val gate=DownloadRequestGate({now},{w,_,_->wait=w})
        assertTrue(gate.beginNavigation("123"));assertFalse(gate.beginNavigation("456"))
        assertEquals(62000L,wait)
        now=3000;val lease=gate.acquire("123")!!
        assertEquals(2000L,gate.permit("123",lease,false).waitMs)
        assertFalse(gate.beginNavigation("456"));now=13000;gate.permit("123",lease,false)
        gate.finished(lease);gate.release(lease,true);assertEquals(2000L,gate.navigationWaitMs())
        now=23000;assertTrue(gate.beginNavigation("456"))
        val restarted=DownloadRequestGate({now},{_,_,_->},wait)
        assertEquals(62000L,restarted.navigationWaitMs());assertFalse(restarted.beginNavigation("456"))
        val different=gate.acquire("789")!!;assertEquals(62000L,gate.permit("789",different,false).waitMs)
    }
    @Test fun sitePreparationNeverReloadsExistingReadersFormsOrHealthyPages() {
        assertTrue(OfflinePolicy.shouldPrepareSite(true,false,"https://ficbook.net/readfic/123"))
        assertFalse(OfflinePolicy.shouldPrepareSite(true,false,"https://ficbook.net/readfic/123",true))
        assertFalse(OfflinePolicy.shouldPrepareSite(true,false,"https://ficbook.net/",true))
        assertTrue(OfflinePolicy.shouldPrepareSite(false,true,"https://ficbook.net/"))
        assertFalse(OfflinePolicy.shouldPrepareSite(false,false,"https://ficbook.net/"))
        for (url in listOf("https://ficbook.net/readfic/123/45", "https://ficbook.net/login", "https://ficbook.net/home/collections", "https://other.test/", "https://user@ficbook.net/")) {
            assertFalse(url,OfflinePolicy.shouldPrepareSite(false,true,url))
        }
    }
    @Test fun readerRoutesHideNavigationWithoutHidingServicePages() {
        for (path in listOf("/readfic/123", "/readfic/work-slug/", "/readfic/123/45", "/readfic/123/01a22cf3-3586-7089-964e-841dcf512850")) assertTrue(path,UrlPolicy.readingPath(path))
        for (path in listOf("/", "/home/collections", "/readfic/123/thanks-author-page", "/readfic/123/rate-page", "/readfic/123/45/extra")) assertFalse(path,UrlPolicy.readingPath(path))
        assertFalse(UrlPolicy.readingPath(null))
    }
    @Test fun identifiersAndProgressCannotEscapeTheirWork() {
        assertTrue(OfflinePolicy.id("123")); assertTrue(OfflinePolicy.part("root"))
        assertTrue(OfflinePolicy.id("01a22cf3-3586-7089-964e-841dcf512850"))
        for (value in listOf("../123", "home", "123/4", "", "a".repeat(100))) assertFalse(OfflinePolicy.id(value))
        assertTrue(OfflinePolicy.progressKey("fic_anchor_123_root", "123"))
        assertFalse(OfflinePolicy.progressKey("fic_pos_1234_1", "123"))
        assertFalse(OfflinePolicy.progressKey("fic_pos_123_../x", "123"))
    }
    @Test fun onlyTheInstalledLocalPageIsTrusted() {
        val base = "moz-extension://abc/"
        assertTrue(OfflinePolicy.local(base + "offline.html?ficId=123&partId=1", base))
        for (url in listOf("https://abc/offline.html", "moz-extension://other/offline.html", base + "other.html", base + "../offline.html", "moz-extension://user@abc/offline.html")) assertFalse(OfflinePolicy.local(url, base))
        assertFalse(OfflinePolicy.local(base + "offline.html", null))
    }
    @Test fun pendingDownloadBelongsOnlyToItsNewRootDocument() {
        assertTrue(OfflinePolicy.matchesPendingDownload("123","123","https://ficbook.net/readfic/123?source=premium","new","old"))
        assertTrue(OfflinePolicy.matchesPendingDownload("123","123","https://ficbook.net/readfic/123/","new","old"))
        assertFalse(OfflinePolicy.matchesPendingDownload("123","123","https://ficbook.net/readfic/123","old","old"))
        assertFalse(OfflinePolicy.matchesPendingDownload("123","456","https://ficbook.net/readfic/123","new","old"))
        for(url in listOf("https://ficbook.net/readfic/456","https://ficbook.net/readfic/123/2","https://other.test/readfic/123","https://user@ficbook.net/readfic/123"))
            assertFalse(url,OfflinePolicy.matchesPendingDownload("123","123",url,"new","old"))
    }
    @Test fun imageSamplingBoundsMemoryBeforeDecoding() {
        assertEquals(1,OfflinePolicy.imageSampleSize(180,360))
        for(size in listOf(2000 to 2000,8000 to 8000,32768 to 32768,16000 to 1000)) {
            val sample=OfflinePolicy.imageSampleSize(size.first,size.second)
            assertTrue(((size.first.toLong()+sample-1)/sample)*((size.second.toLong()+sample-1)/sample)<=4_000_000L)
        }
        for(size in listOf(0 to 100,100 to -1,32769 to 1)) assertThrows(IllegalArgumentException::class.java) { OfflinePolicy.imageSampleSize(size.first,size.second) }
    }
    @Test fun onlyConfirmedSiteLimitsStopChapterDownloads() {
        assertTrue(OfflinePolicy.globalImageLimit("ficbook.net",429,""))
        assertTrue(OfflinePolicy.globalImageLimit("cdn.ficbook.net",403,"challenge"))
        assertFalse(OfflinePolicy.globalImageLimit("ficbook.net",403,""))
        assertFalse(OfflinePolicy.globalImageLimit("ficbook.net",500,""))
        for(host in listOf("pictures.test","assets.teinon.net","notficbook.net","ficbook.net.other.test"))
            assertFalse(OfflinePolicy.globalImageLimit(host,429,"challenge"))
    }
}
