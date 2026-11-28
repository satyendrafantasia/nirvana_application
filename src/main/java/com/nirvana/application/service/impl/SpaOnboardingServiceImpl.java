// src/main/java/com/nirvana/application/service/impl/SpaOnboardingServiceImpl.java
package com.nirvana.application.service.impl;

import com.fasterxml.jackson.core.JsonProcessingException;
import com.fasterxml.jackson.databind.ObjectMapper;
import com.nirvana.application.model.*;
import com.nirvana.application.model.dto.*;
import com.nirvana.application.model.enums.KycStatus;
import com.nirvana.application.repository.SpaRepository;
import com.nirvana.application.repository.SpaManagerRepository;
import com.nirvana.application.repository.UserRepository;
import com.nirvana.application.service.AddressNormalizationService;
import jakarta.persistence.EntityNotFoundException;
import lombok.RequiredArgsConstructor;
import lombok.extern.slf4j.Slf4j;
import org.springframework.stereotype.Service;
import org.springframework.transaction.annotation.Transactional;
import java.time.OffsetDateTime;
import java.time.ZoneOffset;
import java.util.HashMap;
import java.util.List;
import java.util.Map;

import static java.util.stream.Collectors.toList;

@Service
@RequiredArgsConstructor
@Slf4j
public class SpaOnboardingServiceImpl implements com.nirvana.application.service.SpaOnboardingService {

    private final SpaRepository spaRepository;
    private final SpaManagerRepository spaManagerRepository;
    private final UserRepository userRepository;
    private final AddressNormalizationService addressNormalizationService;
    private final ObjectMapper objectMapper; // configure once as @Bean

    @Override
    @Transactional
    public SpaOnboardingSummaryResponse startOnboarding(Long ownerUserId,
                                                        SpaOnboardingStartRequest request) {

        SpaManager spaManager = resolveSpaManager(ownerUserId);
        Spa spa = new Spa();
        spa.setMaxAdvanceBookingDays(BookingWindow.MAX_DAYS);
        spa.setName(request.getName());
        // Editable defaults for a draft; the spa remains unpublished until reviewed.
        spa.setOpenTimeLocal(java.time.LocalTime.of(9, 0));
        spa.setCloseTimeLocal(java.time.LocalTime.of(18, 0));
        spa.setDescription(request.getDescription());
        spa.setPhone(request.getPhone());
        spa.setEmail(request.getEmail());
        spa.setWebsiteUrl(request.getWebsiteUrl());

        // default onboarding flags
        spa.setIsActive(false);
        spa.setIsVerified(false);
        spa.setIsFeatured(false);
        spa.setKycStatus(KycStatus.PENDING);

        if (request.getAddress() != null) {
            spa.setAddress(normalizeAddress(request.getAddress()));
            if (spa.getAddress() != null && spa.getAddress().getTimezone() != null) {
                spa.setTimezone(spa.getAddress().getTimezone());
            }
            // The Google Place link is never taken from the owner's request: it comes only from an
            // approved listing claim or an administrator, so no one can attach a spa to another's listing.
        }

        if (spa.getTimezone() == null || spa.getTimezone().isBlank()) spa.setTimezone("Asia/Kolkata");
        spa.setSpaManager(spaManager);

        Spa saved = spaRepository.save(spa);
        log.info("Started onboarding spa {} for ownerUserId={}", saved.getId(), ownerUserId);

        return toSummary(saved);
    }

    @Override
    @Transactional
    public SpaOnboardingSummaryResponse updateDetails(Long ownerUserId,
                                                      Long spaId,
                                                      SpaOnboardingDetailsRequest request) {
        Spa spa = findOwnedSpa(ownerUserId, spaId);

        if (request.getDescription() != null) {
            spa.setDescription(request.getDescription());
        }
        if (request.getWebsiteUrl() != null) {
            spa.setWebsiteUrl(request.getWebsiteUrl());
        }
        if (request.getFacebookUrl() != null) {
            spa.setFacebookUrl(request.getFacebookUrl());
        }
        if (request.getInstagramUrl() != null) {
            spa.setInstagramUrl(request.getInstagramUrl());
        }
        if (request.getAmenities() != null) {
            spa.setAmenities(request.getAmenities());
        }
        if (request.getTags() != null) {
            spa.setTags(request.getTags());
        }
        if (request.getMaxConcurrentServices() != null) {
            spa.setMaxConcurrentServices(request.getMaxConcurrentServices());
        }
        if (request.getMaxAdvanceBookingDays() != null) {
            spa.setMaxAdvanceBookingDays(BookingWindow.days(request.getMaxAdvanceBookingDays()));
        }
        if (request.getMinNoticeMinutes() != null) {
            spa.setMinNoticeMinutes(request.getMinNoticeMinutes());
        }

        Spa saved = spaRepository.save(spa);
        return toSummary(saved);
    }

    @Override
    @Transactional
    public SpaOnboardingSummaryResponse updateAddress(Long ownerUserId,
                                                      Long spaId,
                                                      AddressDTO addressDto) {
        Spa spa = findOwnedSpa(ownerUserId, spaId);

        spa.setAddress(normalizeAddress(addressDto));

        // Keep the timezone column in sync. The Google Place link is not owner-editable.
        if (spa.getAddress() != null && spa.getAddress().getTimezone() != null) {
            spa.setTimezone(spa.getAddress().getTimezone());
        }

        Spa saved = spaRepository.save(spa);
        return toSummary(saved);
    }

