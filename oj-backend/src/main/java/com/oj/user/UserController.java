package com.oj.user;

import static io.swagger.v3.oas.annotations.media.Schema.RequiredMode.REQUIRED;

import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.UUID;
import java.util.concurrent.Semaphore;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.regex.Pattern;

import com.oj.common.Api;
import io.swagger.v3.oas.annotations.Operation;
import io.swagger.v3.oas.annotations.Parameter;
import io.swagger.v3.oas.annotations.media.Schema;
import io.swagger.v3.oas.annotations.responses.ApiResponse;
import io.swagger.v3.oas.annotations.security.SecurityRequirement;
import io.swagger.v3.oas.annotations.tags.Tag;
import org.springframework.beans.factory.annotation.Autowired;
import org.springframework.beans.factory.annotation.Value;
import org.springframework.http.HttpStatus;
import org.springframework.http.ResponseEntity;
import org.springframework.security.crypto.bcrypt.BCryptPasswordEncoder;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.PathVariable;
import org.springframework.web.bind.annotation.PostMapping;
import org.springframework.web.bind.annotation.PutMapping;
import org.springframework.web.bind.annotation.RequestBody;
import org.springframework.web.bind.annotation.RequestHeader;
import org.springframework.web.bind.annotation.RequestMapping;
import org.springframework.web.bind.annotation.RequestParam;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;

@org.springframework.context.annotation.Profile("!distributed | user")
@RestController
@Tag(name = "用户与会话")
@RequestMapping("/api/user")
public class UserController {
    private static final String AUTHORIZATION = "Authorization";
    private static final String ACCOUNT_PATTERN = "^[A-Za-z0-9][A-Za-z0-9_.-]{2,63}$";
    private static final Pattern ACCOUNT_REGEX = Pattern.compile(ACCOUNT_PATTERN);
    private static final String ACCOUNT_DESCRIPTION = "必填。3–64 个 ASCII 字符，首位为字母或数字，"
            + "其余也可用点、下划线和连字符。服务端统一转小写。";
    private static final String PASSWORD_DESCRIPTION = "必填。至少 8 个字符，最多 72 个 UTF-8 字节，不能包含空字符。";
    private static final long BCRYPT_WAIT_MS = 3000;
    private final BCryptPasswordEncoder passwords = new BCryptPasswordEncoder(10);
    private final String absentAccountHash = passwords.encode(UUID.randomUUID().toString());
    private final UserRepository users;
    private final Sessions sessions;
    private final UserRegistrationService registration;
    private final Semaphore bcryptPermits;
    private final AtomicInteger waitingLogins = new AtomicInteger();
    private final int maxQueuedLogins;

    public UserController(UserRepository users, Sessions sessions, UserRegistrationService registration) {
        this(users, sessions, registration, 0);
    }

    @Autowired
    public UserController(UserRepository users, Sessions sessions, UserRegistrationService registration,
                          @Value("${oj.auth.bcrypt-concurrency:0}") int bcryptConcurrency) {
        this.users = users;
        this.sessions = sessions;
        this.registration = registration;
        int permits = bcryptConcurrency > 0 ? bcryptConcurrency
                : Math.max(2, Runtime.getRuntime().availableProcessors());
        bcryptPermits = new Semaphore(permits, true);
        maxQueuedLogins = permits * 16;
    }

