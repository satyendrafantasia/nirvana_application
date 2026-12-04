// src/main/java/com/nirvana/application/repository/InvoiceRepository.java
package com.nirvana.application.repository;

import com.nirvana.application.model.Invoice;
import org.springframework.data.jpa.repository.JpaRepository;

import java.util.Optional;

public interface InvoiceRepository extends JpaRepository<Invoice, Long> {

    Optional<Invoice> findByBookingId(Long bookingId);

    @org.springframework.data.jpa.repository.Query(value = """
            SELECT i.* FROM invoice i JOIN booking b ON b.id=i.booking_id AND b.spa_id=i.spa_id
            WHERE i.spa_id=:spaId AND b.id=:bookingId AND i.issued_at IS NOT NULL
            ORDER BY i.id DESC LIMIT 1
            """, nativeQuery = true)
    Optional<Invoice> findIssuedForSpa(Long spaId, Long bookingId);

    Optional<Invoice> findByInvoiceNumber(String invoiceNumber);

    boolean existsByInvoiceNumber(String invoiceNumber);
}
