package com.nirvana.application.service;

import lombok.RequiredArgsConstructor;
import org.springframework.http.HttpStatus;
import org.springframework.jdbc.core.namedparam.MapSqlParameterSource;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.server.ResponseStatusException;

import java.time.LocalDate;
import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

/**
 * Bookings across every spa, for platform admins: find one by reference, guest or spa, open it,
 * and see what can be done with it. The actions themselves are the spa's own front-desk actions
 * (admins may take them on any spa) plus a refund an admin starts.
 */
@Service
@RequiredArgsConstructor
public class AdminBookingService {

    public static final Set<String> STATUSES = Set.of("PENDING_PAYMENT", "CONFIRMED", "ARRIVED", "COMPLETED", "CANCELLED", "NO_SHOW");

    private final NamedParameterJdbcTemplate db;
    private final RefundManagementService refunds;
    private final com.nirvana.application.repository.BookingRepository bookings;

    private static final String ROW = """
            SELECT b.id, b.booking_reference AS reference, b.status, b.start_ts AS startTs, b.end_ts AS endTs,
                   b.payment_mode AS paymentMode, b.payment_type AS paymentType, b.price_cents AS priceCents,
                   b.remainder_cents AS remainderCents, b.currency, b.refund_status AS refundStatus, b.guest_count AS guests,
                   b.created_at AS createdAt, b.cancelled_at AS cancelledAt, b.cancellation_reason_text AS cancellationReason,
                   b.customer_notes AS customerNotes,
                   s.id AS spaId, s.name AS spaName, s.city AS spaCity,
                   u.id AS customerId, COALESCE(NULLIF(TRIM(u.name), ''), u.username) AS customerName,
                   u.email AS customerEmail, u.phone AS customerPhone,
                   sv.id AS serviceId, sv.name AS serviceName, t.name AS therapistName,
                   c.status AS spaReply,
                   (SELECT p.payment_status FROM payment p WHERE p.booking_id = b.id ORDER BY p.id DESC LIMIT 1) AS paymentStatus,
                   (SELECT COALESCE(SUM(p.amount_cents), 0) FROM payment p WHERE p.booking_id = b.id
                       AND p.payment_status IN ('CAPTURED','COMPLETED','PARTIALLY_REFUNDED','REFUNDED')) AS paidOnlineCents,
                   (SELECT COALESCE(SUM(p.refunded_cents), 0) FROM payment p WHERE p.booking_id = b.id) AS refundedCents
              FROM booking b
              JOIN spa s ON s.id = b.spa_id
              LEFT JOIN app_user u ON u.id = b.user_id
              LEFT JOIN service sv ON sv.id = b.service_id
              LEFT JOIN therapist t ON t.id = b.therapist_id
              LEFT JOIN spa_booking_confirmation c ON c.booking_id = b.id AND c.spa_id = b.spa_id
            """;

    public record BookingPage(List<Map<String, Object>> items, long total, int page, int pages) {}

    /** Newest appointments first. {@code q} matches the reference, the guest's name, email or phone, or the spa's name. */
    @Transactional(readOnly = true)
    public BookingPage search(String q, Long spaId, String status, LocalDate from, LocalDate to, int page, int size) {
        return search(q, spaId, status, from, to, page, size, null);
    }

