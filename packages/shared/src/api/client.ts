import {
  EMPLOYMENT_TYPES,
  WORK_MODES,
  type JobPostingDraft,
} from "../job-posting/job-posting";
import type { PageSnapshot } from "../job-posting/page-snapshot";
import type {
  Application,
  Interview,
  ReachedStatus,
} from "../types/application";

import type { AvatarSettings } from "../types/avatar";
import type {
  ApiToken,
  ApiTokenLifetimeDays,
  ApiTokenScope,
  CreatedApiToken,
} from "../types/api-token";
import {
  JobSearchOutcome,
  type JobSearch,
  type JobSearchScope,
} from "../types/job-search";
import type { ShareFormat, ShareLink, ShareOptions } from "../types/share";

/** Stages an application can get to (ReachedStatus). */
const REACHED_STATUSES: readonly string[] = ["PENDING", "INTERVIEW", "OFFERED"];

/**
 * Framework-free client for the Blipfer API, shared by the extension and
 * the web app. Each app decides where the access token lives (`TokenStore`).
 *
 * - Sends cookies (`credentials: "include"`) so the HttpOnly refresh cookie works.
 * - On a 401 it refreshes the access token once (single flight) and retries.
 * - Always sends `x-ar-ext: 1`, which the API requires on /auth/refresh (CSRF).
 */

export interface TokenStore {
  get(): string | null | Promise<string | null>;
  set(token: string | null): void | Promise<void>;
}

export interface ApiClientOptions {
  baseUrl: string;
  tokens: TokenStore;
  /** Called when the session can't be refreshed (user must sign in again). */
  onSessionExpired?: () => void;
  fetch?: typeof fetch;
}

export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;

  constructor(status: number, body: unknown, message?: string) {
    super(message ?? ApiError.messageFrom(status, body));
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }

  private static messageFrom(status: number, body: unknown): string {
    if (body && typeof body === "object" && "message" in body) {
      const { message } = body as { message: unknown };
      if (Array.isArray(message)) return message.join(", ");
      if (typeof message === "string") return message;
    }
    return status === 0
      ? "Can't reach the server"
      : `Request failed (${status})`;
  }
}

/** An interview as sent to the API; without `id` the API assigns one. */
export type InterviewInput = Omit<Interview, "id"> & { id?: string };

/** Fields the API accepts for an application (create/update). */
export type ApplicationInput = Partial<
  Pick<
    Application,
    | "id"
    | "name"
    | "position"
    | "description"
    | "status"
    | "url"
    | "notes"
    | "favorite"
    | "archived"
    | "createdAt"
    | "jobSearchId"
  >
> & { interviews?: InterviewInput[] };

const PAGE_SIZE = 100; // API maximum

