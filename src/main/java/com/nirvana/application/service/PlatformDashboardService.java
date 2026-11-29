package com.nirvana.application.service;

import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.model.enums.CancellationActor;
import com.nirvana.application.model.enums.PaymentStatus;
import com.nirvana.application.model.enums.RefundRequestStatus;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.Duration;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.ZonedDateTime;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;

/**
 * The admin's morning view of the business: what was booked and earned in a period against the
 * period before, what is waiting on someone now, and which spas do best and which need a nudge.
 * Periods are calendar days in India time (or PAYOUTS_ZONE).
 */
@Service
@RequiredArgsConstructor
public class PlatformDashboardService {

    private final EntityManager em;
    private final JdbcTemplate db;

    @Value("${payouts.zone:Asia/Kolkata}")
    private String zoneName = "Asia/Kolkata";

    public enum Period { TODAY, WEEK, MONTH, DAYS_30 }

    public record Range(String period, OffsetDateTime from, OffsetDateTime to, OffsetDateTime previousFrom, String zone) {}

    /** {@code value} and {@code previous} are paise for MONEY, counts for COUNT, and 0-100 for PERCENT. */
    public record Metric(String key, String label, String unit, double value, double previous) {}

    public record DayPoint(LocalDate day, long bookings, long valueCents) {}

    public record Waiting(String key, String label, long count, String link) {}

    public record SpaLine(long spaId, String name, String city, long count, long valueCents) {}

    public record Dashboard(Range range, List<Metric> metrics, List<DayPoint> days, List<Waiting> waiting,
                            List<SpaLine> topSpas, List<SpaLine> slowToAccept, List<SpaLine> spaCancellations,
                            OffsetDateTime generatedAt) {}

    static final List<PaymentStatus> COLLECTED = List.of(PaymentStatus.CAPTURED, PaymentStatus.COMPLETED,
            PaymentStatus.PARTIALLY_REFUNDED, PaymentStatus.REFUNDED);
    static final String WAITING_FOR_SPA = "('PENDING','NEEDS_CONTACT','NO_MOBILE')";

    Range range(Period period, OffsetDateTime now) {
        ZoneId zone = ZoneId.of(zoneName);
        ZonedDateTime local = now.atZoneSameInstant(zone);
        ZonedDateTime start = switch (period) {
            case TODAY -> local.toLocalDate().atStartOfDay(zone);
            case WEEK -> local.toLocalDate().minusDays(6).atStartOfDay(zone);
            case DAYS_30 -> local.toLocalDate().minusDays(29).atStartOfDay(zone);
            case MONTH -> local.toLocalDate().withDayOfMonth(1).atStartOfDay(zone);
        };
        ZonedDateTime end = period == Period.MONTH ? start.plusMonths(1)
                : local.toLocalDate().plusDays(1).atStartOfDay(zone);
        // The comparison period has the same length and ends where this one starts.
        ZonedDateTime previous = period == Period.MONTH ? start.minusMonths(1)
                : start.minus(Duration.between(start, end));
        return new Range(period.name(), start.toOffsetDateTime(), end.toOffsetDateTime(), previous.toOffsetDateTime(), zone.getId());
    }

    @Transactional(readOnly = true)
    public Dashboard dashboard(String periodName) {
        Period period;
        try {
            period = periodName == null || periodName.isBlank() ? Period.TODAY : Period.valueOf(periodName.strip().toUpperCase());
        } catch (IllegalArgumentException e) {
            throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Period is one of TODAY, WEEK, MONTH, DAYS_30.");
        }
        OffsetDateTime now = OffsetDateTime.now();
        Range r = range(period, now);
        // A month in progress is compared with the same days of last month.
        OffsetDateTime cut = period == Period.MONTH ? now : r.to();
        OffsetDateTime previousCut = period == Period.MONTH
                ? r.previousFrom().plus(Duration.between(r.from(), now)) : r.from();

        Totals cur = totals(r.from(), cut), prev = totals(r.previousFrom(), previousCut);
        List<Metric> metrics = List.of(
                new Metric("bookings", "Bookings made", "COUNT", cur.bookings, prev.bookings),
                new Metric("value", "Booking value", "MONEY", cur.valueCents, prev.valueCents),
                new Metric("collected", "Collected online", "MONEY", cur.collectedCents, prev.collectedCents),
                new Metric("refunded", "Refunded", "MONEY", cur.refundedCents, prev.refundedCents),
                new Metric("completed", "Visits completed", "COUNT", cur.completed, prev.completed),
                new Metric("cancelRate", "Cancelled", "PERCENT", cur.cancelRate(), prev.cancelRate()),
                new Metric("noShowRate", "No-shows", "PERCENT", cur.noShowRate(), prev.noShowRate()),
                new Metric("newCustomers", "New customers", "COUNT", cur.newCustomers, prev.newCustomers),
                new Metric("newSpas", "New spas", "COUNT", cur.newSpas, prev.newSpas),
                new Metric("reviews", "Guest reviews", "COUNT", cur.reviews, prev.reviews));

        return new Dashboard(r, metrics, days(r.from(), cut, ZoneId.of(r.zone())), waiting(), topSpas(r.from(), cut),
                slowToAccept(), spaCancellations(r.from(), cut), now);
    }

