package com.nirvana.application.controller;

import com.nirvana.application.model.Booking;
import com.nirvana.application.model.PaymentRefund;
import jakarta.persistence.EntityManager;
import lombok.RequiredArgsConstructor;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.format.annotation.DateTimeFormat;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.jdbc.core.namedparam.NamedParameterJdbcTemplate;
import org.springframework.security.access.prepost.PreAuthorize;
import org.springframework.transaction.annotation.Transactional;
import org.springframework.web.bind.annotation.*;
import org.springframework.web.server.ResponseStatusException;

import java.nio.charset.StandardCharsets;
import java.time.LocalDate;
import java.time.OffsetDateTime;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.List;
import java.util.Map;

/**
 * Spreadsheet exports for accounting: bookings (by appointment day), refunds (by request day) and
 * spa payouts (by statement end), for an inclusive range of days in India time, at most a year.
 */
@RestController
@RequestMapping("/api/admin/exports")
@RequiredArgsConstructor
public class AdminExportController {

    static final int MAX_DAYS = 366;
    static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("yyyy-MM-dd HH:mm");

    private final EntityManager em;
    private final NamedParameterJdbcTemplate db;

    @Value("${payouts.zone:Asia/Kolkata}")
    private String zoneName = "Asia/Kolkata";

    @GetMapping(value = "/bookings.csv", produces = "text/csv;charset=UTF-8")
    @PreAuthorize("@staffAccess.ops()")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> bookings(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                           @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to,
                                           @RequestParam(required = false) Long spaId) {
        ZoneId zone = check(from, to);
        StringBuilder csv = row(new StringBuilder(), "Booking", "Reference", "Appointment", "Status", "Spa ID", "Spa", "City",
                "Treatment", "Guests", "Price", "Currency", "Payment", "Refund status", "Booked at", "Cancelled by");
        var q = em.createQuery("""
                select b from Booking b join fetch b.spa s left join fetch b.service
                 where b.startTs >= :from and b.startTs < :to
                   and (b.cancellationReasonCode is null or b.cancellationReasonCode <> 'PAYMENT_TIMEOUT')"""
                + (spaId != null ? " and s.id = :spa" : "") + " order by b.startTs", Booking.class)
                .setParameter("from", from.atStartOfDay(zone).toOffsetDateTime())
                .setParameter("to", to.plusDays(1).atStartOfDay(zone).toOffsetDateTime());
        if (spaId != null) q.setParameter("spa", spaId);
        for (Booking b : q.getResultList()) {
            row(csv, b.getId(), b.getBookingReference(), local(b.getStartTs(), zone), b.getStatus(), b.getSpa().getId(),
                    b.getSpa().getName(), b.getSpa().getAddress() == null ? null : b.getSpa().getAddress().getCity(),
                    b.getService() == null ? null : b.getService().getName(), b.getGuestCount(), rupees(b.getPriceCents()),
                    b.getCurrency(), b.getPaymentMode(), b.getRefundStatus(), local(b.getCreatedAt(), zone), b.getCancelledBy());
        }
        return file("bookings", from, to, csv);
    }

    @GetMapping(value = "/refunds.csv", produces = "text/csv;charset=UTF-8")
    @PreAuthorize("@staffAccess.finance()")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> refunds(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                          @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        ZoneId zone = check(from, to);
        StringBuilder csv = row(new StringBuilder(), "Refund", "Booking", "Reference", "Spa", "Status", "Amount", "Currency",
                "Voucher", "Reason", "Requested at", "Processed at", "Gateway refund ID");
        List<PaymentRefund> list = em.createQuery("""
                select r from PaymentRefund r join fetch r.booking b join fetch b.spa
                 where r.createdAt >= :from and r.createdAt < :to order by r.createdAt""", PaymentRefund.class)
                .setParameter("from", from.atStartOfDay(zone).toOffsetDateTime())
                .setParameter("to", to.plusDays(1).atStartOfDay(zone).toOffsetDateTime()).getResultList();
        for (PaymentRefund r : list) {
            row(csv, r.getId(), r.getBooking().getId(), r.getBooking().getBookingReference(), r.getBooking().getSpa().getName(),
                    r.getStatus(), rupees(r.getAmountCents()), r.getCurrency(), r.getVoucherCode(), r.getReason(),
                    local(r.getCreatedAt(), zone), local(r.getProcessedAt(), zone), r.getGatewayRefundId());
        }
        return file("refunds", from, to, csv);
    }

