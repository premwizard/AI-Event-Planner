"use client";

import { useRouter } from "next/navigation";
import { PageHeading } from "@/components/page-heading";
import { TextLink } from "@/components/text-link";
import { PAST_EVENTS_PATH, useAddPastEvent } from "./past-event-api";
import { PastEventForm } from "./past-event-form";

export function AddPastEvent() {
  const router = useRouter();
  const add = useAddPastEvent();
  return (
    <>
      <PageHeading>Add a past event</PageHeading>
      <PastEventForm
        submitLabel="Add past event"
        // Stays busy until the list opens, so a second press cannot add it twice.
        busy={(add.isPending || add.isSuccess) && "Saving"}
        error={add.error}
        onSubmit={(body) => add.mutate(body, { onSuccess: () => router.push(PAST_EVENTS_PATH) })}
        otherAction={<TextLink href={PAST_EVENTS_PATH} look="plain">Cancel</TextLink>}
      />
    </>
  );
}
