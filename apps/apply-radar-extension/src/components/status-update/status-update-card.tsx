import { useMemo, useState } from "react";
import { ArrowRight, ChevronDown, Plus } from "lucide-react";
import {
  APPLICATION_STATUSES,
  STATUS_FOR_KIND,
  getStatusLabel,
  localDateTimeToIso,
  matchApplications,
  type Application,
  type ApplicationStatus,
  type MessageSnapshot,
  type StatusUpdateRead,
  type UpdateKind,
} from "@apply-radar/shared";
import {
  ApplicationForm,
  Button,
  Checkbox,
  Dialog,
  DialogContent,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  Field,
  Input,
  STATUS_PILL,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectRoot,
  SelectSeparator,
  SelectTrigger,
  fieldClasses,
  type UpdateApplication,
} from "@apply-radar/ui";

const TITLES: Record<UpdateKind, string> = {
  rejected: "Looks like a rejection",
  interview: "Looks like an interview invite",
  offer: "Looks like an offer",
  received: "Just a confirmation",
  other: "No status news found",
};

const label = (app: Application) =>
  `${app.name}${app.position ? ` · ${app.position}` : ""}${app.archived ? " (archived)" : ""}`;

const Pill = ({ status }: { status: ApplicationStatus }) => (
  <span className={`rounded-full px-2.5 py-1 text-xs font-semibold ring-1 ${STATUS_PILL[status]}`}>
    {getStatusLabel(status)}
  </span>
);

const triggerClass = `h-10 w-full px-3.5 text-left text-sm cursor-pointer ${fieldClasses()}`;

/**
 * Review card for "Update application status": what the message says, the
 * application it's about (best guesses first, any other can be picked) and
 * the new status, plus the interview for an invite. Saves only on "Update".
 */
