package com.oj;

import io.swagger.v3.oas.annotations.OpenAPIDefinition;
import io.swagger.v3.oas.annotations.enums.SecuritySchemeType;
import io.swagger.v3.oas.annotations.info.Info;
import io.swagger.v3.oas.annotations.security.SecurityScheme;
import org.springframework.boot.SpringApplication;
import org.springframework.boot.autoconfigure.SpringBootApplication;
import org.springframework.scheduling.annotation.EnableScheduling;

@EnableScheduling
@SpringBootApplication
@OpenAPIDefinition(info = @Info(
        title = "在线判题系统（OJ）API",
        version = "1.9.0",
        description = """
                提供用户会话、公开题库、多语言判题和管理员题目发布接口。

                调试受保护的接口前，先登录并将响应中的 token 填入页面的授权弹窗。
                注册和登录无需令牌，其余接口需先授权。管理操作要求管理员账号。
                JSON 请求体使用 application/json，字段名区分大小写。ID 使用无前导零的正十进制字符串。
                响应通过 code、message 和 data 表示结果，code 为 0 表示成功。

                40000 表示请求不符合约束。先查看操作说明、必填参数及请求模型的格式和范围。
                401 表示凭据无效或未登录，403 表示权限不足，404 表示资源不存在或当前账号不可见。

                提交受理后返回 HTTP 202 和 Location，沿该地址查询判题状态，直至返回终态。
                遇到 429 或 503 时，按 Retry-After 指定的秒数等待。
                """))
@SecurityScheme(name = "bearerAuth", type = SecuritySchemeType.HTTP, scheme = "bearer",
        description = "粘贴登录响应 data.token 的值，Swagger UI 会自动添加 Bearer 前缀。")
public class OjBackendApplication {
    public static void main(String[] args) {
        SpringApplication.run(OjBackendApplication.class, args);
    }
}
