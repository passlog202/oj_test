export interface paths {
    "/api/user/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** @description 注册普通用户账号并直接签发 Bearer 会话令牌与用户信息，注册完成后无需二次登录。 */
        post: operations["register"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/admin/register": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 创建管理员账号
         * @description 仅现有管理员可以调用。服务端固定新账号角色为 admin。账号已存在时返回 409 和 ACCOUNT_EXISTS。
         */
        post: operations["registerAdmin"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/login": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["login"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/logout": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["logout"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/current": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["currentUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getUser"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/profile": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put: operations["updateUserProfile"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/user/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listUsers"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listQuestions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getQuestion"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/languages": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listJudgeLanguages"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        post: operations["submitCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/status/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getSubmissionStatus"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/progress/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description 仅提交者或管理员可查看。waitMs 为 0 时立即返回，否则在终态入库或等待上限到达时返回轻量进度码。RESULT_READY 时可查询提交详情。 */
        get: operations["getSubmissionProgress"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/progress/{id}/stream": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** @description 建立 Server-Sent Events (SSE) 流，仅提交者或管理员可订阅；状态变化时实时推送 event: progress（data 为 {submitId, progressCode} JSON），到达 RESULT_READY 终态后自动关闭连接。 */
        get: operations["streamSubmissionProgress"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/detail/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["getSubmission"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listOwnSubmissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/judge/list/all": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get: operations["listAllSubmissions"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 创建竞赛草稿（管理员） */
        post: operations["createContest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 分页查询竞赛列表 */
        get: operations["listContests"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查看竞赛详情 */
        get: operations["getContest"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 开赛前发布并固定题目版本（管理员） */
        post: operations["publishContest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/unfreeze": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 赛后手动解榜（管理员；幂等） */
        post: operations["unfreezeContest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/join": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 报名（赛前及赛中允许；重复报名幂等） */
        post: operations["joinContest"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/questions/{questionId}": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 查看已开赛竞赛所固定的题面 */
        get: operations["getContestStatement"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/submit": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /** 在比赛窗口内提交代码（须已报名） */
        post: operations["submitContestCode"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/leaderboard": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 公开排行榜（封榜后提交仅显示待定数量） */
        get: operations["getContestLeaderboard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/contest/{id}/leaderboard/admin": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /** 实时全量排行榜（管理员） */
        get: operations["getContestAdminLeaderboard"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
}
export type webhooks = Record<string, never>;
export interface components {
    schemas: {
        /** @description 服务端同时校验 BIGINT 上限。 */
        Id: string;
        Credentials: {
            userAccount: string;
            /** @description UTF-8 最多 72 字节。 */
            userPassword: string;
        };
        Registration: {
            userAccount: string;
            /** @description UTF-8 最多 72 字节。 */
            userPassword: string;
            userName?: string;
        };
        ProfileUpdate: {
            userName: string;
            userAvatar?: string | null;
            userProfile?: string | null;
        };
        PublicUser: {
            id: components["schemas"]["Id"];
            userName: string;
            userAvatar: string | null;
            userProfile: string | null;
        };
        PrivateUser: {
            id: components["schemas"]["Id"];
            userName: string;
            userAvatar: string | null;
            userProfile: string | null;
            userAccount: string;
            /** @enum {unknown} */
            userRole: "user" | "admin";
        };
        Login: {
            token: string;
            user: components["schemas"]["PrivateUser"];
        };
        Error: {
            code: number;
            message: string;
            data: {
                reasonCode?: string;
            } | null;
        };
        Question: {
            id: components["schemas"]["Id"];
            title: string;
            content: string | null;
            tags: string[];
            /** @enum {unknown} */
            difficulty: 0 | 1 | 2;
            submitNum: number;
            acceptedNum: number;
        };
        Submission: {
            questionId: components["schemas"]["Id"];
            language: components["schemas"]["JudgeLanguageCode"];
            /** @description UTF-8 最多 65,536 字节。 */
            code: string;
        };
        Verdict: components["schemas"]["StatusName"];
        Status: components["schemas"]["judge-status.schema"] & {
            submitId: components["schemas"]["Id"];
        };
        SubmissionDetail: components["schemas"]["Status"] & {
            questionId: components["schemas"]["Id"];
            language: components["schemas"]["JudgeLanguageCode"];
            /** Format: date-time */
            createdAt: string;
            /** @description 竞赛提交的竞赛 ID */
            contestId?: components["schemas"]["Id"];
        };
        QuestionDetail: components["schemas"]["Question"] & {
            content?: string;
            timeLimitMs: number;
            memoryLimitKiB: number;
        };
        /** @enum {string} */
        JudgeLanguageCode: "java" | "python" | "c" | "cpp" | "go";
        JudgeLanguage: {
            code: components["schemas"]["JudgeLanguageCode"];
            displayName: string;
            toolchainVersion: string;
        };
        CreatedAdmin: {
            id: components["schemas"]["Id"];
            userAccount: string;
            userName: string;
            /** @constant */
            userRole: "admin";
        };
        /** @enum {string} */
        ContestState: "DRAFT" | "UPCOMING" | "RUNNING" | "FROZEN" | "ENDED" | "UNFROZEN";
        ContestSummary: {
            id: components["schemas"]["Id"];
            title: string;
            /** Format: date-time */
            startTime: string;
            freezeTime: string | null;
            /** Format: date-time */
            endTime: string;
            unfreezeTime: string | null;
            state: components["schemas"]["ContestState"];
            version: number;
        };
        ContestCreate: {
            /** @description UTF-8 编码最多 255 字节 */
            title: string;
            description?: string | null;
            /**
             * Format: date-time
             * @description 赛程以毫秒为单位。小数点后三位以外只能是零，最多九位小数。
             */
            startTime: string;
            freezeTime?: string | null;
            /**
             * Format: date-time
             * @description 赛程以毫秒为单位。小数点后三位以外只能是零，最多九位小数。
             */
            endTime: string;
            unfreezeTime?: string | null;
            questionIds: components["schemas"]["Id"][];
        };
        ContestProblem: {
            questionId: components["schemas"]["Id"];
            displayOrder: number;
            title: string | null;
        };
        ContestDetail: {
            contest: components["schemas"]["ContestSummary"];
            description: string;
            joined: boolean;
            /** Format: date-time */
            serverTime: string;
            problems: components["schemas"]["ContestProblem"][];
        };
        ContestStatement: {
            questionId: components["schemas"]["Id"];
            revisionId: components["schemas"]["Id"];
            title: string;
            content: string;
            timeLimitMs: number;
            memoryLimitKiB: number;
        };
        ContestCell: {
            questionId: components["schemas"]["Id"];
            /** @enum {string} */
            state: "UNSOLVED" | "SOLVED" | "PENDING_FROZEN";
            wrongAttempts: number;
            penaltyMinutes: number | null;
            frozenAttempts: number;
        };
        ContestRank: {
            rank: number;
            userId: components["schemas"]["Id"];
            solvedCount: number;
            totalPenaltyMinutes: number;
            problems: components["schemas"]["ContestCell"][];
        };
        ContestLeaderboard: {
            state: components["schemas"]["ContestState"];
            /** Format: date-time */
            serverTime: string;
            masked: boolean;
            records: components["schemas"]["ContestRank"][];
            total: number;
            current: number;
            pageSize: number;
        };
        /** @constant */
        status: "PENDING";
        /** @constant */
        "properties-status": "JUDGING";
        /** @constant */
        "2-properties-status": "ACCEPTED";
        /** @constant */
        "3-properties-status": "WRONG_ANSWER";
        /** @constant */
        "4-properties-status": "COMPILE_ERROR";
        /** @constant */
        "5-properties-status": "RUNTIME_ERROR";
        /** @constant */
        "6-properties-status": "TIME_LIMIT_EXCEEDED";
        /** @constant */
        "7-properties-status": "MEMORY_LIMIT_EXCEEDED";
        /** @constant */
        "8-properties-status": "SYSTEM_ERROR";
        /** @constant */
        "9-properties-status": "OUTPUT_LIMIT_EXCEEDED";
        /** @constant */
        "10-properties-status": "COMPILE_LIMIT_EXCEEDED";
        /**
         * OJ Judge status and terminal reason
         * @description Canonical status names, MySQL numeric values and allowed reason codes. A full DTO can compose this schema with other properties.
         */
        "judge-status.schema": {} & ({
            /** @constant */
            status?: "PENDING";
            judgeInfo?: null;
        } | {
            /** @constant */
            status?: "JUDGING";
            judgeInfo?: null;
        } | {
            /** @constant */
            status?: "ACCEPTED";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "ACCEPTED";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "WRONG_ANSWER";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "WRONG_ANSWER";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "COMPILE_ERROR";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "COMPILE_ERROR";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "RUNTIME_ERROR";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "RUNTIME_ERROR";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "TIME_LIMIT_EXCEEDED";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "TIME_LIMIT_EXCEEDED";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "MEMORY_LIMIT_EXCEEDED";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "MEMORY_LIMIT_EXCEEDED";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "SYSTEM_ERROR";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "QUEUE_TIMEOUT" | "RETRY_EXHAUSTED" | "REVISION_UNAVAILABLE" | "EXECUTION_CONFIG_ERROR";
                message: string;
                passedCount: null;
                totalCount: null;
                time: null;
                memory: null;
            };
        } | {
            /** @constant */
            status?: "OUTPUT_LIMIT_EXCEEDED";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "OUTPUT_LIMIT_EXCEEDED";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        } | {
            /** @constant */
            status?: "COMPILE_LIMIT_EXCEEDED";
            judgeInfo?: {
                /** @enum {unknown} */
                reasonCode: "COMPILE_LIMIT_EXCEEDED";
                message: string;
                passedCount: number;
                totalCount: number;
                time: number | null;
                memory: number | null;
            };
        });
        StatusName: components["schemas"]["status"] | components["schemas"]["properties-status"] | components["schemas"]["2-properties-status"] | components["schemas"]["3-properties-status"] | components["schemas"]["4-properties-status"] | components["schemas"]["5-properties-status"] | components["schemas"]["6-properties-status"] | components["schemas"]["7-properties-status"] | components["schemas"]["8-properties-status"] | components["schemas"]["9-properties-status"] | components["schemas"]["10-properties-status"];
    };
    responses: {
        /** @description HTTP 400 */
        Http400: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 40000;
                };
            };
        };
        /** @description HTTP 401 */
        Http401: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 40100;
                };
            };
        };
        /** @description HTTP 403 */
        Http403: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 40300;
                };
            };
        };
        /** @description HTTP 404 */
        Http404: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 40400;
                };
            };
        };
        /** @description HTTP 409 */
        Http409: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 40900;
                };
            };
        };
        /** @description HTTP 429 */
        Http429: {
            headers: {
                /** @description Delay before retrying, in whole seconds. */
                "Retry-After"?: number;
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 42900;
                };
            };
        };
        /** @description HTTP 503 */
        Http503: {
            headers: {
                /** @description Delay before retrying, in whole seconds. */
                "Retry-After"?: number;
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 50300;
                };
            };
        };
        /** @description HTTP 413 */
        Http413: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 41300;
                };
            };
        };
        /** @description HTTP 500 */
        Http500: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Error"] & {
                    /** @constant */
                    code?: 50000;
                };
            };
        };
    };
    parameters: never;
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    register: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Registration"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["Login"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            409: components["responses"]["Http409"];
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    registerAdmin: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Registration"];
            };
        };
        responses: {
            /** @description 管理员已创建 */
            201: {
                headers: {
                    /** @description 新账号公开资料地址 */
                    Location?: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["CreatedAdmin"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            409: components["responses"]["Http409"];
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    login: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Credentials"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["Login"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    logout: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: null;
                    };
                };
            };
            401: components["responses"]["Http401"];
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    currentUser: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["PrivateUser"];
                    };
                };
            };
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getUser: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["PublicUser"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    updateUserProfile: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ProfileUpdate"];
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["PublicUser"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listUsers: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 管理员用户列表 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            records: components["schemas"]["PrivateUser"][];
                            total: number;
                            current: number;
                            pageSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listQuestions: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
                title?: string;
                tag?: string;
                difficulty?: 0 | 1 | 2;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            records: components["schemas"]["Question"][];
                            total: number;
                            current: number;
                            pageSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getQuestion: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["QuestionDetail"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listJudgeLanguages: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 已启用的编程语言 */
            200: {
                headers: {
                    "Cache-Control"?: "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["JudgeLanguage"][];
                    };
                };
            };
            401: components["responses"]["Http401"];
            503: components["responses"]["Http503"];
        };
    };
    submitCode: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
            };
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Submission"];
            };
        };
        responses: {
            /** @description 已受理 */
            202: {
                headers: {
                    Location: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            submitId: components["schemas"]["Id"];
                        };
                    };
                };
            };
            /** @description 请求格式无效，或新提交的语言不可用（LANGUAGE_UNAVAILABLE） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["responses"]["Http400"]["content"]["application/json"]["schema"];
                };
            };
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            /** @description Idempotency key was already used with different input. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["responses"]["Http409"]["content"]["application/json"]["schema"] & {
                        data?: {
                            /** @constant */
                            reasonCode: "IDEMPOTENCY_KEY_REUSED";
                        };
                    };
                };
            };
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getSubmissionStatus: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["Status"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getSubmissionProgress: {
        parameters: {
            query?: {
                waitMs?: number;
            };
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            submitId: components["schemas"]["Id"];
                            /** @enum {string} */
                            progressCode: "QUEUED" | "DISPATCHING" | "SANDBOX_ACCEPTED" | "RESULT_READY";
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    streamSubmissionProgress: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description SSE 实时进度事件流 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "text/event-stream": string;
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getSubmission: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["SubmissionDetail"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listOwnSubmissions: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
                questionId?: components["schemas"]["Id"];
                status?: components["schemas"]["StatusName"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            records: components["schemas"]["SubmissionDetail"][];
                            total: number;
                            current: number;
                            pageSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listAllSubmissions: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
                questionId?: components["schemas"]["Id"];
                status?: components["schemas"]["StatusName"];
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 管理员提交列表 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            records: components["schemas"]["SubmissionDetail"][];
                            total: number;
                            current: number;
                            pageSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    createContest: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ContestCreate"];
            };
        };
        responses: {
            /** @description 成功 */
            201: {
                headers: {
                    Location: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestSummary"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            409: components["responses"]["Http409"];
            413: components["responses"]["Http413"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    listContests: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
                includeDrafts?: boolean;
            };
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            records: components["schemas"]["ContestSummary"][];
                            total: number;
                            current: number;
                            pageSize: number;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getContest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestDetail"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    publishContest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": {
                    expectedVersion: number;
                };
            };
        };
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestSummary"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            404: components["responses"]["Http404"];
            409: components["responses"]["Http409"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    unfreezeContest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestSummary"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            404: components["responses"]["Http404"];
            409: components["responses"]["Http409"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    joinContest: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            /** @constant */
                            joined: true;
                        };
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            404: components["responses"]["Http404"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getContestStatement: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["schemas"]["Id"];
                questionId: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestStatement"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    submitContestCode: {
        parameters: {
            query?: never;
            header: {
                "Idempotency-Key": string;
            };
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["Submission"];
            };
        };
        responses: {
            /** @description 已受理 */
            202: {
                headers: {
                    Location: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: {
                            submitId: components["schemas"]["Id"];
                        };
                    };
                };
            };
            /** @description 请求格式无效，或新提交的语言不可用（LANGUAGE_UNAVAILABLE） */
            400: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["responses"]["Http400"]["content"]["application/json"]["schema"];
                };
            };
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            404: components["responses"]["Http404"];
            /** @description Idempotency key was already used with different input. */
            409: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["responses"]["Http409"]["content"]["application/json"]["schema"] & {
                        data?: {
                            /** @constant */
                            reasonCode: "IDEMPOTENCY_KEY_REUSED";
                        };
                    };
                };
            };
            413: components["responses"]["Http413"];
            429: components["responses"]["Http429"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getContestLeaderboard: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
            };
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestLeaderboard"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            404: components["responses"]["Http404"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
    getContestAdminLeaderboard: {
        parameters: {
            query?: {
                current?: number;
                pageSize?: number;
            };
            header?: never;
            path: {
                id: components["schemas"]["Id"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 成功 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": {
                        /** @constant */
                        code: 0;
                        message: string;
                        data: components["schemas"]["ContestLeaderboard"];
                    };
                };
            };
            400: components["responses"]["Http400"];
            401: components["responses"]["Http401"];
            403: components["responses"]["Http403"];
            404: components["responses"]["Http404"];
            500: components["responses"]["Http500"];
            503: components["responses"]["Http503"];
        };
    };
}