export const StatusUpdateCard = ({
  read,
  snapshot,
  applications,
  onUpdate,
  onCreate,
  onClose,
}: {
  read: StatusUpdateRead;
  snapshot: MessageSnapshot;
  applications: readonly Application[];
  onUpdate: UpdateApplication;
  onCreate: (app: Application) => Promise<boolean>;
  onClose: () => void;
}) => {
  const { update, notice } = read;
  const detectedStatus = STATUS_FOR_KIND[update.kind];

  // Matched against the live list: it may still be loading when the panel
  // opens from the context menu, or change while the card is open.
  const matches = useMemo(
    () =>
      matchApplications(applications, {
        company: update.company,
        position: update.position,
        sender: snapshot.sender,
        subject: snapshot.subject,
        text: snapshot.text,
      }),
    [applications, update, snapshot],
  );
  // The best match until the user picks one.
  const [pickedId, setPickedId] = useState<string | null>(null);
  const appId = pickedId ?? matches[0]?.application.id ?? "";
  const app = applications.find((a) => a.id === appId);
  const [status, setStatus] = useState<ApplicationStatus | null>(detectedStatus);
  const nextStatus = status ?? app?.status ?? null;

  const interview = update.interview;
  const [addInterview, setAddInterview] = useState(!!(interview?.date && interview?.time));
  const [date, setDate] = useState(interview?.date ?? "");
  const [time, setTime] = useState(interview?.time ?? "");
  const [name, setName] = useState(interview?.name ?? "");
  const [link, setLink] = useState(interview?.link ?? "");
  const scheduledAt = localDateTimeToIso(date, time);
  const withInterview = nextStatus === "INTERVIEW" && addInterview;

  const [saving, setSaving] = useState(false);
  const [failed, setFailed] = useState(false);
  const [addingNew, setAddingNew] = useState(false);

  // Best guesses first, then the rest (active before archived, by name).
  const others = useMemo(() => {
    const matched = new Set(matches.map((m) => m.application.id));
    return applications
      .filter((a) => !matched.has(a.id))
      .sort((a, b) => Number(a.archived) - Number(b.archived) || a.name.localeCompare(b.name));
  }, [applications, matches]);

  const changes = !!app && (nextStatus !== app.status || withInterview);
  const canSave = changes && (!withInterview || !!scheduledAt) && !saving;

  const save = async () => {
    if (!app || !nextStatus) return;
    setSaving(true);
    setFailed(false);
    const saved = await onUpdate(app.id, (prev) => ({
      ...prev,
      status: nextStatus,
      // The API replaces the whole list it's sent: start from the current one.
      interviews:
        withInterview && scheduledAt
          ? [
              ...(prev.interviews ?? []),
              {
                id: crypto.randomUUID(),
                scheduledAt,
                name: name.trim() || undefined,
                locationLink: link.trim() || undefined,
              },
            ]
          : prev.interviews,
    }));
    setSaving(false);
    if (saved) onClose();
    else setFailed(true);
  };

  if (addingNew) {
    return (
      <ApplicationForm
        externalOpen
        draft={{ name: update.company ?? "", position: update.position ?? "" }}
        notice={
          nextStatus && nextStatus !== "PENDING"
            ? `Saved as “${getStatusLabel(nextStatus)}”.${withInterview ? " Add the interview from the list afterwards." : ""}`
            : undefined
        }
        onSave={(created) => onCreate({ ...created, status: nextStatus ?? created.status })}
        onCancel={onClose}
      />
    );
  }

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogContent>
        <DialogHeader>
          <DialogTitle className="text-lg font-semibold">{TITLES[update.kind]}</DialogTitle>
        </DialogHeader>

        <div className="mb-1 rounded-xl border border-teal-500/25 bg-teal-500/5 px-3.5 py-2.5 text-left text-xs text-gray-600 dark:text-slate-300">
          {notice}
        </div>

        {(update.quote || snapshot.sender) && (
          <figure className="pb-1 text-left">
            {update.quote && (
              <blockquote className="border-l-2 border-teal-500/40 pl-3 text-sm italic text-gray-700 dark:text-slate-300">
                “{update.quote}”
              </blockquote>
            )}
            {snapshot.sender && (
              <figcaption className="mt-1.5 truncate pl-3 text-xs text-gray-500 dark:text-slate-400">
                From {snapshot.sender.name || snapshot.sender.email}
                {snapshot.subject ? ` · ${snapshot.subject}` : ""}
              </figcaption>
            )}
          </figure>
        )}

        <div className="grid w-full grid-cols-1 gap-3 text-left">
          <Field
            label="Application"
            hint={
              matches.length === 0 && (
                <span className="text-xs text-gray-500 dark:text-slate-400">
                  Couldn't tell which application this is about. Pick one, or add it as new.
                </span>
              )
            }
          >
            <SelectRoot value={appId} onValueChange={setPickedId}>
              <SelectTrigger aria-label="Application" className={triggerClass}>
                <span className={`w-full truncate ${app ? "" : "text-gray-400 dark:text-white/30"}`}>
                  {app ? label(app) : "Choose an application"}
                </span>
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0 opacity-60" />
              </SelectTrigger>
              <SelectContent className="max-h-[min(18rem,var(--radix-select-content-available-height))] overflow-y-auto">
                {matches.length > 0 && (
                  <SelectGroup>
                    <SelectLabel className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">
                      Likely
                    </SelectLabel>
                    {matches.map(({ application }) => (
                      <SelectItem key={application.id} value={application.id}>
                        {label(application)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
                {matches.length > 0 && others.length > 0 && (
                  <SelectSeparator className="my-1 h-px bg-black/10 dark:bg-white/10" />
                )}
                {others.length > 0 && (
                  <SelectGroup>
                    {matches.length > 0 && (
                      <SelectLabel className="px-2.5 pb-1 pt-1.5 text-[11px] font-semibold uppercase tracking-wide text-gray-400 dark:text-slate-500">
                        Other applications
                      </SelectLabel>
                    )}
                    {others.map((other) => (
                      <SelectItem key={other.id} value={other.id}>
                        {label(other)}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                )}
              </SelectContent>
            </SelectRoot>
          </Field>

          <Field label="New status">
            <SelectRoot
              value={nextStatus ?? ""}
              onValueChange={(value) => setStatus(value as ApplicationStatus)}
            >
              <SelectTrigger aria-label="New status" className={triggerClass}>
                <span className={`w-full truncate ${nextStatus ? "" : "text-gray-400 dark:text-white/30"}`}>
                  {nextStatus ? getStatusLabel(nextStatus) : "Choose a status"}
                </span>
                <ChevronDown aria-hidden className="h-4 w-4 shrink-0 opacity-60" />
              </SelectTrigger>
              <SelectContent>
                {APPLICATION_STATUSES.map((s) => (
                  <SelectItem key={s} value={s}>
                    {getStatusLabel(s)}
                  </SelectItem>
                ))}
              </SelectContent>
            </SelectRoot>
          </Field>

          {app && nextStatus && nextStatus !== app.status && (
            <div className="flex items-center gap-2" aria-label="Status change">
              <Pill status={app.status} />
              <ArrowRight className="h-4 w-4 text-gray-400" aria-hidden />
              <Pill status={nextStatus} />
            </div>
          )}

          {nextStatus === "INTERVIEW" && (
            <div className="rounded-xl border border-black/5 p-3 dark:border-white/10">
              <label className="flex cursor-pointer items-center gap-2 text-sm font-medium text-gray-800 dark:text-slate-200">
                <Checkbox
                  checked={addInterview}
                  onCheckedChange={(checked) => setAddInterview(checked === true)}
                  ariaLabel="Add the interview"
                />
                Add the interview
              </label>
              {addInterview && (
                <div className="mt-3 grid grid-cols-2 gap-3">
                  <Field label="Date">
                    <Input type="date" aria-label="Interview date" value={date} onChange={(e) => setDate(e.target.value)} className="font-roboto" />
                  </Field>
                  <Field label="Time">
                    <Input type="time" aria-label="Interview time" value={time} onChange={(e) => setTime(e.target.value)} className="font-roboto" />
                  </Field>
                  <Field label="Name (optional)" className="col-span-2">
                    <Input aria-label="Interview name" placeholder="e.g. Technical interview" value={name} onChange={(e) => setName(e.target.value)} />
                  </Field>
                  <Field label="Link (optional)" className="col-span-2">
                    <Input type="url" aria-label="Interview link" placeholder="https://meet.google.com/…" value={link} onChange={(e) => setLink(e.target.value)} />
                  </Field>
                </div>
              )}
            </div>
          )}
        </div>

        {failed && (
          <p role="alert" className="text-left text-sm text-red-600 dark:text-red-400">
            Couldn't save. Try again.
          </p>
        )}

        <DialogFooter>
          <div className="flex w-full flex-row items-center justify-between gap-2 pt-1">
            <Button variant="ghost" size="sm" onClick={() => setAddingNew(true)}>
              <Plus className="h-4 w-4" />
              Add as new
            </Button>
            <div className="flex gap-2">
              <Button variant="secondary" size="md" onClick={onClose}>
                Cancel
              </Button>
              <Button variant="primary" size="md" disabled={!canSave} onClick={() => void save()}>
                {saving ? "Saving…" : "Update"}
              </Button>
            </div>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
};
