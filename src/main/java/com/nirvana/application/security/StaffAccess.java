package com.nirvana.application.security;
import com.nirvana.application.repository.SpaRepository;
import lombok.RequiredArgsConstructor;
import org.springframework.jdbc.core.JdbcTemplate;
import org.springframework.stereotype.Component;
import org.springframework.security.core.context.SecurityContextHolder;
@Component("staffAccess") @RequiredArgsConstructor
public class StaffAccess {
 /** A spa's front-desk staff: added by the owner, with day-to-day desk rights only. */
 public static final String DESK_ROLE="ROLE_SPA_STAFF";
 private final SpaRepository spas;
 private final JdbcTemplate jdbc;
 public static final String SUPPORT_ROLE="ROLE_SUPPORT", FINANCE_ROLE="ROLE_FINANCE";
 public boolean admin(){return has("ROLE_ADMIN","ROLE_PLATFORM_ADMIN");}
 /** Support staff: bookings and guests at every spa, the support inbox and review moderation; no money or roles. */
 public boolean support(){return admin() || has(SUPPORT_ROLE);}
 /** Finance staff: refunds, payouts and exports, and the bookings they relate to; no roles or spa settings. */
 public boolean finance(){return admin() || has(FINANCE_ROLE);}
 /** Anyone on the platform team: admins, support and finance. */
 public boolean ops(){return admin() || has(SUPPORT_ROLE, FINANCE_ROLE);}
 public boolean staff(){return admin() || has("ROLE_SPA_OWNER","ROLE_SPA_MANAGER","ROLE_Spa_MANAGER");}
 private boolean has(String... roles){
  var auth=SecurityContextHolder.getContext().getAuthentication();
  return auth!=null && auth.isAuthenticated() && auth.getAuthorities().stream().anyMatch(a->java.util.Arrays.asList(roles).contains(a.getAuthority()));
 }
 /** The spa's owner or manager (or a platform admin): full access, money and settings included. */
 public boolean spa(Long id){
  if(admin())return true;
  if(!staff() || id==null)return false;
  return spas.existsByIdAndSpaManager_User_Id(id,SecurityUtils.getCurrentUserId());
 }
 /** Anyone who runs this spa's front desk: the owner, or staff the owner added to this spa. */
 public boolean desk(Long id){
  // Support handles any spa's appointments at the desk level (accept, move, check in, cancel), not its settings or money.
  if(spa(id) || (id!=null && has(SUPPORT_ROLE)))return true;
  if(id==null || !has(DESK_ROLE))return false;
  Integer n=jdbc.queryForObject("SELECT COUNT(*) FROM spa_desk_staff WHERE spa_id=? AND user_id=?",Integer.class,id,SecurityUtils.getCurrentUserId());
  return n!=null && n>0;
 }
}
