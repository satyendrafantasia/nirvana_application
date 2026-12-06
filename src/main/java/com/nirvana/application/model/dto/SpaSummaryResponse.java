package com.nirvana.application.model.dto;

public record SpaSummaryResponse(
        Long id,
        String name,
        String city,
        String state,
        Float ratingAvg,
        Integer ratingCount,
        String thumbnailImageUrl,
        Integer startingPriceCents, // you can wire this later
        Double distanceKm, String bookingMode,
        /** The neighbourhood, e.g. "Sector Alpha II", for a short location line; null when unclear. */
        String area,
        /** The full address, for a tooltip or screen readers. */
        String address, boolean featured, MatchedTreatment matchedTreatment, BookingOffer bookingOffer,
        MatchedTreatment menuTreatment, ReviewRating googleRating) {
    public record ReviewRating(Float stars, Integer count) {}
    public record BookingOffer(String code, Long serviceId, String treatment, String currency, int minutes,
                               int priceCents, int savingCents) {}
    public record MatchedTreatment(Long id, String name, Integer priceCents, String currency, Integer durationMinutes) {}
}
