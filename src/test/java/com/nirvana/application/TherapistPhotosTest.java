package com.nirvana.application;

import com.nirvana.application.model.Spa;
import com.nirvana.application.model.Therapist;
import com.nirvana.application.model.enums.MediaType;
import com.nirvana.application.service.S3Service;
import com.nirvana.application.service.impl.TherapistPhotos;
import org.junit.jupiter.api.*;
import org.springframework.transaction.support.TransactionSynchronization;
import org.springframework.transaction.support.TransactionSynchronizationManager;
import static org.junit.jupiter.api.Assertions.*;
import static org.mockito.Mockito.*;

class TherapistPhotosTest {
    final S3Service storage = mock(S3Service.class);
    final TherapistPhotos photos = new TherapistPhotos(storage);
    final Therapist therapist = new Therapist();
    @BeforeEach void begin() {
        var spa = new Spa(); spa.setId(81L); therapist.setSpa(spa);
        therapist.setProfilePhotoKey("old");
        TransactionSynchronizationManager.initSynchronization();
    }
    @AfterEach void end() { TransactionSynchronizationManager.clearSynchronization(); }
    @Test void replaceAndReadOwnerPhoto() {
        when(storage.publishMedia(81L,"incoming",MediaType.IMAGE)).thenReturn("published");
        when(storage.getSpaMediaUrl(81L,MediaType.IMAGE,"published")).thenReturn("signed-photo");
        photos.change(therapist,"incoming",false);
        assertEquals("signed-photo",photos.url(therapist));
        verify(storage,never()).deleteFile("old");
        finish(TransactionSynchronization.STATUS_COMMITTED);
        verify(storage).deleteFile("old");
        verify(storage).deleteFile("incoming");
    }
    @Test void failedProfileSavePreservesOldPhoto() {
        when(storage.publishMedia(81L,"incoming",MediaType.IMAGE)).thenReturn("published");
        photos.change(therapist,"incoming",false);
        finish(TransactionSynchronization.STATUS_ROLLED_BACK);
        verify(storage).deleteFile("published");
        verify(storage,never()).deleteFile("old");
    }
    @Test void omittedPhotoIsPreservedAndExplicitRemovalClearsIt() {
        photos.change(therapist,null,false);
        assertEquals("old",therapist.getProfilePhotoKey());
        photos.change(therapist,null,true);
        assertNull(photos.url(therapist));
        finish(TransactionSynchronization.STATUS_COMMITTED);
        verify(storage).deleteFile("old");
    }
    void finish(int status) {
        TransactionSynchronizationManager.getSynchronizations().forEach(sync -> sync.afterCompletion(status));
    }
}
