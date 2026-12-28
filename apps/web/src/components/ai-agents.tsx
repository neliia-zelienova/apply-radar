import { useState, type FormEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { Bot, Check, ChevronDown, Copy, KeyRound, Loader2, Trash2 } from "lucide-react";
import {
  ApiError,
  API_TOKEN_LIFETIMES_DAYS,
  ApiTokenScope,
  formatDaysAgo,
  isApiTokenExpired,
  type ApiToken,
  type ApiTokenLifetimeDays,
  type CreatedApiToken,
} from "@apply-radar/shared";
import {
  Button,
  buttonClasses,
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
  Field,
  fieldClasses,
  Input,
  SelectContent,
  SelectItem,
  SelectRoot,
  SelectTrigger,
} from "@apply-radar/ui";
import { claudeCodeCommand, mcpUrl, type useApiTokens } from "../hooks/use-api-tokens";

type Tokens = ReturnType<typeof useApiTokens>;

/**
 * Icon button after "Add application" in the dashboard toolbar, behind a thin
 * separator: only while the user has no tokens (after that, the account menu's
 * "AI agents" opens the list). Not on phones: connecting an agent takes a
 * terminal on a computer, and the toolbar keeps its single row there.
 */
export const ConnectAgentButton = ({
  tokens,
  onClick,
}: {
  tokens: ApiToken[] | null;
  onClick: () => void;
}) => {
  if (!tokens || tokens.length > 0) return null;
  return (
    <>
      <span aria-hidden className="h-5 w-px bg-black/10 max-sm:hidden dark:bg-white/15" />
      <button
        type="button"
        onClick={onClick}
        aria-label="Connect an AI agent"
        title="Connect an AI agent"
        className={buttonClasses({ variant: "outline", size: "sm", className: "w-9 px-0! max-sm:hidden" })}
      >
        <Bot className="h-4 w-4" />
      </button>
    </>
  );
};

const CopyButton = ({ text, label }: { text: string; label: string }) => {
  const [copied, setCopied] = useState(false);
  return (
    <button
      type="button"
      aria-label={label}
      title={label}
      onClick={() => {
        void navigator.clipboard.writeText(text).then(() => {
          setCopied(true);
          setTimeout(() => setCopied(false), 1500);
        });
      }}
      className="header-icon-button h-8 w-8 shrink-0"
    >
      {copied ? (
        <Check className="h-4 w-4 text-teal-600 dark:text-teal-300" />
      ) : (
        <Copy className="h-4 w-4" />
      )}
    </button>
  );
};

/** A line of code to copy (command, URL, token). */
const CodeLine = ({ children, copyLabel }: { children: string; copyLabel: string }) => (
  <div className="flex items-start gap-2 rounded-xl border border-black/10 bg-gray-50 p-2 pl-3 dark:border-white/10 dark:bg-white/5">
    <code className="min-w-0 flex-1 break-all py-1.5 font-mono text-xs text-gray-800 dark:text-slate-200">
      {children}
    </code>
    <CopyButton text={children} label={copyLabel} />
  </div>
);

const SCOPES: { value: ApiTokenScope; label: string; hint: string }[] = [
  { value: ApiTokenScope.WRITE, label: "Read and write", hint: "Adds and changes applications. Never deletes." },
  { value: ApiTokenScope.READ, label: "Read only", hint: "Can look, can't change anything." },
];
const scopeLabel = (scope: ApiTokenScope) => SCOPES.find((s) => s.value === scope)?.label ?? scope;

type Lifetime = ApiTokenLifetimeDays | null;
const lifetimeLabel = (days: Lifetime) =>
  days === null ? "No expiry" : days === 365 ? "1 year" : `${days} days`;
const LIFETIMES: Lifetime[] = [...API_TOKEN_LIFETIMES_DAYS, null];
const DEFAULT_LIFETIME: Lifetime = 90;

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });

/** "expires 23 Mar 2027", "expired", or "no expiry". */
const expiry = (token: Pick<ApiToken, "expiresAt">) =>
  token.expiresAt === null
    ? "no expiry"
    : isApiTokenExpired(token)
      ? "expired"
      : `expires ${formatDate(token.expiresAt)}`;

const Section = ({ title, children }: { title: string; children: ReactNode }) => (
  <section className="mt-5">
    <h3 className="mb-2 text-sm font-semibold text-gray-800 dark:text-slate-100">{title}</h3>
    {children}
  </section>
);

