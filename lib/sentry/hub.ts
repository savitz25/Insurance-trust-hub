/** insurance hub policy for the shared TrustHub Sentry module. No DSN values. */
export const SENTRY_HUB = {
  id: "insurance",
  siteOrigin: "https://www.insurancetrusthub.com",
  traceHost: /^https:\/\/(www\.)?insurancetrusthub\.com/,
  privatePathPrefixes: ["/claim", "/auth", "/portal", "/api/claim", "/api/auth", "/admin", "/my"],
  /** Senior and Insurance stay errors-only. Other hubs use the low Ask/Move trace rate. */
  errorsOnly: true,
} as const;
