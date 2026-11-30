export interface paths {
    "/api/question/admin/list": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        /**
         * 分页读取题目草稿
         * @description 需要管理员角色。包含草稿、已发布和已下架题目。
         */
        get: operations["listQuestionDrafts"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question": {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 创建题面草稿
         * @description 需要管理员角色。初始草稿版本为 1，发布版本为 0，尚无发布快照。
         */
        post: operations["createQuestionDraft"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/admin/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        /**
         * 读取管理员草稿
         * @description 需要管理员角色。该路径可返回隐藏用例，响应不可缓存。
         */
        get: operations["getQuestionDraft"];
        put?: never;
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/{id}/draft": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * 全量替换题面草稿
         * @description 锁定题目并校验 expectedDraftVersion；成功后草稿版本加 1，发布指针保持原值。
         */
        put: operations["replaceQuestionDraft"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/{id}/draft/cases": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        get?: never;
        /**
         * 全量替换草稿用例与限制
         * @description 先保存内容寻址对象并校验摘要，再原子替换当前草稿用例集。单条输入、预期输出各不超过 64 KiB；整批两者分别不超过 1 MiB，按解码后的 UTF-8 字节数计算。请求 JSON 体最大 16 MiB。
         */
        put: operations["replaceQuestionDraftCases"];
        post?: never;
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/{id}/publish": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 发布草稿或恢复上架
         * @description 在同一事务校验草稿版本和发布版本，复用或创建快照并切换公开指针。校验编译、用例执行、容器启动和采集总预算。当前指针已指向目标快照且状态为 PUBLISHED 时，按最新或紧邻的发布版本接受幂等重放。
         */
        post: operations["publishQuestionRevision"];
        delete?: never;
        options?: never;
        head?: never;
        patch?: never;
        trace?: never;
    };
    "/api/question/{id}/offline": {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        get?: never;
        put?: never;
        /**
         * 下架题目
         * @description 下架后保留原发布指针和快照供旧任务使用。当前为 OFFLINE 且发布版本等于请求值或请求值加 1 时返回当前结果。其余过期请求返回冲突。
         */
        post: operations["takeQuestionOffline"];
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
        QuestionDraftListResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                total: number;
                current: number;
                pageSize: number;
                records: {
                    questionId: components["schemas"]["BigIntId"];
                    title: string;
                    draftVersion: components["schemas"]["DraftVersion"];
                    publicationVersion: components["schemas"]["PublicationVersion"];
                    /** @enum {unknown} */
                    publicationStatus: "DRAFT" | "PUBLISHED" | "OFFLINE";
                    publishedRevisionId: components["schemas"]["NullableBigIntId"];
                }[];
            };
        };
        /**
         * @description 正十进制字符串。服务端另外校验不超过 9223372036854775807。
         * @example 1001
         */
        BigIntId: string;
        DraftVersion: number;
        PublicationVersion: number;
        NullableBigIntId: components["schemas"]["BigIntId"] | null;
        InvalidRequest: {
            /** @constant */
            code: 40000;
            message: string;
            data: Record<string, never> | null;
        };
        Unauthorized: {
            /** @constant */
            code: 40100;
            message: string;
            data: Record<string, never> | null;
        };
        Forbidden: {
            /** @constant */
            code: 40300;
            message: string;
            data: Record<string, never> | null;
        };
        InternalError: {
            /** @constant */
            code: 50000;
            message: string;
            data: Record<string, never> | null;
        };
        Unavailable: {
            /** @constant */
            code: 50300;
            message: string;
            data: Record<string, never> | null;
        };
        QuestionFields: {
            title: string;
            /** @description UTF-8 编码后最多 256 KiB。 */
            content: string;
            tags: string[];
            /** @enum {integer} */
            difficulty: 0 | 1 | 2;
        };
        CreatedQuestionResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                questionId: components["schemas"]["BigIntId"];
                /** @constant */
                draftVersion: 1;
                /** @constant */
                publicationVersion: 0;
                /** @constant */
                publicationStatus: "DRAFT";
                publishedRevisionId: null;
            };
        };
        TooLarge: {
            /** @constant */
            code: 41300;
            message: string;
            data: Record<string, never> | null;
        };
        QuestionDraftResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                questionId: components["schemas"]["BigIntId"];
                draftVersion: components["schemas"]["DraftVersion"];
                publicationVersion: components["schemas"]["PublicationVersion"];
                /** @enum {string} */
                publicationStatus: "DRAFT" | "PUBLISHED" | "OFFLINE";
                publishedRevisionId: components["schemas"]["NullableBigIntId"];
                title: string;
                /** @description UTF-8 编码后最多 256 KiB。 */
                content: string;
                tags: string[];
                /** @enum {integer} */
                difficulty: 0 | 1 | 2;
                caseCount: number;
                timeLimitMs: number | null;
                memoryLimitKiB: number | null;
                cases?: components["schemas"]["DraftCase"][];
            } & (unknown & unknown);
        };
        DraftCase: {
            /** @description 解码后 UTF-8 字节数最多 65,536。 */
            input: string;
            /** @description 解码后 UTF-8 字节数最多 65,536。 */
            expectedOutput: string;
        };
        NotFound: {
            /** @constant */
            code: 40400;
            message: string;
            data: Record<string, never> | null;
        };
        ReplaceQuestionDraftRequest: {
            title: string;
            /** @description UTF-8 编码后最多 256 KiB。 */
            content: string;
            tags: string[];
            /** @enum {integer} */
            difficulty: 0 | 1 | 2;
            expectedDraftVersion: components["schemas"]["DraftVersion"];
        };
        DraftEditResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                draftVersion: components["schemas"]["DraftVersion"];
            };
        };
        DraftConflict: {
            /** @constant */
            code: 40900;
            message: string;
            data: {
                /** @enum {string} */
                reasonCode: "VERSION_CONFLICT";
            };
        };
        ReplaceQuestionCasesRequest: {
            expectedDraftVersion: components["schemas"]["DraftVersion"];
            timeLimitMs: number;
            memoryLimitKiB: number;
            cases: components["schemas"]["DraftCase"][];
        };
        CasesEditResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                draftVersion: components["schemas"]["DraftVersion"];
                caseCount: number;
            };
        };
        PublishQuestionRequest: {
            expectedDraftVersion: components["schemas"]["DraftVersion"];
            expectedPublicationVersion: components["schemas"]["PublicationVersion"];
        };
        PublishedQuestionResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                questionId: components["schemas"]["BigIntId"];
                draftVersion: components["schemas"]["DraftVersion"];
                publicationVersion: components["schemas"]["PublicationVersion"];
                /** @constant */
                publicationStatus: "PUBLISHED";
                publishedRevisionId: components["schemas"]["BigIntId"];
            };
        };
        PublishConflict: {
            /** @constant */
            code: 40900;
            message: string;
            data: {
                /** @enum {string} */
                reasonCode: "VERSION_CONFLICT" | "DRAFT_NOT_PUBLISHABLE";
            };
        };
        OfflineQuestionRequest: {
            expectedPublicationVersion: components["schemas"]["PublicationVersion"];
        };
        OfflineQuestionResponse: {
            /** @constant */
            code: 0;
            message: string;
            data: {
                questionId: components["schemas"]["BigIntId"];
                draftVersion: components["schemas"]["DraftVersion"];
                publicationVersion: components["schemas"]["PublicationVersion"];
                /** @constant */
                publicationStatus: "OFFLINE";
                publishedRevisionId: components["schemas"]["BigIntId"];
            };
        };
        OfflineConflict: {
            /** @constant */
            code: 40900;
            message: string;
            data: {
                /** @enum {string} */
                reasonCode: "VERSION_CONFLICT" | "NEVER_PUBLISHED";
            };
        };
    };
    responses: {
        /** @description 参数、版本格式或执行预算无效。 */
        InvalidRequest: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["InvalidRequest"];
            };
        };
        /** @description 缺少有效凭据。 */
        Unauthorized: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Unauthorized"];
            };
        };
        /** @description 缺少管理员角色或内部调用权限。 */
        Forbidden: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Forbidden"];
            };
        };
        /** @description 服务内部错误。 */
        InternalError: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["InternalError"];
            };
        };
        /** @description 依赖或执行节点暂不可用。 */
        Unavailable: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["Unavailable"];
            };
        };
        /** @description 请求体超过大小限制。 */
        TooLarge: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["TooLarge"];
            };
        };
        /** @description 题目不存在。 */
        NotFound: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["NotFound"];
            };
        };
        /** @description 当前草稿版本与请求不匹配。 */
        DraftConflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["DraftConflict"];
            };
        };
        /** @description 版本冲突或草稿尚不可发布。 */
        PublishConflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["PublishConflict"];
            };
        };
        /** @description 版本冲突或题目从未发布。 */
        OfflineConflict: {
            headers: {
                [name: string]: unknown;
            };
            content: {
                "application/json": components["schemas"]["OfflineConflict"];
            };
        };
    };
    parameters: {
        QuestionId: components["schemas"]["BigIntId"];
    };
    requestBodies: never;
    headers: never;
    pathItems: never;
}
export type $defs = Record<string, never>;
export interface operations {
    listQuestionDrafts: {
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
            /** @description 管理员题目页 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuestionDraftListResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    createQuestionDraft: {
        parameters: {
            query?: never;
            header?: never;
            path?: never;
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["QuestionFields"];
            };
        };
        responses: {
            /** @description 创建成功 */
            201: {
                headers: {
                    /**
                     * @description 管理员草稿的公开路径。
                     * @example /api/question/admin/1001/draft
                     */
                    Location: string;
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CreatedQuestionResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            413: components["responses"]["TooLarge"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    getQuestionDraft: {
        parameters: {
            query?: {
                /** @description 为 true 时包含当前草稿用例数组；从未上传时返回空数组。默认为 false。 */
                includeCases?: boolean;
            };
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        requestBody?: never;
        responses: {
            /** @description 草稿及发布元数据 */
            200: {
                headers: {
                    "Cache-Control": "no-store";
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["QuestionDraftResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    replaceQuestionDraft: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceQuestionDraftRequest"];
            };
        };
        responses: {
            /** @description 草稿已更新 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["DraftEditResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["DraftConflict"];
            413: components["responses"]["TooLarge"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    replaceQuestionDraftCases: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["ReplaceQuestionCasesRequest"];
            };
        };
        responses: {
            /** @description 草稿用例集已替换 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["CasesEditResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["DraftConflict"];
            413: components["responses"]["TooLarge"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    publishQuestionRevision: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["PublishQuestionRequest"];
            };
        };
        responses: {
            /** @description 已发布或返回符合重放条件的当前发布快照 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["PublishedQuestionResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["PublishConflict"];
            413: components["responses"]["TooLarge"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
    takeQuestionOffline: {
        parameters: {
            query?: never;
            header?: never;
            path: {
                id: components["parameters"]["QuestionId"];
            };
            cookie?: never;
        };
        requestBody: {
            content: {
                "application/json": components["schemas"]["OfflineQuestionRequest"];
            };
        };
        responses: {
            /** @description 已下架或返回符合重放条件的当前结果 */
            200: {
                headers: {
                    [name: string]: unknown;
                };
                content: {
                    "application/json": components["schemas"]["OfflineQuestionResponse"];
                };
            };
            400: components["responses"]["InvalidRequest"];
            401: components["responses"]["Unauthorized"];
            403: components["responses"]["Forbidden"];
            404: components["responses"]["NotFound"];
            409: components["responses"]["OfflineConflict"];
            413: components["responses"]["TooLarge"];
            500: components["responses"]["InternalError"];
            503: components["responses"]["Unavailable"];
        };
    };
}