/** The token just created: shown once, with the Claude Code command. */
const NewToken = ({ created, onDone }: { created: CreatedApiToken; onDone: () => void }) => (
  <div className="rounded-2xl border border-teal-600/30 bg-teal-500/5 p-4 dark:border-teal-300/25">
    <p className="flex items-center gap-2 text-sm font-semibold text-teal-800 dark:text-teal-200">
      <KeyRound className="h-4 w-4" />
      Copy it now: you won't see this token again.
    </p>
    <p className="mt-1 text-xs text-gray-600 dark:text-slate-400">
      {created.expiresAt
        ? `It stops working on ${formatDate(created.expiresAt)}. Create a new one then.`
        : "It doesn't expire. Revoke it when you no longer use it."}
    </p>
    <p className="mt-3 text-sm text-gray-700 dark:text-slate-300">
      <span className="font-medium">Claude Code:</span> run this in a terminal.
    </p>
    <div className="mt-1.5">
      <CodeLine copyLabel="Copy the Claude Code command">{claudeCodeCommand(created.token)}</CodeLine>
    </div>
    <p className="mt-2 text-xs text-gray-600 dark:text-slate-400">
      Replacing an older token? Run{" "}
      <code className="font-mono">claude mcp remove --scope user blipfer</code> first: Claude
      Code won't add a server named blipfer twice.
    </p>
    <p className="mt-2 text-sm text-gray-600 dark:text-slate-400">
      Then start Claude Code and ask: “What's waiting for a reply in Blipfer?”
    </p>
    <p className="mt-3 text-sm text-gray-700 dark:text-slate-300">
      <span className="font-medium">Other MCP clients:</span> the server URL, and the token for the{" "}
      <code className="font-mono text-xs">Authorization: Bearer</code> header.
    </p>
    <div className="mt-1.5 flex flex-col gap-1.5">
      <CodeLine copyLabel="Copy the server URL">{mcpUrl()}</CodeLine>
      <CodeLine copyLabel="Copy the token">{created.token}</CodeLine>
    </div>
    <div className="mt-4 flex justify-end">
      <Button size="sm" onClick={onDone}>
        Done
      </Button>
    </div>
  </div>
);

const CreateToken = ({
  onCreate,
}: {
  onCreate: (input: {
    name: string;
    scope: ApiTokenScope;
    expiresInDays: Lifetime;
  }) => Promise<unknown>;
}) => {
  const [name, setName] = useState("Claude Code");
  const [scope, setScope] = useState<ApiTokenScope>(ApiTokenScope.WRITE);
  const [lifetime, setLifetime] = useState<Lifetime>(DEFAULT_LIFETIME);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    if (!name.trim()) {
      setError("Give the token a name, e.g. Claude Code on my laptop.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await onCreate({ name: name.trim(), scope, expiresInDays: lifetime });
    } catch (e) {
      setError(
        e instanceof ApiError && e.status === 400
          ? e.message
          : "Couldn't create the token. Check your connection and try again.",
      );
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={(event) => void submit(event)} noValidate>
      <div className="grid gap-3 sm:grid-cols-[1fr_9.5rem]">
        <Field label="Name">
          <Input
            aria-label="Token name"
            placeholder="e.g. Claude Code on my laptop"
            maxLength={60}
            value={name}
            disabled={busy}
            onChange={(event) => setName(event.target.value)}
          />
        </Field>
        <Field label="Expires after">
          <SelectRoot
            value={String(lifetime ?? "never")}
            disabled={busy}
            onValueChange={(value) =>
              setLifetime(value === "never" ? null : (Number(value) as ApiTokenLifetimeDays))
            }
          >
            {/* Same look and height as the input next to it. */}
            <SelectTrigger
              aria-label="Expires after"
              className={`h-10 w-full cursor-pointer px-3.5 text-left ${fieldClasses()}`}
            >
              <span className="w-full truncate">{lifetimeLabel(lifetime)}</span>
              <ChevronDown aria-hidden className="h-4 w-4 shrink-0 opacity-60" />
            </SelectTrigger>
            <SelectContent>
              {LIFETIMES.map((days) => (
                <SelectItem key={String(days)} value={String(days ?? "never")}>
                  {lifetimeLabel(days)}
                </SelectItem>
              ))}
            </SelectContent>
          </SelectRoot>
        </Field>
      </div>
      <fieldset className="mt-3">
        <legend className="mb-1.5 text-sm font-medium text-gray-700 dark:text-slate-300">Access</legend>
        <div className="grid gap-2 sm:grid-cols-2">
          {SCOPES.map((option) => {
            const active = scope === option.value;
            return (
              <button
                key={option.value}
                type="button"
                aria-pressed={active}
                disabled={busy}
                onClick={() => setScope(option.value)}
                className={`cursor-pointer rounded-xl border p-3 text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-500/40 ${
                  active
                    ? "border-teal-600 bg-teal-500/10 dark:border-teal-400"
                    : "border-gray-200 hover:border-teal-500/50 dark:border-white/15"
                }`}
              >
                <span className="block text-sm font-medium text-gray-900 dark:text-slate-100">{option.label}</span>
                <span className="block text-xs text-gray-500 dark:text-slate-400">{option.hint}</span>
              </button>
            );
          })}
        </div>
      </fieldset>
      {error && (
        <p
          role="alert"
          className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 p-3 text-sm text-red-700 dark:text-red-200"
        >
          {error}
        </p>
      )}
      <div className="mt-4 flex justify-end">
        <Button type="submit" size="sm" disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <KeyRound className="h-4 w-4" />}
          Create token
        </Button>
      </div>
    </form>
  );
};

