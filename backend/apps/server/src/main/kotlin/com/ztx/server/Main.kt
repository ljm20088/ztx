package com.ztx.server

import com.ztx.adapters.postgres.FlywayMigrator
import com.ztx.adapters.postgres.PgDatabase
import com.ztx.adapters.postgres.PostgresModule
import com.ztx.adapters.postgres.PostgresOutboxStore
import com.ztx.modules.document.DocumentRuntimeModule
import com.ztx.modules.document.DocumentBehaviorRegistry
import com.ztx.modules.document.DocumentRuntimeSupport
import com.ztx.modules.document.DbProvider
import com.ztx.modules.document.DocumentRuntimeRoutes
import com.ztx.modules.iam.IamModule
import com.ztx.modules.iam.PlatformAuthRoutes
import com.ztx.modules.iam.PlatformAuthService
import com.ztx.modules.iam.TenantLifecycleRoutes
import com.ztx.modules.iam.TenantLifecycleService
import com.ztx.modules.iam.TenantDatabaseRegistry
import com.ztx.modules.iam.TenantAuthService
import com.ztx.modules.iam.TenantAuthRoutes
import com.ztx.modules.iam.TenantOrganizationRoutes
import com.ztx.modules.metadata.MetadataModule
import com.ztx.modules.metadata.MetadataRoutes
import com.ztx.modules.metadata.MetadataQueryRoutes
import com.ztx.platform.common.AppConfig
import com.ztx.platform.common.ModuleRegistry
import com.ztx.platform.common.RuntimeRole
import io.vertx.core.Vertx
import org.slf4j.LoggerFactory
import java.util.UUID
import kotlin.system.exitProcess

private val logger = LoggerFactory.getLogger("com.ztx.server")

fun main(args: Array<String>) {
    val config = AppConfig.load(args)
    val command = args.firstOrNull { it.startsWith("--ztx.command=") }?.substringAfter('=')
    if (command != null) {
        if (command != "platform-admin-reset") {
            System.err.println("未知 ZTX 命令：$command")
            exitProcess(2)
        }
        exitProcess(PlatformAdminResetCommand.execute(config))
    }
    val moduleOrder = ModuleRegistry()
        .register(PostgresModule())
        .register(IamModule())
        .register(MetadataModule())
        .register(DocumentRuntimeModule())
        .validateAndOrder()
    logger.info("ZTX 模块装配完成：{}", moduleOrder.joinToString(" -> ") { it.id })

    val migrator = FlywayMigrator(config.database)
    if (config.migrateOnStart) {
        val count = migrator.migrate()
        logger.info("数据库迁移完成，执行迁移数：{}", count)
    } else {
        // 正式部署只校验迁移状态；数据库变更由受控部署流程执行。
        migrator.validateCurrent()
    }

    val vertx = Vertx.vertx()
    val database = PgDatabase(vertx, config.database)
    val outboxStore = PostgresOutboxStore(database)
    val authService = PlatformAuthService(database, config.mfaEncryptionKey)
    val tenantService = TenantLifecycleService(vertx, database, config.database)
    val tenantRoutes = TenantLifecycleRoutes(authService, tenantService)
    val tenantDatabases = TenantDatabaseRegistry(vertx, tenantService, config.database, migrateOnResolve = config.migrateOnStart)
    val tenantAuthService = TenantAuthService(tenantDatabases)
    val tenantAuthRoutes = TenantAuthRoutes(tenantAuthService, tenantService, config.secureCookies)

    // 应用装配层统一创建 Document Runtime 与 DbProvider；HTTP Routes 只接收 DbProvider。
    val documentRuntime = DocumentRuntimeSupport(DocumentBehaviorRegistry.load())
    val dbProvider = DbProvider(documentRuntime)
    val documentRuntimeRoutes = DocumentRuntimeRoutes(dbProvider)

    // 具体业务处理器由后续平台能力/业务扩展注册；空处理器集合不会领取未知任务。
    val worker = BackgroundTaskWorker(
        vertx = vertx, database = database, store = outboxStore,
        workerId = "ztx-worker-" + UUID.randomUUID(), handlers = emptyMap(), tenantDatabases = tenantDatabases
    )
    Runtime.getRuntime().addShutdownHook(Thread {
        worker.close()
        tenantDatabases.close()
        database.close()
        vertx.close()
    })

    // 首次初始化不在启动时生成口令；是否允许初始化由平台认证路由的回环来源校验决定。
    when (config.role) {
        RuntimeRole.SERVER -> database.ping()
            .compose {
                HealthServer(
                    vertx, database, config.httpHost, config.httpPort,
                    PlatformAuthRoutes(authService, config.secureCookies), tenantRoutes, tenantAuthRoutes,
                    TenantOrganizationRoutes(), MetadataRoutes(), MetadataQueryRoutes(), documentRuntimeRoutes
                ).start()
            }
            .onSuccess { logger.info("ZTX API Server 已启动，监听 {}:{}", config.httpHost, config.httpPort) }
            .onFailure { error ->
                logger.error("ZTX API Server 启动失败", error)
                tenantDatabases.close()
                database.close()
                vertx.close()
                exitProcess(1)
            }
        RuntimeRole.WORKER -> database.ping()
            .compose { worker.start() }
            .onSuccess { logger.info("ZTX Worker 运行角色已启动，数据库连接正常；已注册任务处理器：0") }
            .onFailure { error ->
                logger.error("ZTX Worker 启动失败", error)
                worker.close()
                tenantDatabases.close()
                database.close()
                vertx.close()
                exitProcess(1)
            }
    }
}
