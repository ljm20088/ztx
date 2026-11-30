package com.ztx.server

import com.ztx.adapters.postgres.DatabaseHealth
import com.ztx.platform.common.ApiErrorContract
import com.ztx.modules.iam.PlatformAuthRoutes
import com.ztx.modules.iam.TenantLifecycleRoutes
import com.ztx.modules.iam.TenantAuthRoutes
import com.ztx.modules.iam.TenantOrganizationRoutes
import com.ztx.modules.metadata.MetadataRoutes
import com.ztx.modules.metadata.MetadataQueryRoutes
import com.ztx.modules.document.DocumentRuntimeRoutes
import io.vertx.core.Future
import io.vertx.core.Vertx
import io.vertx.core.http.HttpServer
import io.vertx.core.json.JsonObject
import io.vertx.ext.web.Router
import io.vertx.ext.web.handler.StaticHandler
import java.time.Instant

class HealthServer(
    private val vertx: Vertx,
    private val database: DatabaseHealth,
    private val host: String,
    private val port: Int,
    private val platformAuthRoutes: PlatformAuthRoutes? = null,
    private val tenantLifecycleRoutes: TenantLifecycleRoutes? = null,
    private val tenantAuthRoutes: TenantAuthRoutes? = null,
    private val tenantOrganizationRoutes: TenantOrganizationRoutes? = null,
    private val metadataRoutes: MetadataRoutes? = null,
    private val metadataQueryRoutes: MetadataQueryRoutes? = null,
    private val documentRuntimeRoutes: DocumentRuntimeRoutes? = null
) {
    private val logger = System.getLogger(HealthServer::class.java.name)
    private val startedAt = Instant.now()
    private val version = System.getProperty("ztx.version") ?: "development"
    fun start(): Future<HttpServer> {
        val router = Router.router(vertx)
        tenantAuthRoutes?.registerGuard(router)
        platformAuthRoutes?.register(router)
        tenantLifecycleRoutes?.register(router)
        tenantAuthRoutes?.register(router)
        tenantOrganizationRoutes?.register(router)
        metadataRoutes?.register(router)
        metadataQueryRoutes?.register(router)
        documentRuntimeRoutes?.register(router)

        router.route().failureHandler { context ->
            val status = context.statusCode().takeIf { it in 400..599 } ?: 500
            val traceId = ApiErrorContract.newTraceId()
            val code = when (status) {
                400 -> "BAD_REQUEST"
                401 -> "AUTHENTICATION_REQUIRED"
                403 -> "FORBIDDEN"
                404 -> "NOT_FOUND"
                409 -> "CONFLICT"
                422 -> "VALIDATION_FAILED"
                else -> "INTERNAL_ERROR"
            }
            val message = if (status >= 500) "Unhandled HTTP request failure" else context.failure()?.message ?: "HTTP request failed"
            val userMessage = if (status >= 500) "服务暂时不可用，请稍后重试" else "请求无法处理，请检查请求内容"
            if (status >= 500) logger.log(System.Logger.Level.ERROR,
                "Unhandled HTTP failure code=$code traceId=$traceId path=${context.request().path()}", context.failure())
            context.response().setStatusCode(status)
                .putHeader("content-type", "application/json; charset=utf-8")
                .putHeader("cache-control", "no-store")
                .putHeader(ApiErrorContract.TRACE_ID_HEADER, traceId)
                .end(JsonObject.mapFrom(ApiErrorContract.envelope(code, message, userMessage, traceId, status >= 500)).encode())
        }
        router.get("/health/live").handler { context ->
            context.response().putHeader("content-type", "application/json; charset=utf-8")
                .end(JsonObject().put("status", "UP").put("service", "ztx-server")
                    .put("version", version).put("startedAt", startedAt.toString()).encode())
        }
        router.get("/health/ready").handler { context ->
            database.ping().onSuccess {
                context.response().setStatusCode(200).putHeader("content-type", "application/json; charset=utf-8")
                    .end(JsonObject().put("status", "READY")
                        .put("components", JsonObject().put("database", "UP")).encode())
            }.onFailure {
                context.response().setStatusCode(503).putHeader("content-type", "application/json; charset=utf-8")
                    .end(JsonObject().put("status", "NOT_READY")
                        .put("components", JsonObject().put("database", "DOWN")).encode())
            }
        }
        // 未注册的 API 路径保持 404，不能错误地回退成前端 index.html。
        router.route("/api/*").handler { context ->
            val traceId = ApiErrorContract.newTraceId()
            context.response().setStatusCode(404)
                .putHeader("content-type", "application/json; charset=utf-8")
                .putHeader("cache-control", "no-store")
                .putHeader(ApiErrorContract.TRACE_ID_HEADER, traceId)
                .end(JsonObject().put("error", JsonObject()
                    .put("code", "NOT_FOUND")
                    .put("message", "API route not found")
                    .put("userMessage", "请求的接口不存在或已变更")
                    .put("traceId", traceId)
                    .put("retryable", false)).encode())
        }
        // Vue Router 使用 History 模式；无文件扩展名的页面路径回退到应用入口。
        router.route("/:section").handler { context ->
            if (context.normalizedPath().substringAfterLast('/').contains('.')) context.next()
            else context.reroute("/")
        }
        router.route("/:section/:feature").handler { context ->
            if (context.normalizedPath().substringAfterLast('/').contains('.')) context.next()
            else context.reroute("/")
        }
        // API 和健康检查路由优先；其余请求由 Vert.x 从 classpath/webroot 提供前端资源。
        router.route().handler(StaticHandler.create("webroot").setIndexPage("index.html"))
        return vertx.createHttpServer().requestHandler(router).listen(port, host)
    }
}
