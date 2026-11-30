# ZTX API Error Contract

All API errors use the same JSON envelope and preserve the HTTP status:

\`\`\`json
{
  "error": {
    "code": "DATABASE_UNAVAILABLE",
    "message": "technical-safe summary",
    "userMessage": "用户可理解的处理建议",
    "traceId": "UUID",
    "retryable": true,
    "details": {}
  }
}
\`\`\`

- \`code\` is stable and machine-readable; clients must not branch on message text.
- \`message\` is a safe diagnostic summary. Stack traces, SQL, credentials and raw exception messages must never be returned.
- \`userMessage\` is localized, actionable text for the UI.
- \`traceId\` correlates the response with server logs. Every failed request gets one.
- \`retryable\` indicates whether retry may be appropriate. It does not make non-idempotent writes safe to replay.
- \`details\` is optional structured information (field diagnostics, conflict context); never include secrets.

The `@ztx/api-client` workspace package is the only frontend HTTP/error parser. Views retain contextual inline feedback with the error reference; uncaught application failures use the global notification, which shows status, code, retry guidance and a copyable trace ID. The Vite proxy emits the same envelope when Vert.x cannot be reached. Server-side 5xx failures are logged with the same trace ID and never expose raw SQL/driver exception text.

Coverage includes Vite proxy failures, shared frontend request handling, metadata/document-runtime errors, tenant and platform authentication failures, organization/lifecycle operations, and the Vert.x global failure handler. Route-specific business validation remains contextual but uses the same envelope and trace header.
