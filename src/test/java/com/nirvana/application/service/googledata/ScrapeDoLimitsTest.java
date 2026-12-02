package com.nirvana.application.service.googledata;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.sun.net.httpserver.HttpExchange;
import com.sun.net.httpserver.HttpServer;
import org.junit.jupiter.api.AfterEach;
import org.junit.jupiter.api.BeforeEach;
import org.junit.jupiter.api.Test;
import org.springframework.jdbc.core.JdbcTemplate;
import java.io.IOException;
import java.net.InetSocketAddress;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicInteger;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class ScrapeDoLimitsTest {
    final ExecutorService threads = Executors.newCachedThreadPool();
    final CountDownLatch entered = new CountDownLatch(2), release = new CountDownLatch(1);
    final AtomicInteger calls = new AtomicInteger(), active = new AtomicInteger(), peak = new AtomicInteger();
    final AtomicInteger credits = new AtomicInteger(1035);
    String infoBody;
    HttpServer server;
    ScrapeDoClient client;

    @BeforeEach void setup() throws IOException {
        server = HttpServer.create(new InetSocketAddress("127.0.0.1", 0), 0);
        server.setExecutor(threads);
        server.createContext("/info", x -> reply(x, infoBody == null ? "{\"RemainingMonthlyRequest\":" + credits + "}" : infoBody));
        server.createContext("/", x -> {
            calls.incrementAndGet();
            peak.accumulateAndGet(active.incrementAndGet(), Math::max);
            entered.countDown();
            try {
                if (!release.await(5, TimeUnit.SECONDS)) throw new IOException("worker did not release");
                credits.addAndGet(x.getRequestURI().getPath().equals("/render") ? -25 : -10);
                reply(x, "{}"); // No remaining-credits header: reservations must still work.
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            } finally { active.decrementAndGet(); }
        });
        server.start();
        String base = "http://127.0.0.1:" + server.getAddress().getPort();
        JdbcTemplate jdbc = mock(JdbcTemplate.class);
        when(jdbc.queryForObject("SELECT credit_floor FROM google_data_job WHERE id=1", Integer.class)).thenReturn(1000);
        client = new ScrapeDoClient("test", base, base + "/info", base + "/render", new ObjectMapper(), jdbc, 2);
    }

    private static void reply(HttpExchange x, String body) throws IOException {
        byte[] data = body.getBytes(StandardCharsets.UTF_8);
        x.sendResponseHeaders(200, data.length);
        x.getResponseBody().write(data);
        x.close();
    }

    @AfterEach void stop() {
        release.countDown();
        server.stop(0);
        threads.shutdownNow();
    }

    @Test void mixedRequestsShareTheLastCreditsAndTheConcurrencyLimit() throws Exception {
        var place = threads.submit(() -> client.place("spa"));
        var gallery = threads.submit(() -> client.galleryPage("spa"));
        assertTrue(entered.await(4, TimeUnit.SECONDS));
        assertEquals(1000, client.remainingCredits());
        var search = threads.submit(() -> client.search("spa"));
        release.countDown();
        place.get(5, TimeUnit.SECONDS);
        gallery.get(5, TimeUnit.SECONDS);
        assertInstanceOf(ScrapeDoClient.ScrapeDoException.class, assertThrows(ExecutionException.class,
                () -> search.get(5, TimeUnit.SECONDS)).getCause());
        assertEquals(2, calls.get());
        assertEquals(1000, credits.get());
    }

    @Test void queuedRequestsOfBothTypesNeverExceedTheSharedWorkerLimit() throws Exception {
        credits.set(5000);
        var tasks = new java.util.ArrayList<Future<?>>();
        for (int i = 0; i < 16; i++) {
            boolean gallery = i % 2 == 0;
            tasks.add(threads.submit(() -> { if (gallery) client.galleryPage("spa"); else client.reviews(null, "spa", null); }));
        }
        assertTrue(entered.await(4, TimeUnit.SECONDS));
        release.countDown();
        for (var task : tasks) task.get(8, TimeUnit.SECONDS);
        assertEquals(2, peak.get());
        assertEquals(16, calls.get());
    }

    @Test void anotherCollectorCannotSpendCreditsReservedByAnUnfinishedGalleryRequest() throws Exception {
        credits.set(1025);
        // One free worker remains, but all spendable credits belong to the gallery.
        var gallery = threads.submit(() -> client.galleryPage("spa"));
        try {
            long deadline = System.nanoTime() + TimeUnit.SECONDS.toNanos(4);
            while (calls.get() == 0 && System.nanoTime() < deadline) Thread.sleep(10);
            assertEquals(1, calls.get());
            assertEquals(1000, client.fetchRemainingCredits());
            assertTrue(assertThrows(ScrapeDoClient.ScrapeDoException.class, () -> client.place("spa")).outOfCredits());
            assertEquals(1, calls.get());
        } finally {
            release.countDown();
        }
        gallery.get(5, TimeUnit.SECONDS);
    }

    @Test void unknownBalanceFailsBeforeAnyPaidRequest() {
        infoBody = "{}";
        assertTrue(assertThrows(ScrapeDoClient.ScrapeDoException.class, () -> client.search("spa")).outOfCredits());
        assertEquals(0, calls.get());
    }
}
