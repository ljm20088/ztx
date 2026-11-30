package com.ztx.platform.common

import java.util.UUID

/** Stable API error envelope shared by HTTP modules and the server failure handler. */
object ApiErrorContract {
    const val TRACE_ID_HEADER = "X-Trace-Id"

    fun newTraceId(): String = UUID.randomUUID().toString()

    fun envelope(
        code: String,
        message: String,
        userMessage: String = message,
        traceId: String = newTraceId(),
        retryable: Boolean = false,
        details: Any? = null
    ): Map<String, Any?> {
        val error = linkedMapOf<String, Any?>(
            "code" to code,
            "message" to message,
            "userMessage" to userMessage,
            "traceId" to traceId,
            "retryable" to retryable
        )
        if (details != null) error["details"] = details
        return mapOf("error" to error)
    }
}
