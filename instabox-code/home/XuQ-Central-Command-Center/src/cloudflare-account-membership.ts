import type { Env } from "./types";

export interface CloudflareAccountMember {
  membershipId: string;
  userId: string;
  email: string;
}

export type CloudflareMembershipVerification =
  | { status: "active"; member: CloudflareAccountMember }
  | { status: "not_member" }
  | { status: "unavailable" };

interface CloudflareMemberRow {
  id?: unknown;
  email?: unknown;
  status?: unknown;
  user?: { id?: unknown; email?: unknown } | null;
}

interface CloudflareMembersResponse {
  success?: unknown;
  result?: unknown;
  result_info?: { total_count?: unknown; page?: unknown; per_page?: unknown } | null;
}

const PAGE_SIZE = 50;
const MAX_PAGES = 20;
const REQUEST_TIMEOUT_MS = 8_000;
const validEmail = (value: string): boolean =>
  value.length <= 254 && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
const validCloudflareId = (value: unknown): value is string =>
  typeof value === "string" && /^[a-f0-9]{32}$/i.test(value);

export async function verifyCloudflareAccountMembership(
  env: Env,
  emailInput: string
): Promise<CloudflareMembershipVerification> {
  const accountId = env.CLOUDFLARE_ACCOUNT_ID?.trim() ?? "";
  const token = env.CLOUDFLARE_MEMBERSHIP_API_TOKEN?.trim() ?? "";
  const email = typeof emailInput === "string" ? emailInput.trim().toLowerCase() : "";
  if (!/^[a-f0-9]{32}$/i.test(accountId) || token.length < 16 || token.length > 4096 ||
      !validEmail(email)) return { status: "unavailable" };

  try {
    let totalCount: number | null = null;
    const matches: CloudflareAccountMember[] = [];
    const seenUserIds = new Set<string>();

    for (let page = 1; page <= MAX_PAGES; page += 1) {
      const url = "https://api.cloudflare.com/client/v4/accounts/" + accountId +
        "/members?status=accepted&page=" + page + "&per_page=" + PAGE_SIZE;
      const response = await fetch(url, {
        method: "GET",
        headers: {
          Authorization: "Bearer " + token,
          Accept: "application/json"
        },
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
        cache: "no-store"
      });
      if (!response.ok) return { status: "unavailable" };

      const payload = await response.json() as CloudflareMembersResponse;
      if (payload.success !== true || !Array.isArray(payload.result) ||
          !payload.result_info || !Number.isSafeInteger(payload.result_info.total_count) ||
          Number(payload.result_info.total_count) < 0 ||
          Number(payload.result_info.page) !== page ||
          Number(payload.result_info.per_page) !== PAGE_SIZE) return { status: "unavailable" };

      const reportedTotal = Number(payload.result_info.total_count);
      if (totalCount === null) totalCount = reportedTotal;
      else if (totalCount !== reportedTotal) return { status: "unavailable" };
      if (totalCount > PAGE_SIZE * MAX_PAGES) return { status: "unavailable" };

      for (const value of payload.result) {
        if (!value || typeof value !== "object") return { status: "unavailable" };
        const member = value as CloudflareMemberRow;
        if (member.status !== "accepted") continue;
        const contactEmail = typeof member.email === "string" ? member.email.trim().toLowerCase() : "";
        const accountEmail = typeof member.user?.email === "string" ? member.user.email.trim().toLowerCase() : "";
        if (contactEmail && accountEmail && contactEmail !== accountEmail) return { status: "unavailable" };
        const memberEmail = contactEmail || accountEmail;
        if (memberEmail !== email) continue;
        if (!validCloudflareId(member.id) || !validCloudflareId(member.user?.id)) {
          return { status: "unavailable" };
        }
        if (seenUserIds.has(member.user.id)) return { status: "unavailable" };
        seenUserIds.add(member.user.id);
        matches.push({ membershipId: member.id, userId: member.user.id, email });
      }

      if (page * PAGE_SIZE >= totalCount) break;
      if (page === MAX_PAGES) return { status: "unavailable" };
    }

    if (matches.length > 1) return { status: "unavailable" };
    return matches.length === 1
      ? { status: "active", member: matches[0]! }
      : { status: "not_member" };
  } catch {
    return { status: "unavailable" };
  }
}
