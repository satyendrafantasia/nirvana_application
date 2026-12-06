package com.nirvana.application.service.impl;

import com.nirvana.application.model.Therapist;
import com.nirvana.application.model.enums.MediaType;
import com.nirvana.application.service.S3Service;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.http.HttpStatus;
import org.springframework.stereotype.Component;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import org.springframework.web.server.ResponseStatusException;

@Component
@RequiredArgsConstructor
@Slf4j
public class TherapistPhotos {
    private final S3Service storage;

    public String url(Therapist therapist) {
        String key = therapist.getProfilePhotoKey();
        return key == null ? therapist.getProfileImageUrl()
                : storage.getSpaMediaUrl(therapist.getSpa().getId(), MediaType.IMAGE, key);
    }

    public void change(Therapist therapist, String uploadKey, boolean remove) {
        if (uploadKey == null && !remove) return;
        if (remove && uploadKey != null) throw new ResponseStatusException(HttpStatus.BAD_REQUEST, "Choose a new photo or remove the current one.");
        long spa = therapist.getSpa().getId();
        String previous = therapist.getProfilePhotoKey();
        String published = remove ? null : storage.publishMedia(spa, uploadKey, MediaType.IMAGE);
        TransactionSynchronizationManager.registerSynchronization(new TransactionSynchronization() {
            @Override public void afterCompletion(int status) {
                if (status == STATUS_COMMITTED) {
                    discard(uploadKey, spa);
                    discard(previous, spa);
                } else if (status == STATUS_ROLLED_BACK) {
                    discard(published, spa);
                }
            }
        });
        therapist.setProfilePhotoKey(published);
        therapist.setProfileImageUrl(null);
    }

    private void discard(String key, long spa) {
        if (key == null) return;
        try { storage.deleteFile(key); }
        catch (RuntimeException e) { log.warn("Therapist photo cleanup pending for spa {}", spa); }
    }
}
