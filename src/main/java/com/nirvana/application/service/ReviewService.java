package com.nirvana.application.service;

import com.nirvana.application.model.dto.ReviewCreateRequest;
import com.nirvana.application.model.dto.ReviewListResponse;

import org.springframework.data.domain.Pageable;

public interface ReviewService {

    ReviewListResponse listSpaReviews(Long spaId, Pageable pageable);

    ReviewListResponse listUserReviews(Long userId, Pageable pageable);

    com.nirvana.application.model.dto.ReviewResponse createReview(Long userId, ReviewCreateRequest request);

    ReviewListResponse listForOwner(Long spaId, Pageable pageable);

    /** Recomputes the spa's shown rating and review count from its visible reviews. */
    void refreshSpaRating(Long spaId);

    com.nirvana.application.model.dto.ReviewResponse reply(Long spaId, Long reviewId, Long replierUserId, String text);
}