    private static final class Totals {
        long bookings, valueCents, collectedCents, refundedCents, appointments, completed, cancelled, noShows,
                newCustomers, newSpas, reviews;
        double cancelRate() { return appointments == 0 ? 0 : Math.round(1000.0 * cancelled / appointments) / 10.0; }
        double noShowRate() { return appointments == 0 ? 0 : Math.round(1000.0 * noShows / appointments) / 10.0; }
    }

    private long one(String jpql, OffsetDateTime from, OffsetDateTime to, Map<String, Object> extra) {
        var q = em.createQuery(jpql, Number.class).setParameter("from", from).setParameter("to", to);
        extra.forEach(q::setParameter);
        Number n = q.getSingleResult();
        return n == null ? 0 : n.longValue();
    }

    private Totals totals(OffsetDateTime from, OffsetDateTime to) {
        Totals t = new Totals();
        // Booked in the period; checkouts that timed out unpaid never became bookings.
        String made = " from Booking b where b.createdAt >= :from and b.createdAt < :to"
                + " and (b.cancellationReasonCode is null or b.cancellationReasonCode <> 'PAYMENT_TIMEOUT')";
        t.bookings = one("select count(b)" + made, from, to, Map.of());
        t.valueCents = one("select coalesce(sum(b.priceCents), 0)" + made + " and b.status <> :cancelled", from, to,
                Map.of("cancelled", BookingStatus.CANCELLED));
        t.collectedCents = one("select coalesce(sum(p.amountCents), 0) from Payment p"
                + " where p.capturedAt >= :from and p.capturedAt < :to and p.paymentStatus in :paid", from, to, Map.of("paid", COLLECTED));
        t.refundedCents = one("select coalesce(sum(r.amountCents), 0) from PaymentRefund r"
                + " where r.processedAt >= :from and r.processedAt < :to and r.status = :done", from, to,
                Map.of("done", RefundRequestStatus.COMPLETED));
        // Appointments due in the period, by how they ended.
        String due = " from Booking b where b.startTs >= :from and b.startTs < :to"
                + " and (b.cancellationReasonCode is null or b.cancellationReasonCode <> 'PAYMENT_TIMEOUT')";
        t.appointments = one("select count(b)" + due, from, to, Map.of());
        t.completed = one("select count(b)" + due + " and b.status = :s", from, to, Map.of("s", BookingStatus.COMPLETED));
        t.cancelled = one("select count(b)" + due + " and b.status = :s", from, to, Map.of("s", BookingStatus.CANCELLED));
        t.noShows = one("select count(b)" + due + " and b.status = :s", from, to, Map.of("s", BookingStatus.NO_SHOW));
        t.newCustomers = one("select count(u) from User u where u.createdAt >= :from and u.createdAt < :to"
                + " and u.dataErasedAt is null and not exists (select r from User x join x.roles r where x = u and r <> 'ROLE_USER' and r <> 'ROLE_CUSTOMER')",
                from, to, Map.of());
        t.newSpas = one("select count(s) from Spa s where s.createdAt >= :from and s.createdAt < :to", from, to, Map.of());
        t.reviews = one("select count(r) from Review r where r.createdAt >= :from and r.createdAt < :to", from, to, Map.of());
        return t;
    }

    /** Bookings made per day, with every day of the period present (zero when quiet). */
    private List<DayPoint> days(OffsetDateTime from, OffsetDateTime to, ZoneId zone) {
        Map<LocalDate, long[]> byDay = new LinkedHashMap<>();
        for (LocalDate d = from.atZoneSameInstant(zone).toLocalDate(); d.isBefore(to.atZoneSameInstant(zone).toLocalDate())
                || d.equals(from.atZoneSameInstant(zone).toLocalDate()); d = d.plusDays(1)) {
            byDay.put(d, new long[2]);
        }
        List<Object[]> rows = em.createQuery("""
                select b.createdAt, b.priceCents, b.status from Booking b
                 where b.createdAt >= :from and b.createdAt < :to
                   and (b.cancellationReasonCode is null or b.cancellationReasonCode <> 'PAYMENT_TIMEOUT')""", Object[].class)
                .setParameter("from", from).setParameter("to", to).getResultList();
        for (Object[] row : rows) {
            LocalDate d = ((OffsetDateTime) row[0]).atZoneSameInstant(zone).toLocalDate();
            long[] v = byDay.computeIfAbsent(d, k -> new long[2]);
            v[0]++;
            if (row[2] != BookingStatus.CANCELLED && row[1] != null) v[1] += ((Number) row[1]).longValue();
        }
        List<DayPoint> out = new ArrayList<>();
        byDay.forEach((d, v) -> out.add(new DayPoint(d, v[0], v[1])));
        return out;
    }