export const createApiClient = (options: ApiClientOptions) => {
  const baseUrl = options.baseUrl.replace(/\/+$/, "");
  const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
  let refreshing: Promise<string> | null = null;

  const send = async (
    path: string,
    init: { method?: string; body?: unknown } = {},
    token?: string | null,
  ): Promise<Response> => {
    try {
      return await doFetch(`${baseUrl}${path}`, {
        method: init.method ?? "GET",
        credentials: "include",
        headers: {
          "x-ar-ext": "1",
          ...(init.body !== undefined && {
            "Content-Type": "application/json",
          }),
          ...(token && { Authorization: `Bearer ${token}` }),
        },
        body: init.body !== undefined ? JSON.stringify(init.body) : undefined,
      });
    } catch (error) {
      // Network failure / CORS / server down
      throw new ApiError(0, error, "Can't reach the server");
    }
  };

  const parse = async (response: Response): Promise<unknown> => {
    const text = await response.text();
    if (!text) return undefined;
    try {
      return JSON.parse(text);
    } catch {
      return text;
    }
  };

  /**
   * Gets a new access token from the refresh cookie (shared by the extension and
   * the web app in the same browser). Concurrent callers share one request.
   * If it fails, the token is cleared; `onSessionExpired` fires only if there was
   * a session to lose (not when merely checking while signed out).
   */
  const refresh = (): Promise<string> => {
    refreshing ??= (async () => {
      const response = await send("/auth/refresh", { method: "POST" });
      const body = (await parse(response)) as
        { access_token?: string } | undefined;
      if (!response.ok || !body?.access_token) {
        const hadSession = !!(await options.tokens.get());
        await options.tokens.set(null);
        if (hadSession) options.onSessionExpired?.();
        throw new ApiError(response.status, body);
      }
      await options.tokens.set(body.access_token);
      return body.access_token;
    })().finally(() => {
      refreshing = null;
    });
    return refreshing;
  };

  /** Authenticated request with one refresh-and-retry on 401; throws ApiError unless ok. */
  const authed = async (
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<Response> => {
    let response = await send(path, init, await options.tokens.get());

    if (response.status === 401) {
      let token: string;
      try {
        token = await refresh();
      } catch {
        throw new ApiError(401, await parse(response));
      }
      response = await send(path, init, token);
    }

    if (!response.ok)
      throw new ApiError(response.status, await parse(response));
    return response;
  };

  /** Authenticated JSON request. */
  const request = async <T>(
    path: string,
    init: { method?: string; body?: unknown } = {},
  ): Promise<T> => (await parse(await authed(path, init))) as T;

  type ListPage = {
    data: Array<{ application: unknown }>;
    meta: { hasNext: boolean };
  };

  const listPages = async (
    archived: boolean,
    jobSearch: JobSearchScope,
  ): Promise<Application[]> => {
    const result: Application[] = [];
    const scope = encodeURIComponent(jobSearch);
    for (let page = 1; ; page++) {
      const { data, meta } = await request<ListPage>(
        `/application?include=interviews&archived=${archived}&jobSearch=${scope}&limit=${PAGE_SIZE}&page=${page}`,
      );
      result.push(...data.map((row) => fromApiApplication(row.application)));
      if (!meta?.hasNext) return result;
    }
  };

  return {
    /** Exchanges a Google ID token for an access token (and refresh cookie). */
    async googleSignIn(idToken: string): Promise<string> {
      const response = await send("/auth/google", {
        method: "POST",
        body: { idToken },
      });
      const body = (await parse(response)) as
        { access_token?: string } | undefined;
      if (!response.ok || !body?.access_token) {
        throw new ApiError(response.status, body);
      }
      await options.tokens.set(body.access_token);
      return body.access_token;
    },

    refresh,

    /** Forgets the access token and asks the API to clear the refresh cookie. */
    async logout(): Promise<void> {
      await options.tokens.set(null);
      try {
        await send("/auth/logout", { method: "POST" });
      } catch {
        // Offline: the token is gone locally; the cookie just expires on its own.
      }
    },

    applications: {
      /**
       * The user's applications (active and archived), with interviews: those of
       * the current job search by default, of every search ("all"), or of one.
       */
      async list(
        jobSearch: JobSearchScope = "current",
      ): Promise<Application[]> {
        const [active, archived] = await Promise.all([
          listPages(false, jobSearch),
          listPages(true, jobSearch),
        ]);
        return [...active, ...archived];
      },
      async create(input: ApplicationInput): Promise<Application> {
        return fromApiApplication(
          await request("/application", {
            method: "POST",
            body: toApiInput(input),
          }),
        );
      },
      async update(id: string, input: ApplicationInput): Promise<Application> {
        const { id: _ignored, ...rest } = input;
        void _ignored;
        return fromApiApplication(
          await request(`/application/${id}`, {
            method: "PATCH",
            body: toApiInput(rest),
          }),
        );
      },
      async remove(id: string): Promise<void> {
        await request(`/application/${id}`, { method: "DELETE" });
      },
      /**
       * Asks the API's AI to read a job posting page. Saves nothing.
       * Resolves null when the page isn't a job posting; rejects with
       * ApiError 503 when AI parsing isn't configured on the server.
       */
      async parsePage(page: {
        url: string;
        title: string;
        text: string;
      }): Promise<JobPostingDraft | null> {
        const body = await request<{ result: unknown }>(
          "/application/parse-page",
          {
            method: "POST",
            body: page,
          },
        );
        return toJobPostingDraft(body?.result);
      },

      /**
       * "Add by link": the API downloads the page and returns its snapshot.
       * Throws ApiError 422 with a readable message when the site can't be read
       * (sign-in wall, bot protection, not a web page, ...).
       */
      async fetchPage(url: string): Promise<PageSnapshot> {
        const body = await request<{ snapshot: unknown }>(
          "/application/fetch-page",
          {
            method: "POST",
            body: { url },
          },
        );
        const snapshot = toPageSnapshot(body?.snapshot);
        if (!snapshot)
          throw new ApiError(
            502,
            body,
            "The server returned an unreadable page.",
          );
        return snapshot;
      },
    },

    async deleteAccount(): Promise<void> {
      await request("/users/me", { method: "DELETE" });
    },

    users: {
      /** Saved avatar settings, or null if the user hasn't picked one yet. */
      async getAvatar(): Promise<AvatarSettings | null> {
        const body = await request<{ avatar: AvatarSettings | null }>(
          "/users/me",
        );
        return body?.avatar ?? null;
      },
      async setAvatar(avatar: AvatarSettings): Promise<AvatarSettings> {
        const body = await request<{ avatar: AvatarSettings }>(
          "/users/me/avatar",
          {
            method: "PUT",
            body: {
              source: avatar.source,
              icon: avatar.icon,
              color: avatar.color,
              background: avatar.background,
            },
          },
        );
        return body.avatar;
      },
    },

    /** Tokens for AI agents (MCP). Only a web session can manage them. */
    apiTokens: {
      /** Newest first; never includes the tokens themselves. */
      async list(): Promise<ApiToken[]> {
        const body = await request<unknown[]>("/users/me/tokens");
        return body.map(toApiToken);
      },
      /** The returned `token` is shown to the user once and can't be read again. */
      /** `expiresInDays` null or left out: the token never expires. */
      async create(input: {
        name: string;
        scope: ApiTokenScope;
        expiresInDays?: ApiTokenLifetimeDays | null;
      }): Promise<CreatedApiToken> {
        const body = await request<Record<string, unknown>>(
          "/users/me/tokens",
          {
            method: "POST",
            body: {
              name: input.name,
              scope: input.scope,
              expiresInDays: input.expiresInDays ?? null,
            },
          },
        );
        const token = toApiToken(body);
        if (typeof body.token !== "string") {
          throw new ApiError(
            502,
            body,
            "The server didn't return the new token.",
          );
        }
        return { ...token, token: body.token };
      },
      async revoke(id: string): Promise<void> {
        await request(`/users/me/tokens/${encodeURIComponent(id)}`, {
          method: "DELETE",
        });
      },
    },

    jobSearches: {
      /** The user's searches, newest first; the current one has `endedAt: null`. */
      async list(): Promise<JobSearch[]> {
        const body = await request<unknown[]>("/job-search");
        return body.map(fromApiJobSearch);
      },
      /** Starts a new search; the current one ends, with the optional outcome. */
      async start(
        input: { name?: string; outcome?: JobSearchOutcome } = {},
      ): Promise<JobSearch> {
        return fromApiJobSearch(
          await request("/job-search", {
            method: "POST",
            body: compact(input),
          }),
        );
      },
      /** Renames a search, or sets how it ended. */
      async update(
        id: string,
        input: { name?: string; outcome?: JobSearchOutcome },
      ): Promise<JobSearch> {
        return fromApiJobSearch(
          await request(`/job-search/${id}`, {
            method: "PATCH",
            body: compact(input),
          }),
        );
      },
    },

    /** Sharing a search's radar as a picture and a public link. */
    shares: {
      /** The search's newest working link, or null. */
      async current(jobSearchId: string): Promise<ShareLink | null> {
        const body = await request<{ share: unknown }>(
          `/job-search/${encodeURIComponent(jobSearchId)}/share`,
        );
        return body?.share ? toShareLink(body.share) : null;
      },
      /** Makes the link public (or returns the existing one if nothing changed). */
      async create(
        jobSearchId: string,
        input: ShareOptions,
      ): Promise<ShareLink> {
        return toShareLink(
          await request(
            `/job-search/${encodeURIComponent(jobSearchId)}/share`,
            {
              method: "POST",
              body: compact({
                ...input,
                displayName: input.displayName?.trim() || undefined,
              }),
            },
          ),
        );
      },
      /** Stops every link of the search. */
      async stop(jobSearchId: string): Promise<void> {
        await request(`/job-search/${encodeURIComponent(jobSearchId)}/share`, {
          method: "DELETE",
        });
      },
      /** The picture of the search as it is now (PNG), to preview or download. Shares nothing. */
      async image(
        jobSearchId: string,
        input: ShareOptions & { format: ShareFormat },
      ): Promise<Blob> {
        const query = new URLSearchParams({
          format: input.format,
          theme: input.theme,
        });
        const name = input.displayName?.trim();
        if (name) query.set("displayName", name);
        if (input.showOfferCompany) query.set("showOfferCompany", "true");
        const response = await authed(
          `/job-search/${encodeURIComponent(jobSearchId)}/share/image?${query}`,
        );
        return response.blob();
      },
    },
  };
};

const toShareLink = (raw: unknown): ShareLink => {
  const r = (raw ?? {}) as Raw;
  const url = str(r.url);
  if (!url || !str(r.code))
    throw new ApiError(502, raw, "The server returned an unreadable link.");
  return {
    code: String(r.code),
    url,
    imageUrl: str(r.imageUrl) ?? "",
    createdAt: isoString(r.createdAt),
    text: str(r.text) ?? "",
    theme: r.theme === "dark" ? "dark" : "light",
    displayName: str(r.displayName) ?? null,
    offerCompany: str(r.offerCompany) ?? null,
    reused: r.reused === true,
    upToDate: r.upToDate !== false,
  };
};

const toApiToken = (raw: unknown): ApiToken => {
  const r = (raw ?? {}) as Record<string, unknown>;
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    scope: r.scope === "READ" ? "READ" : "WRITE",
    prefix: String(r.prefix ?? ""),
    createdAt: String(r.createdAt ?? ""),
    lastUsedAt: typeof r.lastUsedAt === "string" ? r.lastUsedAt : null,
    expiresAt: typeof r.expiresAt === "string" ? r.expiresAt : null,
  };
};