    @Operation(summary = "注册账号并签发会话令牌",
            description = "无需登录。JSON 必填 userAccount 和 userPassword。省略 userName 时使用账号名。注册成功后直接返回 data.token 与用户信息。")
    @ApiResponse(responseCode = "200", description = "注册成功并签发会话令牌", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", description = "JSON、账号、密码或昵称不符合请求约束")
    @ApiResponse(responseCode = "409", description = "账号已存在，原因码 ACCOUNT_EXISTS")
    @PostMapping("/register")
    Api.Result<AuthSession> register(@RequestBody RegisterRequest request) {
        var created = register(request, UserRegistrationService.Role.USER);
        var user = new UserRepository.User(Long.parseLong(created.id()), created.userAccount(),
                created.userName(), null, null, created.userRole());
        return Api.ok(new AuthSession(sessions.issue(user), privateProfile(user)));
    }

    @Operation(summary = "创建管理员账号",
            description = "仅现有管理员可创建。使用普通注册字段，服务端固定新账号角色为 admin。")
    @SecurityRequirement(name = "bearerAuth")
    @ApiResponse(responseCode = "201", description = "管理员已创建", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", description = "账号、密码或昵称格式不合法")
    @ApiResponse(responseCode = "401", description = "缺少有效令牌")
    @ApiResponse(responseCode = "403", description = "仅管理员可执行")
    @ApiResponse(responseCode = "409", description = "账号已存在，原因码 ACCOUNT_EXISTS")
    @PostMapping("/admin/register")
    ResponseEntity<Api.Result<UserRegistrationService.CreatedAccount>> registerAdmin(
            @RequestHeader(value = AUTHORIZATION, required = false) String auth,
            @RequestBody RegisterRequest request) {
        sessions.requireAdmin(auth);
        var created = register(request, UserRegistrationService.Role.ADMIN);
        return ResponseEntity.created(URI.create("/api/user/" + created.id())).body(Api.ok(created));
    }

    private UserRegistrationService.CreatedAccount register(
            RegisterRequest request, UserRegistrationService.Role role) {
        String account = account(request.userAccount());
        String name = checkedName(request.userName() == null ? account : request.userName());
        checkPassword(request.userPassword());
        return registration.register(account, request.userPassword(), name, role);
    }

    @Operation(summary = "登录并获取会话令牌",
            description = "先注册或使用已有账号。JSON 必填 userAccount 和 userPassword。登录成功后复制 data.token 到授权弹窗。")
    @ApiResponse(responseCode = "200", description = "登录成功并签发会话令牌", useReturnTypeSchema = true)
    @ApiResponse(responseCode = "400", description = "JSON、账号或密码格式不符合请求约束")
    @ApiResponse(responseCode = "401", description = "账号或密码不正确")
    @PostMapping("/login")
    Api.Result<AuthSession> login(@RequestBody LoginRequest request) {
        String account = account(request.userAccount());
        checkPassword(request.userPassword());
        sessions.checkLogin(account);
        var credentials = users.credentials(account);
        String hash = credentials.map(UserRepository.Credentials::hash).orElse(absentAccountHash);
        if (!verifyPassword(request.userPassword(), hash) || credentials.isEmpty()) {
            sessions.loginFailed(account);
            throw invalidCredentials();
        }
        var user = credentials.orElseThrow().user();
        sessions.resetLoginFailures(account);
        return Api.ok(new AuthSession(sessions.issue(user), privateProfile(user)));
    }

    private boolean verifyPassword(String rawPassword, String encodedPassword) {
        if (waitingLogins.incrementAndGet() > maxQueuedLogins) {
            waitingLogins.decrementAndGet();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        }
        boolean acquired = false;
        try {
            acquired = bcryptPermits.tryAcquire(BCRYPT_WAIT_MS, TimeUnit.MILLISECONDS);
            if (!acquired) {
                throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
            }
            return passwords.matches(rawPassword, encodedPassword);
        } catch (InterruptedException exception) {
            Thread.currentThread().interrupt();
            throw new ResponseStatusException(HttpStatus.SERVICE_UNAVAILABLE);
        } finally {
            if (acquired) {
                bcryptPermits.release();
            }
            waitingLogins.decrementAndGet();
        }
    }

    @Operation(summary = "退出登录",
            description = "撤销当前登录令牌。")
    @SecurityRequirement(name = "bearerAuth")
    @PostMapping("/logout")
    Api.Result<?> logout(@RequestHeader(value = AUTHORIZATION, required = false) String auth) {
        sessions.require(auth);
        sessions.revoke(auth);
        return Api.ok(null);
    }

    @Operation(summary = "查询当前登录用户",
            description = "返回当前会话对应的账号、昵称和角色。")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/current")
    Api.Result<?> current(@RequestHeader(value = AUTHORIZATION, required = false) String auth) {
        return Api.ok(privateProfile(users.find(sessions.require(auth).id()).orElseThrow(Api::notFound)));
    }

    @Operation(summary = "查询用户公开资料",
            description = "按用户 ID 查询昵称、头像和简介。")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/{id}")
    Api.Result<?> profile(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                          @Parameter(description = "用户 ID。" + Api.ID_DESCRIPTION, example = "1001",
                                  schema = @Schema(pattern = Api.ID_PATTERN))
                          @PathVariable String id) {
        sessions.require(auth);
        return Api.ok(users.find(Api.id(id)).orElseThrow(Api::notFound).profile());
    }

    @Operation(summary = "更新个人资料",
            description = "更新当前用户的昵称、头像和简介。")
    @SecurityRequirement(name = "bearerAuth")
    @PutMapping("/profile")
    Api.Result<?> update(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                         @RequestBody ProfileRequest request) {
        var user = sessions.require(auth);
        String name = checkedName(request.userName());
        validateLength(request.userAvatar(), 1024);
        validateLength(request.userProfile(), 512);
        users.update(user.id(), name, request.userAvatar(), request.userProfile());
        return Api.ok(users.find(user.id()).orElseThrow(Api::notFound).profile());
    }

    @Operation(summary = "分页查询用户",
            description = "仅管理员可用。按用户 ID 倒序返回账号和角色等信息。")
    @SecurityRequirement(name = "bearerAuth")
    @GetMapping("/list")
    Api.Result<?> list(@RequestHeader(value = AUTHORIZATION, required = false) String auth,
                       @Parameter(description = "页码，从 1 开始", schema = @Schema(minimum = "1"))
                       @RequestParam(defaultValue = "1") int current,
                       @Parameter(description = "每页数量，取 1–100", schema = @Schema(minimum = "1", maximum = "100"))
                       @RequestParam(defaultValue = "20") int pageSize) {
        sessions.requireAdmin(auth);
        if (current < 1 || pageSize < 1 || pageSize > 100) {
            throw Api.badRequest();
        }
        long offset = (current - 1L) * pageSize;
        return Api.ok(Map.of("records", users.list(pageSize, offset).stream().map(this::privateProfile).toList(),
                "total", users.count(), "current", current, "pageSize", pageSize));
    }

    private Map<String, Object> privateProfile(UserRepository.User user) {
        var result = new LinkedHashMap<String, Object>();
        result.put("id", Long.toString(user.id()));
        result.put("userAccount", user.userAccount());
        result.put("userName", user.userName());
        result.put("userAvatar", user.userAvatar());
        result.put("userProfile", user.userProfile());
        result.put("userRole", user.userRole());
        return result;
    }

    private static String account(String value) {
        if (value == null || !ACCOUNT_REGEX.matcher(value).matches()) {
            throw Api.badRequest();
        }
        return value.toLowerCase(Locale.ROOT);
    }

    private static String checkedName(String name) {
        if (name == null || name.isBlank()) {
            throw Api.badRequest();
        }
        validateLength(name, 100);
        return name;
    }

    private static void validateLength(String value, int length) {
        if (value != null && (value.codePointCount(0, value.length()) > length
                || !StandardCharsets.UTF_8.newEncoder().canEncode(value))) {
            throw Api.badRequest();
        }
    }

    private static void checkPassword(String password) {
        if (password == null || password.codePointCount(0, password.length()) < 8 || password.indexOf(0) >= 0) {
            throw Api.badRequest();
        }
        Api.utf8(password, 72);
    }

    private static ResponseStatusException invalidCredentials() {
        return new ResponseStatusException(HttpStatus.UNAUTHORIZED);
    }

    record AuthSession(
            @Schema(description = "Bearer 会话令牌") String token,
            @Schema(description = "当前登录用户资料") Map<String, Object> user) {
    }

    record RegisterRequest(
            @Schema(description = ACCOUNT_DESCRIPTION, pattern = ACCOUNT_PATTERN, minLength = 3, maxLength = 64,
                    example = "demo_user", requiredMode = REQUIRED) String userAccount,
            @Schema(description = PASSWORD_DESCRIPTION, minLength = 8, maxLength = 72, format = "password",
                    example = "DemoPass123", requiredMode = REQUIRED) String userPassword,
            @Schema(description = "昵称，最多 100 个字符；省略时使用账号", maxLength = 100) String userName) {
    }

    record LoginRequest(
            @Schema(description = ACCOUNT_DESCRIPTION, pattern = ACCOUNT_PATTERN, minLength = 3, maxLength = 64,
                    example = "demo_user", requiredMode = REQUIRED) String userAccount,
            @Schema(description = PASSWORD_DESCRIPTION, minLength = 8, maxLength = 72, format = "password",
                    example = "DemoPass123", requiredMode = REQUIRED) String userPassword) {
    }

    record ProfileRequest(
            @Schema(description = "非空白昵称", minLength = 1, maxLength = 100,
                    requiredMode = REQUIRED) String userName,
            @Schema(description = "头像地址", maxLength = 1024) String userAvatar,
            @Schema(description = "个人简介", maxLength = 512) String userProfile) {
    }
}
