package com.nirvana.application.service.impl;

import com.nirvana.application.model.Booking;
import com.nirvana.application.model.Review;
import com.nirvana.application.model.Spa;
import com.nirvana.application.model.User;
import com.nirvana.application.model.dto.PagedResponse;
import com.nirvana.application.model.dto.ReviewCreateRequest;
import com.nirvana.application.model.dto.ReviewListResponse;
import com.nirvana.application.model.dto.ReviewResponse;
import com.nirvana.application.model.enums.BookingStatus;
import com.nirvana.application.repository.BookingRepository;
import com.nirvana.application.repository.ReviewRepository;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.service.ReviewService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.Pageable;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;

import java.time.OffsetDateTime;
import java.util.List;

@Service
@RequiredArgsConstructor
public class ReviewServiceImpl implements ReviewService {

    static final int MAX_REPLY = 2000;

    private final BookingRepository bookingRepository;
    private final ReviewRepository reviewRepository;
    private final SpaRepository spaRepository;

    @Override
    @Transactional(readOnly = true)
    public ReviewListResponse listSpaReviews(Long spaId, Pageable pageable) {
        Page<Review> page = reviewRepository.findBySpaIdAndIsVisibleTrue(spaId, pageable);
        ReviewListResponse response = buildPagedResponse(page);
        // Anyone can read a spa's reviews: leave out which guest and booking each came from.
        response.getPage().content().forEach(r -> { r.setUserId(null); r.setBookingId(null); });
        return response;
    }

    @Override
    @Transactional(readOnly = true)
    public ReviewListResponse listUserReviews(Long userId, Pageable pageable) {
        Page<Review> page = reviewRepository.findByUserId(userId, pageable);
        return buildPagedResponse(page);
    }

    /** The spa's own view: every review, newest first, with the guest shown as on the public page. */
    @Override
    @Transactional(readOnly = true)
    public ReviewListResponse listForOwner(Long spaId, Pageable pageable) {
        ReviewListResponse response = buildPagedResponse(reviewRepository.findBySpaId(spaId, pageable));
        response.getPage().content().forEach(r -> r.setUserId(null));
        return response;
    }

    @Override
    @Transactional
    public ReviewResponse createReview(Long userId, ReviewCreateRequest request) {
        Booking booking = bookingRepository.findByIdAndUserId(request.getBookingId(), userId)
                .orElseThrow(() -> new EntityNotFoundException("Booking not found for user"));
        if (booking.getStatus() != BookingStatus.COMPLETED) {
            throw new IllegalStateException("You can rate a visit once the spa has marked it as completed.");
        }
        if (reviewRepository.existsByBookingId(booking.getId())) {
            throw new IllegalStateException("You've already rated this visit.");
        }
        Review review = new Review();
        review.setBooking(booking);
        review.setUser(booking.getUser());
        review.setSpa(booking.getSpa());
        review.setRating(request.getRating());
        review.setTitle(blankToNull(request.getTitle()));
        review.setText(blankToNull(request.getText()));
        review.setMetaJson(request.getMetaJson());
        review.setCreatedAt(OffsetDateTime.now());
        Review saved = reviewRepository.saveAndFlush(review);
        refreshSpaRating(booking.getSpa().getId());
        return toResponse(saved);
    }

    /** The spa's public reply under a review. A blank reply removes it. */
    @Override
    @Transactional
    public ReviewResponse reply(Long spaId, Long reviewId, Long replierUserId, String text) {
        Review review = reviewRepository.findByIdAndSpaId(reviewId, spaId)
                .orElseThrow(() -> new EntityNotFoundException("Review not found"));
        String reply = blankToNull(text);
        if (reply != null && reply.length() > MAX_REPLY) {
            throw new IllegalArgumentException("Keep the reply to " + MAX_REPLY + " characters.");
        }
        review.setReplyText(reply);
        review.setReplyAt(reply == null ? null : OffsetDateTime.now());
        review.setReplyByProviderId(reply == null ? null : replierUserId);
        ReviewResponse response = toResponse(reviewRepository.save(review));
        response.setUserId(null);
        return response;
    }

    /** Keeps the spa's shown rating in step with its guests' visible reviews. */
    @Override
    @Transactional
    public void refreshSpaRating(Long spaId) {
        long count = reviewRepository.countVisible(spaId);
        if (count == 0) {
            // Every review hidden: show no rating rather than one built from hidden reviews.
            if (reviewRepository.findBySpaId(spaId, Pageable.ofSize(1)).hasContent()) {
                spaRepository.findById(spaId).ifPresent(s -> { s.setRatingAvg(0f); s.setRatingCount(0); spaRepository.save(s); });
            }
            return;
        }
        Double avg = reviewRepository.averageVisibleRating(spaId);
        Spa spa = spaRepository.findById(spaId).orElse(null);
        if (spa == null || avg == null) return;
        spa.setRatingAvg((float) (Math.round(avg * 100) / 100.0));
        spa.setRatingCount((int) count);
        spaRepository.save(spa);
    }

    /** "Asha R.": enough to feel real, not enough to identify someone. */
    static String publicName(User user) {
        if (user == null) return "Guest";
        String full = user.getName() != null && !user.getName().isBlank() ? user.getName() : user.getDisplayName();
        String first = firstWord(full);
        if (first == null) return "Guest";
        String last = firstWord(user.getLastName());
        if (last == null) {
            String[] parts = full.strip().split("\\s+");
            if (parts.length > 1) last = firstWord(parts[parts.length - 1]);
        }
        return last == null ? first : first + " " + last.charAt(0) + ".";
    }

    private static String firstWord(String value) {
        if (value == null || value.isBlank() || value.contains("@") || value.matches(".*\\d{4,}.*")) return null;
        String word = value.strip().split("\\s+")[0];
        return Character.toUpperCase(word.charAt(0)) + word.substring(1);
    }

    private static String blankToNull(String value) {
        return value == null || value.isBlank() ? null : value.strip();
    }

    private ReviewResponse toResponse(Review review) {
        ReviewResponse r = new ReviewResponse();
        r.setId(review.getId());
        r.setBookingId(review.getBooking().getId());
        r.setSpaId(review.getSpa().getId());
        r.setSpaName(review.getSpa().getName());
        r.setUserId(review.getUser().getId());
        r.setReviewerName(publicName(review.getUser()));
        r.setRating(review.getRating());
        r.setTitle(review.getTitle());
        r.setText(review.getText());
        r.setIsVisible(review.getIsVisible());
        r.setCreatedAt(review.getCreatedAt());
        r.setReplyText(review.getReplyText());
        r.setReplyAt(review.getReplyAt());
        return r;
    }

    private ReviewListResponse buildPagedResponse(Page<Review> page) {
        List<ReviewResponse> content = page.stream()
                .map(this::toResponse)
                .toList();
        PagedResponse<ReviewResponse> response = new PagedResponse<>(
                content,
                page.getNumber(),
                page.getSize(),
                page.getTotalElements(),
                page.getTotalPages()
        );
        return new ReviewListResponse(response);
    }
}