export type ApiClient = ReturnType<typeof createApiClient>;

// ---------------------------------------------------------------------------
// Wire format <-> shared model
// ---------------------------------------------------------------------------

type Raw = Record<string, unknown>;

/** Keeps only known values, so a misbehaving server can't put junk in the form. */
const toPageSnapshot = (raw: unknown): PageSnapshot | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Raw;
  const url = str(r.url);
  if (!url) return null;
  const meta = (
    typeof r.meta === "object" && r.meta !== null ? r.meta : {}
  ) as Raw;
  return {
    url,
    canonicalUrl: str(r.canonicalUrl) || undefined,
    title: str(r.title) ?? "",
    meta: compact({
      ogTitle: str(meta.ogTitle),
      siteName: str(meta.siteName),
      description: str(meta.description),
    }),
    jsonLd: Array.isArray(r.jsonLd)
      ? r.jsonLd.filter((v): v is string => typeof v === "string")
      : [],
    text: str(r.text) ?? "",
  };
};

const toJobPostingDraft = (raw: unknown): JobPostingDraft | null => {
  if (typeof raw !== "object" || raw === null) return null;
  const r = raw as Raw;
  const oneOf = <T extends string>(value: unknown, allowed: readonly T[]) =>
    allowed.includes(value as T) ? (value as T) : undefined;
  return compact({
    company: str(r.company)?.trim() || undefined,
    position: str(r.position)?.trim() || undefined,
    workMode: oneOf(r.workMode, WORK_MODES),
    employmentType: oneOf(r.employmentType, EMPLOYMENT_TYPES),
    location: str(r.location)?.trim() || undefined,
    summary: str(r.summary)?.trim() || undefined,
  });
};

