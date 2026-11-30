package com.oj.user;

import java.util.List;
import java.util.Optional;

import com.oj.common.Db;
import org.springframework.beans.factory.annotation.Qualifier;
import org.springframework.jdbc.support.GeneratedKeyHolder;
import org.springframework.stereotype.Repository;

@org.springframework.context.annotation.Profile("!distributed | user")
@Repository
public class UserRepository {
    private static final String PROFILE = """
            SELECT id, user_account, user_name, user_avatar, user_profile, user_role
            FROM user WHERE is_delete = 0
            """;
    private final Db db;

    public UserRepository(@Qualifier("userDb") Db db) {
        this.db = db;
    }

    long insert(String account, String hash, String name, String role) {
        var key = new GeneratedKeyHolder();
        db.sql().sql("""
                INSERT INTO user (user_account, user_password, user_name, user_role)
                VALUES (:account, :hash, :name, :role)
                """).param("account", account).param("hash", hash).param("name", name).param("role", role)
                .update(key);
        return key.getKey().longValue();
    }

    Optional<Credentials> credentials(String account) {
        return db.sql().sql("""
                SELECT id, user_account, user_name, user_avatar, user_profile, user_role, user_password AS hash
                FROM user WHERE user_account = :account AND is_delete = 0
                """).param("account", account)
                .query((row, index) -> new Credentials(new User(row.getLong("id"), row.getString("user_account"),
                        row.getString("user_name"), row.getString("user_avatar"), row.getString("user_profile"),
                        row.getString("user_role")), row.getString("hash")))
                .optional();
    }

    Optional<User> find(long id) {
        return db.sql().sql(PROFILE + " AND id = :id").param("id", id).query(User.class).optional();
    }

    List<User> list(int limit, long offset) {
        return db.sql().sql(PROFILE + " ORDER BY id DESC LIMIT :limit OFFSET :offset")
                .param("limit", limit).param("offset", offset).query(User.class).list();
    }

    long count() {
        return db.sql().sql("SELECT COUNT(*) FROM user WHERE is_delete = 0").query(Long.class).single();
    }

    void update(long id, String name, String avatar, String profile) {
        db.sql().sql("""
                UPDATE user SET user_name = :name, user_avatar = :avatar, user_profile = :profile
                WHERE id = :id AND is_delete = 0
                """).param("id", id).param("name", name).param("avatar", avatar).param("profile", profile).update();
    }

    record Credentials(User user, String hash) {
    }

    public record User(long id, String userAccount, String userName, String userAvatar,
                       String userProfile, String userRole) {
        public Profile profile() {
            return new Profile(Long.toString(id), userName, userAvatar, userProfile);
        }
    }

    public record Profile(String id, String userName, String userAvatar, String userProfile) {
    }
}
