import { Loader2 } from "lucide-react";
import { BannerAction, StatusBanner, useApplicationContext } from "@apply-radar/ui";
import type { useStatusUpdate } from "../../hooks/use-status-update";
import { StatusUpdateCard } from "./status-update-card";

/**
 * The context menu's "Update application status" in the panel: a banner while
 * the message is read (or when it can't be), then the review card.
 */
export const StatusUpdateFlow = ({
  statusUpdate,
}: {
  statusUpdate: ReturnType<typeof useStatusUpdate>;
}) => {
  const { allApplications = [], updateApplication, createApplication } = useApplicationContext();
  const { state, reset } = statusUpdate;

  switch (state.status) {
    case "reading":
      return (
        <StatusBanner className="basis-full">
          <span className="inline-flex items-center gap-2">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            Reading the message…
          </span>
        </StatusBanner>
      );
    case "error":
      return (
        <StatusBanner
          tone="error"
          className="basis-full"
          actions={<BannerAction onClick={reset}>Dismiss</BannerAction>}
        >
          {state.message}
        </StatusBanner>
      );
    case "ready":
      return (
        <StatusUpdateCard
          // A new card per message, so it starts from that message's values.
          key={state.id}
          read={state.read}
          snapshot={state.snapshot}
          applications={allApplications}
          onUpdate={updateApplication}
          onCreate={async (app) => {
            const saved = await createApplication(app);
            if (saved) reset();
            return saved;
          }}
          onClose={reset}
        />
      );
    default:
      return null;
  }
};