const str = (value: unknown): string | undefined =>
  typeof value === "string" ? value : undefined;

const JOB_SEARCH_OUTCOMES = Object.values(JobSearchOutcome) as string[];

export const fromApiJobSearch = (raw: unknown): JobSearch => {
  const r = raw as Raw;
  return {
    id: String(r.id),
    name: str(r.name) ?? "",
    startedAt: isoString(r.startedAt),
    endedAt: r.endedAt == null ? null : isoString(r.endedAt),
    outcome: JOB_SEARCH_OUTCOMES.includes(r.outcome as string)
      ? (r.outcome as JobSearchOutcome)
      : null,
    applicationCount:
      typeof r.applicationCount === "number" ? r.applicationCount : 0,
  };
};

const isoString = (value: unknown): string =>
  typeof value === "string" ? value : new Date(value as string).toISOString();

/** Drops undefined/null values so optional fields stay absent. */
const compact = <T extends object>(value: T): T =>
  Object.fromEntries(
    Object.entries(value).filter(([, v]) => v !== undefined && v !== null),
  ) as T;

export const fromApiInterview = (raw: unknown): Interview => {
  const r = raw as Raw;
  return compact({
    id: String(r.id),
    scheduledAt: isoString(r.scheduledAt),
    notes: str(r.notes),
    name: str(r.name),
    locationLink: str(r.locationLink),
    createdAt: r.createdAt ? isoString(r.createdAt) : undefined,
    updatedAt: r.updatedAt ? isoString(r.updatedAt) : undefined,
  });
};

