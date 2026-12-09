/**
 * Next.js server start hook. In mock mode (`MOCK_APIS=1`) it installs the
 * fixture fetch interceptor and placeholder keys before any route runs — see
 * `lib/mock/install.ts`. Node.js runtime only; a no-op otherwise.
 */
export async function register() {
  if (process.env.NEXT_RUNTIME === "nodejs" && process.env.MOCK_APIS === "1") {
    const { installMockMode } = await import("@/lib/mock/install");
    installMockMode();
  }
}