    private long count(String sql) {
        Long n = db.queryForObject(sql, Long.class);
        return n == null ? 0 : n;
    }

    /** What someone has to act on now, each with the screen that handles it. */
    private List<Waiting> waiting() {
        return List.of(
                new Waiting("awaitingSpa", "Bookings waiting for the spa to accept", count(
                        "SELECT COUNT(*) FROM spa_booking_confirmation c JOIN booking b ON b.id = c.booking_id"
                                + " WHERE c.status IN " + WAITING_FOR_SPA + " AND b.status = 'CONFIRMED'"), "/admin/bookings?status=AWAITING_SPA"),
                new Waiting("refundsToReview", "Refunds that need a person", count(
                        "SELECT COUNT(*) FROM payment_refund WHERE status IN ('FAILED','REVIEW_REQUIRED')"), "/admin/payouts"),
                new Waiting("refundsInProgress", "Refunds in progress", count(
                        "SELECT COUNT(*) FROM payment_refund WHERE status IN ('REQUESTED','PROCESSING')"), "/admin/bookings?status=REFUND_OPEN"),
                new Waiting("support", "Open support cases", count(
                        "SELECT COUNT(*) FROM message_thread WHERE status = 'OPEN'"), "/admin/support"),
                new Waiting("claims", "Listing claims to review", count(
                        "SELECT COUNT(*) FROM spa_listing_claim WHERE status = 'PENDING'"), "/admin/listing-claims"),
                new Waiting("kyc", "Spas waiting for KYC approval", count(
                        "SELECT COUNT(*) FROM spa WHERE kyc_status = 'PENDING' AND kyc_requested_at IS NOT NULL"), "/features/administration"),
                new Waiting("liveSpas", "Spas live on Nirvana", count(
                        "SELECT COUNT(*) FROM spa WHERE is_active = 1 AND is_verified = 1"), "/admin/bookings?view=spas"));
    }

    private List<SpaLine> spaLines(List<Object[]> rows) {
        List<SpaLine> out = new ArrayList<>();
        for (Object[] r : rows)
            out.add(new SpaLine(((Number) r[0]).longValue(), (String) r[1], (String) r[2], ((Number) r[3]).longValue(),
                    r.length > 4 && r[4] != null ? ((Number) r[4]).longValue() : 0));
        return out;
    }

    private List<SpaLine> topSpas(OffsetDateTime from, OffsetDateTime to) {
        return spaLines(em.createQuery("""
                select s.id, s.name, s.address.city, count(b), coalesce(sum(case when b.status <> :cancelled then b.priceCents else 0 end), 0)
                  from Booking b join b.spa s
                 where b.createdAt >= :from and b.createdAt < :to
                   and (b.cancellationReasonCode is null or b.cancellationReasonCode <> 'PAYMENT_TIMEOUT')
                 group by s.id, s.name, s.address.city
                 order by count(b) desc, s.name""", Object[].class)
                .setParameter("from", from).setParameter("to", to).setParameter("cancelled", BookingStatus.CANCELLED)
                .setMaxResults(5).getResultList());
    }

    /** Spas with the most bookings still waiting for their answer. */
    private List<SpaLine> slowToAccept() {
        List<Object[]> rows = new ArrayList<>();
        db.query("""
                SELECT s.id, s.name, s.city, COUNT(*) AS n FROM spa_booking_confirmation c
                  JOIN booking b ON b.id = c.booking_id JOIN spa s ON s.id = b.spa_id
                 WHERE c.status IN """ + WAITING_FOR_SPA + """
                 AND b.status = 'CONFIRMED'
                 GROUP BY s.id, s.name, s.city ORDER BY n DESC, s.name LIMIT 5""",
                rs -> { rows.add(new Object[]{rs.getLong(1), rs.getString(2), rs.getString(3), rs.getLong(4)}); });
        return spaLines(rows);
    }

    /** Spas that cancelled on their guests, or whose guests didn't show, in the period. */
    private List<SpaLine> spaCancellations(OffsetDateTime from, OffsetDateTime to) {
        return spaLines(em.createQuery("""
                select s.id, s.name, s.address.city, count(b)
                  from Booking b join b.spa s
                 where b.startTs >= :from and b.startTs < :to
                   and b.status = :cancelled and b.cancelledBy = :spa
                 group by s.id, s.name, s.address.city
                 order by count(b) desc, s.name""", Object[].class)
                .setParameter("from", from).setParameter("to", to)
                .setParameter("cancelled", BookingStatus.CANCELLED).setParameter("spa", CancellationActor.SPA)
                .setMaxResults(5).getResultList());
    }
}