export const fromApiApplication = (raw: unknown): Application => {
  const r = raw as Raw;
  return compact({
    id: String(r.id),
    name: String(r.name ?? ""),
    position: str(r.position),
    description: str(r.description),
    url: String(r.url ?? ""),
    notes: str(r.notes),
    status: r.status as Application["status"],
    archived: r.archived === true,
    favorite: r.favorite === true,
    createdAt: isoString(r.createdAt),
    updatedAt: isoString(r.updatedAt),
    interviewCount:
      typeof r.interviewCount === "number" ? r.interviewCount : undefined,
    reachedStatus: REACHED_STATUSES.includes(r.reachedStatus as string)
      ? (r.reachedStatus as ReachedStatus)
      : undefined,
    jobSearchId: str(r.jobSearchId),
    interviews: Array.isArray(r.interviews)
      ? r.interviews.map(fromApiInterview)
      : undefined,
  });
};

/** Only the fields the API's DTO declares; client-only extras are dropped. */
const toApiInput = (input: ApplicationInput): Raw =>
  compact({
    id: input.id,
    name: input.name,
    position: input.position,
    description: input.description,
    status: input.status,
    url: input.url,
    notes: input.notes,
    favorite: input.favorite,
    archived: input.archived,
    createdAt: input.createdAt,
    jobSearchId: input.jobSearchId,
    interviews: input.interviews?.map((iv) =>
      compact({
        id: iv.id,
        scheduledAt: iv.scheduledAt,
        notes: iv.notes,
        name: iv.name,
        locationLink: iv.locationLink,
      }),
    ),
  });