    @Transactional(readOnly = true)
    public BookingPage search(String q, Long spaId, String status, LocalDate from, LocalDate to, int page, int size, Long userId) {
        int p = Math.max(page, 0), n = Math.min(Math.max(size, 1), 100);
        StringBuilder where = new StringBuilder(" WHERE 1=1");
        MapSqlParameterSource args = new MapSqlParameterSource();
        String text = q == null ? "" : q.strip();
        if (!text.isEmpty()) {
            String digits = text.replaceAll("\\D", "");
            where.append(" AND (b.booking_reference = :ref OR LOWER(u.email) LIKE :like OR LOWER(u.name) LIKE :like"
                    + " OR LOWER(s.name) LIKE :like" + (digits.length() >= 4 ? " OR u.phone LIKE :phone" : "")
                    + (text.matches("\\d{1,18}") ? " OR b.id = :id" : "") + ")");
            args.addValue("ref", text.toUpperCase(Locale.ROOT));
            args.addValue("like", "%" + text.toLowerCase(Locale.ROOT).replace("%", "") + "%");
            if (digits.length() >= 4) args.addValue("phone", "%" + digits.substring(Math.max(0, digits.length() - 10)) + "%");
            if (text.matches("\\d{1,18}")) args.addValue("id", Long.parseLong(text));
        }
        if (spaId != null) { where.append(" AND b.spa_id = :spa"); args.addValue("spa", spaId); }
        if (userId != null) { where.append(" AND b.user_id = :user"); args.addValue("user", userId); }
        if (status != null && !status.isBlank()) {
            String s = status.strip().toUpperCase(Locale.ROOT);
            if (s.equals("AWAITING_SPA")) {
                where.append(" AND c.status IN ('PENDING','NEEDS_CONTACT','NO_MOBILE') AND b.status = 'CONFIRMED'");
            } else if (s.equals("REFUND_OPEN")) {
                where.append(" AND b.refund_status IN ('REQUESTED','PROCESSING')");
            } else {
                if (!STATUSES.contains(s)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Unknown status: " + status);
                where.append(" AND b.status = :status");
                args.addValue("status", s);
            }
        }
        // Dates are the appointment's day, compared in UTC with a day's margin either side of the spa's zone.
        if (from != null) { where.append(" AND b.start_ts >= :from"); args.addValue("from", from.atStartOfDay().minusHours(14)); }
        if (to != null) { where.append(" AND b.start_ts < :to"); args.addValue("to", to.plusDays(1).atStartOfDay().plusHours(12)); }
        String fromJoins = ROW.substring(ROW.indexOf("FROM booking b"));
        Long total = db.queryForObject("SELECT COUNT(*) " + fromJoins + where, args, Long.class);
        args.addValue("limit", n).addValue("offset", p * n);
        List<Map<String, Object>> items = withTimes(
                db.queryForList(ROW + where + " ORDER BY b.start_ts DESC, b.id DESC LIMIT :limit OFFSET :offset", args));
        long t = total == null ? 0 : total;
        return new BookingPage(items, t, p, (int) ((t + n - 1) / n));
    }

    /** One customer's history on the platform, for support: the person's whole story on one screen. */
    @Transactional(readOnly = true)
    public Map<String, Object> customerOverview(Long userId) {
        Map<String, Object> out = new LinkedHashMap<>();
        Map<String, Object> id = Map.of("u", userId);
        out.put("bookings", search(null, null, null, null, null, 0, 20, userId));
        out.put("counts", db.queryForMap("""
                SELECT COUNT(*) AS total,
                       COALESCE(SUM(status = 'COMPLETED'), 0) AS completed,
                       COALESCE(SUM(status = 'CANCELLED'), 0) AS cancelled,
                       COALESCE(SUM(status = 'NO_SHOW'), 0) AS noShows,
                       COALESCE(SUM(status = 'CONFIRMED'), 0) AS upcoming
                  FROM booking WHERE user_id = :u
                   AND (cancellation_reason_code IS NULL OR cancellation_reason_code <> 'PAYMENT_TIMEOUT')""", id));
        out.put("money", db.queryForMap("""
                SELECT COALESCE(SUM(CASE WHEN p.payment_status IN ('CAPTURED','COMPLETED','PARTIALLY_REFUNDED','REFUNDED') THEN p.amount_cents END), 0) AS paidOnlineCents,
                       COALESCE(SUM(p.refunded_cents), 0) AS refundedCents
                  FROM payment p JOIN booking b ON b.id = p.booking_id WHERE b.user_id = :u""", id));
        out.put("refunds", db.queryForList("""
                SELECT r.id, r.booking_id AS bookingId, r.status, r.amount_cents AS amountCents, r.currency, r.reason
                  FROM payment_refund r JOIN booking b ON b.id = r.booking_id
                 WHERE b.user_id = :u ORDER BY r.id DESC LIMIT 20""", id));
        out.put("reviews", db.queryForList("""
                SELECT r.id, r.booking_id AS bookingId, s.name AS spaName, r.rating, r.text, r.is_visible AS visible
                  FROM review r JOIN spa s ON s.id = r.spa_id WHERE r.user_id = :u ORDER BY r.id DESC LIMIT 20""", id));
        out.put("support", db.queryForList("""
                SELECT id, subject, status, updated_at AS updatedAt FROM message_thread
                 WHERE user_id = :u ORDER BY updated_at DESC, id DESC LIMIT 20""", id));
        out.put("wallet", db.queryForList("""
                SELECT currency, balance_cents AS balanceCents FROM booking_wallet_balance WHERE user_id = :u""", id));
        out.put("loyaltyPoints", db.queryForObject("SELECT COALESCE(loyalty_points, 0) FROM app_user WHERE id = :u", id, Integer.class));
        out.put("savedSpas", db.queryForObject("SELECT COUNT(*) FROM user_favorite_spa WHERE user_id = :u", id, Integer.class));
        return out;
    }

    /** Spas with their booking counts, for picking one to look into. */
    @Transactional(readOnly = true)
    public List<Map<String, Object>> spas(String q) {
        String text = q == null ? "" : q.strip().toLowerCase(Locale.ROOT).replace("%", "");
        MapSqlParameterSource args = new MapSqlParameterSource("like", "%" + text + "%");
        String byId = text.matches("\\d{1,18}") ? " OR s.id = :id" : "";
        if (!byId.isEmpty()) args.addValue("id", Long.parseLong(text));
        return db.queryForList("""
                SELECT s.id, s.name, s.city, s.is_active AS active,
                       COUNT(b.id) AS bookings,
                       SUM(CASE WHEN b.status = 'CONFIRMED' AND b.start_ts >= UTC_TIMESTAMP() THEN 1 ELSE 0 END) AS upcoming,
                       SUM(CASE WHEN b.status = 'CONFIRMED' AND c.status IN ('PENDING','NEEDS_CONTACT','NO_MOBILE') THEN 1 ELSE 0 END) AS awaitingSpa,
                       SUM(CASE WHEN b.refund_status IN ('REQUESTED','PROCESSING') THEN 1 ELSE 0 END) AS openRefunds,
                       MAX(b.start_ts) AS lastBooking
                  FROM spa s
                  LEFT JOIN booking b ON b.spa_id = s.id
                  LEFT JOIN spa_booking_confirmation c ON c.booking_id = b.id AND c.spa_id = b.spa_id
                 WHERE (:like = '%%' OR LOWER(s.name) LIKE :like OR LOWER(s.city) LIKE :like""" + byId + """
                )
                 GROUP BY s.id, s.name, s.city, s.is_active
                 ORDER BY (COUNT(b.id) > 0) DESC, awaitingSpa DESC, upcoming DESC, s.name
                 LIMIT 100""", args);
    }

    /** One booking with its payments, refunds, history and the actions open to it now. */
    @Transactional(readOnly = true)
    public Map<String, Object> detail(Long id) {
        List<Map<String, Object>> rows = db.queryForList(ROW + " WHERE b.id = :id", Map.of("id", id));
        if (rows.isEmpty()) throw new ResponseStatusException(HttpStatus.NOT_FOUND, "No booking " + id + ".");
        Map<String, Object> booking = withTimes(rows).get(0);
        booking.put("payments", db.queryForList("""
                SELECT id, gateway, payment_status AS status, amount_cents AS amountCents, refunded_cents AS refundedCents,
                       currency, captured_at AS capturedAt, created_at AS createdAt
                  FROM payment WHERE booking_id = :id ORDER BY id DESC""", Map.of("id", id)));
        booking.put("refunds", db.queryForList("""
                SELECT id, status, amount_cents AS amountCents, currency, reason, prefer_voucher AS voucher,
                       voucher_code AS voucherCode, created_at AS createdAt, processed_at AS processedAt
                  FROM payment_refund WHERE booking_id = :id ORDER BY id DESC""", Map.of("id", id)));
        booking.put("history", db.queryForList("""
                SELECT h.action_type AS action, h.entity_type AS entity, h.reason, h.created_at AS at,
                       COALESCE(NULLIF(TRIM(a.name), ''), a.username) AS actor
                  FROM admin_action_log h LEFT JOIN app_user a ON a.id = h.actor_user_id
                 WHERE h.entity_id = :id AND UPPER(h.entity_type) IN ('BOOKING','SPA_DESK_RECEIPT')
                 ORDER BY h.created_at DESC, h.id DESC LIMIT 50""", Map.of("id", id)));
        int refundable = refunds.refundableCents(id);
        booking.put("refundableCents", refundable);
        booking.put("actions", actions(booking, refundable));
        return booking;
    }

    /** Appointment times as the app stores them (the entity knows the offset); raw SQL values don't. */
    private List<Map<String, Object>> withTimes(List<Map<String, Object>> rows) {
        List<Long> ids = rows.stream().map(r -> ((Number) r.get("id")).longValue()).toList();
        Map<Long, com.nirvana.application.model.Booking> byId = new java.util.HashMap<>();
        bookings.findAllById(ids).forEach(b -> byId.put(b.getId(), b));
        List<Map<String, Object>> out = new ArrayList<>();
        for (Map<String, Object> r : rows) {
            Map<String, Object> copy = new LinkedHashMap<>(r);
            var b = byId.get(((Number) r.get("id")).longValue());
            if (b != null) {
                copy.put("startTs", b.getStartTs());
                copy.put("endTs", b.getEndTs());
                copy.put("createdAt", b.getCreatedAt());
                copy.put("cancelledAt", b.getCancelledAt());
            }
            out.add(copy);
        }
        return out;
    }

    /** What the screen offers; the server checks each again when it is taken. */
    static List<String> actions(Map<String, Object> b, int refundable) {
        String status = String.valueOf(b.get("status"));
        Object end = b.get("endTs"), start = b.get("startTs");
        boolean started = start != null && toInstant(start).isBefore(java.time.Instant.now());
        boolean ended = end != null && toInstant(end).isBefore(java.time.Instant.now());
        String reply = b.get("spaReply") == null ? "" : b.get("spaReply").toString();
        List<String> a = new ArrayList<>();
        if ("CONFIRMED".equals(status) && Set.of("PENDING", "NEEDS_CONTACT", "NO_MOBILE").contains(reply)) {
            a.add("approve");
            a.add("decline");
        }
        if ("CONFIRMED".equals(status) && !ended) a.add("move");
        // Check-in opens two hours before the appointment, as at the spa's desk.
        boolean checkInOpen = start != null && toInstant(start).minusSeconds(2 * 3600).isBefore(java.time.Instant.now());
        if ("CONFIRMED".equals(status) && checkInOpen) a.add("arrive");
        if (("CONFIRMED".equals(status) || "ARRIVED".equals(status)) && started) a.add("complete");
        if ("CONFIRMED".equals(status) && started) a.add("no-show");
        if (("CONFIRMED".equals(status) || "PENDING_PAYMENT".equals(status)) && !ended) a.add("cancel");
        String refund = b.get("refundStatus") == null ? "" : b.get("refundStatus").toString();
        if (refundable > 0 && !Set.of("REQUESTED", "PROCESSING").contains(refund)) a.add("refund");
        return a;
    }

    private static java.time.Instant toInstant(Object value) {
        return value instanceof java.time.OffsetDateTime t ? t.toInstant() : java.time.Instant.MAX;
    }

    /** Starts and approves a refund on the booking's online payment. */
    public Map<String, Object> refund(Long id, Long adminId, Integer amountCents, String reason, boolean voucher) {
        refunds.initiateByAdmin(id, adminId, amountCents, reason, voucher);
        return detail(id);
    }
}
