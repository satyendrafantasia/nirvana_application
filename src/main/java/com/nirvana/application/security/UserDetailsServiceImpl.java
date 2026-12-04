package com.nirvana.application.security;

import com.nirvana.application.model.User;
import com.nirvana.application.repository.UserRepository;
import jakarta.persistence.EntityNotFoundException;
import org.springframework.security.core.GrantedAuthority;
import org.springframework.security.core.authority.SimpleGrantedAuthority;
import org.springframework.security.core.userdetails.UserDetails;
import org.springframework.security.core.userdetails.UserDetailsService;
import org.springframework.security.core.userdetails.UsernameNotFoundException;
import org.springframework.stereotype.Service;

import java.util.Set;
import java.util.stream.Collectors;

@Service
public class UserDetailsServiceImpl implements UserDetailsService {

    private final UserRepository userRepository;

    private final com.nirvana.application.repository.RefreshTokenRepository sessions;

    public UserDetailsServiceImpl(UserRepository userRepository, com.nirvana.application.repository.RefreshTokenRepository sessions) {
        this.sessions = sessions;
        this.userRepository = userRepository;
    }

    /**
     * Password sign-in takes what the form asks for: "Email or mobile number". An exact username
     * still wins, so accounts whose username is neither keep signing in as before.
     */
    @Override
    public UserDetails loadUserByUsername(String login) throws UsernameNotFoundException {
        String entered = login == null ? "" : login.strip();
        User user = entered.isEmpty() ? null : userRepository.findByUsername(entered);
        if (user == null && entered.contains("@")) user = userRepository.findByEmail(entered).orElse(null);
        if (user == null) {
            String phone = mobile(entered);
            if (phone != null) user = userRepository.findByPhone(phone).orElse(null);
        }
        if (user == null) throw new UsernameNotFoundException("No account for the sign-in name given");
        return UserPrincipal.fromUser(user);
    }

    /** "78399 41998", "07839941998", "917839941998" or "+91 78399-41998" → "+917839941998", as sign-up stores it. */
    public static String mobile(String entered) {
        if (!entered.matches("\\+?[\\d\\s().-]{10,20}")) return null;
        String digits = entered.replaceAll("\\D", "");
        if (entered.startsWith("+")) return digits.length() >= 8 && digits.length() <= 15 ? "+" + digits : null;
        if (digits.length() == 11 && digits.startsWith("0")) digits = digits.substring(1);
        if (digits.length() == 10) return "+91" + digits;
        if (digits.length() == 12 && digits.startsWith("91")) return "+" + digits;
        return null;
    }

    public UserDetails loadSessionUser(Long id, java.util.Date tokenIssuedAt, boolean mfaVerified, String family) {
        if (family == null || !sessions.existsByUser_IdAndSessionFamilyAndRevokedAtIsNullAndExpiresAtAfter(
                id, family, java.time.OffsetDateTime.now()))
            throw new org.springframework.security.authentication.CredentialsExpiredException("Session has ended");
        User user = userRepository.findById(id)
                .orElseThrow(() -> new EntityNotFoundException("User not found: " + id));
        if (tokenIssuedAt != null && user.getCredentialsChangedAt() != null) {
            // JWT issue times have whole-second precision, so compare at that precision.
            long changedSecond = user.getCredentialsChangedAt().toEpochSecond();
            if (tokenIssuedAt.toInstant().getEpochSecond() < changedSecond) {
                throw new org.springframework.security.authentication.CredentialsExpiredException("Session ended by a password change");
            }
        }

        if (SessionAssurance.requiresMfa(user) && !mfaVerified)
            throw new org.springframework.security.authentication.InsufficientAuthenticationException("Complete multifactor sign-in");
        Set<GrantedAuthority> authorities = UserPrincipal.buildAuthorities(user.getRoles());
        if (!Boolean.TRUE.equals(user.getIsActive())) throw new org.springframework.security.authentication.DisabledException("Account disabled");

        return new UserPrincipal(
                user.getId(),
                user.getUsername(),
                user.getEmail(),
                user.getPassword(),
                Boolean.TRUE.equals(user.getIsActive()),
                authorities, family
        );
    }
}
