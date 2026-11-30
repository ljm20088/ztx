package com.ztx.modules.iam

import com.ztx.adapters.postgres.PgDatabase
import com.ztx.adapters.postgres.FlywayMigrator
import com.ztx.platform.common.DatabaseConfig
import io.vertx.core.Future
import io.vertx.core.Vertx
import java.util.LinkedHashMap

data class TenantDatabase(
    val tenant: TenantRecord,
    val database: PgDatabase
)

data class TenantTaskContext(
    val tenantId: java.util.UUID,
    val tenantCode: String,
    val databaseName: String,
    val database: PgDatabase
)

/**
 * 按控制面可信租户记录创建业务数据库连接池。
 * 请求中的数据库地址永远不会进入此注册表；只允许使用控制面保存的 database_name。
 */
class TenantDatabaseRegistry(
    private val vertx: Vertx,
    private val lifecycle: TenantLifecycleService,
    private val controlConfig: DatabaseConfig,
    private val maxPools: Int = 32,
    private val migrateOnResolve: Boolean = false,
    private val tenantMigrationLocations: String = "filesystem:database/tenant-migrations"
) : AutoCloseable {
    private val pools = LinkedHashMap<java.util.UUID, TenantDatabase>(16, 0.75f, true)
    private val migrationFutures = mutableMapOf<java.util.UUID, Future<Unit>>()

    init {
        require(maxPools in 1..512) { "maxPools 必须在 1 到 512 之间" }
    }

    fun resolve(code: String): Future<TenantDatabase> =
        lifecycle.activeTenant(code).compose(::resolveAndMigrate)

    fun resolve(tenantId: java.util.UUID): Future<TenantDatabase> =
        lifecycle.activeTenant(tenantId).compose(::resolveAndMigrate)

    /**
     * 旧租户数据库也必须跟上新增的源码迁移。
     * 开发环境按配置补齐迁移；受控部署只校验，不在业务请求中擅自执行 DDL。
     * 每个实例对每个租户只执行/校验一次，Flyway advisory lock 负责跨实例互斥。
     */
    private fun resolveAndMigrate(tenant: TenantRecord): Future<TenantDatabase> {
        val database = poolFor(tenant)
        val migration = synchronized(pools) {
            migrationFutures[tenant.id] ?: vertx.executeBlocking({
                val migrator = FlywayMigrator(tenantDatabaseConfig(tenant))
                if (migrateOnResolve) migrator.migrate() else migrator.validateCurrent()
                Unit
            }, false).also { migrationFutures[tenant.id] = it }
        }
        migration.onFailure {
            synchronized(pools) {
                if (migrationFutures[tenant.id] === migration) migrationFutures.remove(tenant.id)
            }
        }
        return migration.map { database }
    }

    private fun tenantDatabaseConfig(tenant: TenantRecord) = DatabaseConfig(
        host = controlConfig.host,
        port = controlConfig.port,
        database = tenant.databaseName,
        user = controlConfig.user,
        password = controlConfig.password,
        poolSize = controlConfig.poolSize.coerceAtMost(2),
        migrationLocations = tenantMigrationLocations
    )

    private fun poolFor(tenant: TenantRecord): TenantDatabase = synchronized(pools) {
        pools[tenant.id]?.let { cached ->
            require(cached.tenant.databaseName == tenant.databaseName) { "租户数据库路由发生变化，拒绝复用旧连接池" }
            return@synchronized cached
        }
        val created = TenantDatabase(tenant, PgDatabase(vertx, tenantDatabaseConfig(tenant)))
        pools[tenant.id] = created
        while (pools.size > maxPools) {
            val eldest = pools.entries.iterator().next()
            pools.remove(eldest.key)
            eldest.value.database.close()
        }
        created
    }

    override fun close() {
        synchronized(pools) {
            pools.values.forEach { it.database.close() }
            pools.clear()
            migrationFutures.clear()
        }
    }
}