const lastUsed = (token: ApiToken) =>
  token.lastUsedAt ? `last used ${formatDaysAgo(token.lastUsedAt).toLowerCase()}` : "never used";

const TokenRow = ({ token, onRevoke }: { token: ApiToken; onRevoke: Tokens["revoke"] }) => {
  const expired = isApiTokenExpired(token);
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const revoke = async () => {
    setBusy(true);
    setError(null);
    try {
      await onRevoke(token.id);
    } catch {
      setError("Couldn't revoke it. Try again.");
      setBusy(false);
    }
  };

  return (
    <li className="rounded-xl border border-black/10 p-3 dark:border-white/10">
      <div className="flex items-start gap-3">
        <div className="min-w-0 flex-1">
          <p className="flex flex-wrap items-center gap-2">
            <span className="truncate text-sm font-medium text-gray-900 dark:text-slate-100">{token.name}</span>
            {expired ? (
              <span className="rounded-full bg-red-500/10 px-2 py-0.5 text-xs text-red-700 dark:text-red-300">
                Expired
              </span>
            ) : (
              <span className="rounded-full bg-teal-500/10 px-2 py-0.5 text-xs text-teal-800 dark:text-teal-200">
                {scopeLabel(token.scope)}
              </span>
            )}
          </p>
          <p className="mt-0.5 text-xs text-gray-500 dark:text-slate-400">
            <code className="font-mono">{token.prefix}…</code> · created{" "}
            {formatDaysAgo(token.createdAt).toLowerCase()} · {lastUsed(token)}
            {expired ? "" : ` · ${expiry(token)}`}
          </p>
        </div>
        {confirming ? (
          <div className="flex shrink-0 items-center gap-1.5">
            <Button variant="secondary" size="sm" disabled={busy} onClick={() => setConfirming(false)}>
              Keep
            </Button>
            <Button variant="danger" size="sm" disabled={busy} onClick={() => void revoke()}>
              {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : "Revoke"}
            </Button>
          </div>
        ) : (
          <Button
            variant="secondary"
            size="sm"
            aria-label={`Revoke ${token.name}`}
            onClick={() => setConfirming(true)}
          >
            <Trash2 className="h-4 w-4" />
            Revoke
          </Button>
        )}
      </div>
      {confirming && !error && (
        <p className="mt-2 text-xs text-gray-600 dark:text-slate-400">
          Agents using this token stop working right away.
        </p>
      )}
      {error && <p className="mt-2 text-xs text-red-600 dark:text-red-300">{error}</p>}
    </li>
  );
};

/** Account menu → "AI agents": create tokens for MCP clients and see or revoke them. */
export const AiAgentsDialog = ({
  open,
  onOpenChange,
  tokens,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  tokens: Tokens;
}) => {
  // The token just created, shown once; cleared when the dialog closes.
  const [created, setCreated] = useState<CreatedApiToken | null>(null);
  const list = tokens.tokens ?? [];

  return (
    <Dialog
      open={open}
      onOpenChange={(next) => {
        if (!next) setCreated(null);
        onOpenChange(next);
      }}
    >
      <DialogContent className="max-w-xl">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <Bot className="h-5 w-5 text-teal-600 dark:text-teal-300" />
            AI agents
          </DialogTitle>
          <DialogDescription>
            Let Claude Code or another MCP client work with your applications: ask what's waiting
            for a reply, add a job from a link, log an interview. It signs in with a token you
            create here.
            {/* Not while a new token is shown: leaving the page would lose it. */}
            {!created && (
              <>
                {" "}
                <Link
                  to="/ai-agents"
                  className="text-teal-700 underline underline-offset-2 dark:text-teal-300"
                  onClick={() => onOpenChange(false)}
                >
                  How it works
                </Link>
              </>
            )}
          </DialogDescription>
        </DialogHeader>

        {created ? (
          <NewToken created={created} onDone={() => setCreated(null)} />
        ) : (
          <Section title="New token">
            <CreateToken onCreate={async (input) => setCreated(await tokens.create(input))} />
          </Section>
        )}

        <Section title="Your tokens">
          {tokens.error && !tokens.tokens ? (
            <p className="text-sm text-red-600 dark:text-red-300">
              Couldn't load your tokens.{" "}
              <button type="button" className="underline" onClick={() => void tokens.reload()}>
                Try again
              </button>
            </p>
          ) : list.length === 0 ? (
            <p className="text-sm text-gray-500 dark:text-slate-400">No tokens yet.</p>
          ) : (
            <ul className="flex flex-col gap-2">
              {list.map((token) => (
                <TokenRow key={token.id} token={token} onRevoke={tokens.revoke} />
              ))}
            </ul>
          )}
        </Section>
      </DialogContent>
    </Dialog>
  );
};