    @Override
    @Transactional
    public SpaOnboardingSummaryResponse submitKyc(Long ownerUserId,
                                                  Long spaId,
                                                  SpaKycRequest request) {
        Spa spa = findOwnedSpa(ownerUserId, spaId);

        // The GSTIN goes on every guest invoice, so only a well-formed one with a valid check digit is kept.
        String gstin = request.getGstin() == null || request.getGstin().isBlank() ? null
                : com.nirvana.application.service.gst.GstMath.normalizeGstin(request.getGstin());
        if (request.getGstin() != null && !request.getGstin().isBlank() && gstin == null) {
            throw new IllegalArgumentException("GSTIN " + request.getGstin().trim() + " is not valid. Check it against your GST registration.");
        }
        spa.setGstin(gstin);
        if (request.getLegalName() != null) {
            spa.setLegalName(request.getLegalName().isBlank() ? null : request.getLegalName().trim());
        }
        spa.setBusinessRegistrationNumber(request.getBusinessRegistrationNumber());
        spa.setOwnerName(request.getOwnerName());

        // pack KYC docs into meta JSON
        Map<String, Object> meta = new HashMap<>();
        if (spa.getMetaJson() != null) {
            try {
                meta.putAll(objectMapper.readValue(spa.getMetaJson(), Map.class));
            } catch (Exception e) {
                log.warn("Failed to parse existing spa.metaJson for spaId={}", spaId, e);
            }
        }

        meta.put("kyc_pan_doc_url", request.getPanDocUrl());
        meta.put("kyc_gst_doc_url", request.getGstDocUrl());
        meta.put("kyc_address_proof_doc_url", request.getAddressProofDocUrl());
        meta.put("kyc_additional_info", request.getAdditionalInfo());

        try {
            spa.setMetaJson(objectMapper.writeValueAsString(meta));
        } catch (JsonProcessingException e) {
            log.error("Error writing metaJson for spaId={}", spaId, e);
            throw new RuntimeException("Unable to serialize KYC meta", e);
        }

        spa.setKycStatus(KycStatus.PENDING);
        spa.setKycRequestedAt(OffsetDateTime.now(ZoneOffset.UTC));

        Spa saved = spaRepository.save(spa);
        log.info("KYC submitted for spa {} by ownerUserId={}", spaId, ownerUserId);

        return toSummary(saved);
    }

    @Override
    @Transactional(readOnly = true)
    public List<SpaOnboardingSummaryResponse> listMySpas(Long ownerUserId) {
        List<Spa> spas = spaRepository.findBySpaManager_User_Id(ownerUserId);
        return spas.stream().map(this::toSummary).collect(toList());
    }

    @Override
    @Transactional(readOnly = true)
    public SpaOnboardingSummaryResponse getMySpa(Long ownerUserId, Long spaId) {
        Spa spa = findOwnedSpa(ownerUserId, spaId);
        return toSummary(spa);
    }

    // ---------- internal helpers ----------

    private Spa findOwnedSpa(Long ownerUserId, Long spaId) {
        return spaRepository.findByIdAndSpaManager_User_Id(spaId, ownerUserId)
                .orElseThrow(() -> new EntityNotFoundException(
                        "Spa not found or not owned by user: " + spaId));
    }

    private SpaManager resolveSpaManager(Long ownerUserId) {
        User owner = userRepository.findById(ownerUserId)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + ownerUserId));

        if (owner.getSpaManager() != null) {
            return owner.getSpaManager();
        }

        SpaManager existing = spaManagerRepository.findByUser_Id(ownerUserId)
                .orElse(null);
        if (existing != null) {
            return existing;
        }

        SpaManager created = SpaManager.builder()
                .user(owner)
                .build();
        owner.setSpaManager(created);
        return spaManagerRepository.save(created);
    }

    private Address normalizeAddress(AddressDTO dto) {
        if (dto == null) {
            return null;
        }
        Address a = new Address();
        a.setAddressLine(dto.getAddressLine());
        a.setAddressLine2(dto.getAddressLine2());
        a.setCity(dto.getCity());
        a.setState(dto.getState());
        a.setPostalCode(dto.getPostalCode());
        a.setLocality(dto.getLocality());
        a.setLandmark(dto.getLandmark());
        a.setCountry(dto.getCountry());
        a.setCountryCode(dto.getCountryCode());
        a.setGooglePlaceId(dto.getGooglePlaceId());
        a.setFormattedAddress(dto.getFormattedAddress());
        a.setTimezone(dto.getTimezone());
        a.setLatitude(dto.getLatitude());
        a.setLongitude(dto.getLongitude());
        return addressNormalizationService.normalize(a);
    }

    private SpaOnboardingSummaryResponse toSummary(Spa spa) {
        Address a = spa.getAddress();
        return SpaOnboardingSummaryResponse.builder()
                .id(spa.getId())
                .name(spa.getName())
                .city(a != null ? a.getCity() : null)
                .countryCode(a != null ? a.getCountryCode() : null)
                .active(Boolean.TRUE.equals(spa.getIsActive()))
                .verified(Boolean.TRUE.equals(spa.getIsVerified()))
                .featured(Boolean.TRUE.equals(spa.getIsFeatured()))
                .kycStatus(spa.getKycStatus())
                .kycRequestedAt(spa.getKycRequestedAt())
                .kycApprovedAt(spa.getKycApprovedAt())
                .kycRejectedAt(spa.getKycRejectedAt())
                .kycRejectedReason(spa.getKycRejectedReason())
                .ratingAvg(spa.getRatingAvg())
                .ratingCount(spa.getRatingCount())
                .build();
    }
}
