package com.nirvana.application.service.googledata;

import org.junit.jupiter.api.Test;

import java.util.List;

import static org.junit.jupiter.api.Assertions.assertEquals;

class RaasGalleryParserTest {
    // The saved cover for Raas Wellness Spa (162). The markup and size variants are an offline fixture.
    private static final String COVER = "https://lh3.googleusercontent.com/grass-cs/"
            + "AABkmLcy742lwwOxDHOrFFmwjTKFm0SKvNNYMQgOoH86GKVFkwQeoy_LmJhHNzBy80FmQE8nqi0S9lPDMCD7kq5KHOjgkhFFMgjVynHl31PkktBdAmjlXUoYXR6rit3y55QnPLHCRclwqA";

    @Test
    void extractsRaasCoverOnceAcrossSizesAndIgnoresNonListingImages() {
        String otherListingPhoto = "https://lh3.googleusercontent.com/grass-cs/AnotherDistinctListingPhoto";
        String html = """
                <img src="%s=w800-h600-k-no">
                <div style="background-image:url('%s=w203-h152-k-no')"></div>
                <script>["%s\\u003ds1600"]</script>
                <img src="https://lh3.googleusercontent.com/a/ExampleAvatarOfAVisitor=s40">
                <img src="https://lh3.googleusercontent.com/a-/ExampleAvatarOfAReviewer=s48">
                <img src="https://lh3.googleusercontent.com/geougc/ExampleVisitorReviewImage=w400">
                <img src="https://lh3.googleusercontent.com/geougc-cs/ExampleVisitorReviewImage=w800">
                <img src="%s=s640">
                """.formatted(COVER, COVER, COVER.replace("/", "\\/"), otherListingPhoto);

        assertEquals(List.of(COVER, otherListingPhoto), GooglePhotoPrefetch.galleryPhotos(html));
        assertEquals(COVER, GooglePhotoPrefetch.photoKey(COVER + "=w800-h600-k-no"));
    }
}
