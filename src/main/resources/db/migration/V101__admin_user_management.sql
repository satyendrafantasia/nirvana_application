-- nirvana:rollback-compatible
-- These four non-unique indexes also support the previous release without changing row or column semantics.
-- Admin user management: the users list sorts and filters by sign-up and last sign-in, and by role.
CREATE INDEX idx_appuser_created ON app_user (created_at);
CREATE INDEX idx_appuser_last_login ON app_user (last_login_at);
CREATE INDEX idx_user_roles_role ON user_roles (role, user_id);
-- A person's own audit history on their admin page.
CREATE INDEX idx_admin_entity_recent ON admin_action_log (entity_type, entity_id, id);
