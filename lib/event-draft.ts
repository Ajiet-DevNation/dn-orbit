import type { FormFieldDef } from "./forms";

export interface EventDraft {
  title: string;
  /** Zone-less `datetime-local` strings: one fixed format, so they compare
   *  correctly as text. */
  eventDate: string;
  registrationDeadline: string;
  capacity: string;
  schema: FormFieldDef[];
}

export type EventDraftErrors = Partial<
  Record<keyof Omit<EventDraft, "schema"> | "questions", string>
>;

/** What stops an event from being saved, by field. Shared by the admin form
 *  and the home page's NEW EVENT popup. */
export function eventDraftErrors(d: EventDraft): EventDraftErrors {
  const errors: EventDraftErrors = {};
  if (!d.title.trim()) errors.title = "Add a title";
  if (!d.eventDate) errors.eventDate = "Pick a date and time";
  if (
    d.capacity &&
    (!Number.isInteger(Number(d.capacity)) || Number(d.capacity) < 1)
  )
    errors.capacity = "Enter a whole number, 1 or more";
  if (
    d.registrationDeadline &&
    d.eventDate &&
    d.registrationDeadline > d.eventDate
  )
    errors.registrationDeadline = "The deadline can't be after the event";
  // A blank label becomes a confusing question on the sign-up page.
  if (d.schema.some((q) => !q.label.trim()))
    errors.questions = "Every question needs a label";
  return errors;
}