    @GetMapping(value = "/payouts.csv", produces = "text/csv;charset=UTF-8")
    @PreAuthorize("@staffAccess.finance()")
    @Transactional(readOnly = true)
    public ResponseEntity<byte[]> payouts(@RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate from,
                                          @RequestParam @DateTimeFormat(iso = DateTimeFormat.ISO.DATE) LocalDate to) {
        check(from, to);
        StringBuilder csv = row(new StringBuilder(), "Payout", "Reference", "Spa ID", "Spa", "Period start", "Period end",
                "Gross", "Refunds", "Commission", "Commission %", "Net", "Currency", "Status", "Paid at", "Transfer ID");
        // Statement periods are stored as written by the settlement job; the day is the statement's end date.
        for (Map<String, Object> p : db.queryForList("""
                SELECT p.id, p.payout_reference, p.spa_id, s.name, p.period_start, p.period_end, p.gross_cents, p.refunds_cents,
                       p.commission_cents, p.commission_pct, p.amount_cents, p.currency, p.status, p.paid_at, p.transfer_id
                  FROM payout p JOIN spa s ON s.id = p.spa_id
                 WHERE DATE(p.period_end) BETWEEN :from AND :to ORDER BY p.period_end, p.id""", Map.of("from", from, "to", to))) {
            row(csv, p.get("id"), p.get("payout_reference"), p.get("spa_id"), p.get("name"), p.get("period_start"), p.get("period_end"),
                    rupees(p.get("gross_cents")), rupees(p.get("refunds_cents")), rupees(p.get("commission_cents")), p.get("commission_pct"),
                    rupees(p.get("amount_cents")), p.get("currency"), p.get("status"), p.get("paid_at"), p.get("transfer_id"));
        }
        return file("payouts", from, to, csv);
    }

    private ZoneId check(LocalDate from, LocalDate to) {
        if (to.isBefore(from)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "The end date is before the start date.");
        if (from.plusDays(MAX_DAYS).isBefore(to)) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Export at most a year at a time.");
        return ZoneId.of(zoneName);
    }

    private static String local(OffsetDateTime t, ZoneId zone) {
        return t == null ? null : t.atZoneSameInstant(zone).format(TIME);
    }

    private static String rupees(Object cents) {
        return cents == null ? null : String.format(java.util.Locale.ROOT, "%.2f", ((Number) cents).longValue() / 100.0);
    }

    /** RFC 4180 quoting, and a leading apostrophe on text a spreadsheet would run as a formula. */
    public static StringBuilder row(StringBuilder csv, Object... cells) {
        for (int i = 0; i < cells.length; i++) {
            if (i > 0) csv.append(',');
            if (cells[i] == null) continue;
            String v = cells[i].toString();
            if (!(cells[i] instanceof Number) && !v.isEmpty() && "=+-@\t\r".indexOf(v.charAt(0)) >= 0) v = "'" + v;
            if (v.contains(",") || v.contains("\"") || v.contains("\n") || v.contains("\r"))
                v = '"' + v.replace("\"", "\"\"") + '"';
            csv.append(v);
        }
        return csv.append("\r\n");
    }

    private static ResponseEntity<byte[]> file(String name, LocalDate from, LocalDate to, StringBuilder csv) {
        // The byte-order mark lets Excel open the file as UTF-8 (spa names in Hindi, ₹).
        byte[] body = ("﻿" + csv).getBytes(StandardCharsets.UTF_8);
        return ResponseEntity.ok().cacheControl(CacheControl.noStore())
                .header("Content-Disposition", "attachment; filename=nirvana-" + name + "-" + from + "-to-" + to + ".csv")
                .body(body);
    }
}
