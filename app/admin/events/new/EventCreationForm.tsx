"use client";

import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { PixelPanel } from "@/components/admin/PixelPanel";
import { Button } from "@/components/ui/8bit-button";
import { FIELD_ERROR, Input } from "@/components/ui/8bit-input";
import { Label } from "@/components/ui/8bit-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/8bit-select";
import { Textarea } from "@/components/ui/8bit-textarea";
import { toast } from "@/components/ui/8bit-toast";
import { ImageCropUpload } from "@/components/ui/ImageCropUpload";
import { eventDraftErrors } from "@/lib/event-draft";
import { focusFirstError } from "@/lib/focus-error";
import {
  AUDIENCE_OPTIONS,
  type EventAudience,
  eventTypeLabel,
  eventTypeOptions,
  type FormFieldDef,
} from "@/lib/forms";
import { errorMessage } from "@/lib/utils";
import { FormBuilder } from "../_form/FormBuilder";

interface EventFormState {
  title: string;
  eventType: string;
  description: string;
  eventDate: string;
  location: string;
  audience: string;
  capacity: string;
  registrationDeadline: string;
  bannerUrl: string;
  isPublished: string;
}

const DEFAULTS: EventFormState = {
  title: "",
  eventType: "",
  description: "",
  eventDate: "",
  location: "",
  audience: "public",
  capacity: "",
  registrationDeadline: "",
  bannerUrl: "",
  isPublished: "false",
};

export default function EventCreationForm({
  eventId,
  initial,
}: {
  eventId?: string;
  initial?: Partial<EventFormState> & { formSchema?: FormFieldDef[] };
}) {
  const router = useRouter();
  const [isPending, startTransition] = useTransition();
  const [f, setF] = useState<EventFormState>({ ...DEFAULTS, ...initial });
  const [schema, setSchema] = useState<FormFieldDef[]>(
    initial?.formSchema ?? [],
  );
  const isEdit = !!eventId;
  // Worked out from the form instead of stored, so a message goes away as soon
  // as its field is fixed. Quiet until the first refused save.
  const [tried, setTried] = useState(false);
  const errors = tried ? eventDraftErrors({ ...f, schema }) : {};

  const set = (k: keyof EventFormState, v: string) =>
    setF((prev) => ({ ...prev, [k]: v }));

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    if (Object.keys(eventDraftErrors({ ...f, schema })).length > 0) {
      setTried(true);
      toast.error("Please fix the highlighted fields");
      focusFirstError();
      return;
    }
    startTransition(async () => {
      try {
        const payload = {
          title: f.title,
          eventType: f.eventType,
          description: f.description,
          // Sent as the bare datetime-local string, NOT toISOString(): the
          // server pins zone-less input to UTC and every surface formats in
          // UTC (lib/event-format.ts). Converting here applied the browser's
          // offset on top, so each admin save shifted the event (IST: -5:30).
          eventDate: f.eventDate,
          location: f.location,
          audience: f.audience,
          capacity: f.capacity ? Number(f.capacity) : null,
          registrationDeadline: f.registrationDeadline || null,
          bannerUrl: f.bannerUrl || null,
          formSchema: schema,
          isPublished: f.isPublished === "true",
        };
        const res = await fetch(
          isEdit ? `/api/events/${eventId}` : "/api/events",
          {
            method: isEdit ? "PATCH" : "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(payload),
          },
        );
        if (!res.ok) throw new Error(await errorMessage(res));
        toast.success(isEdit ? "Event updated" : "Event created");
        router.push("/admin/events");
        router.refresh();
      } catch (err) {
        toast.error(
          err instanceof Error ? err.message : "Failed to save event",
        );
      }
    });
  };

  return (
    <form
      onSubmit={submit}
      noValidate
      className="flex max-w-6xl flex-col gap-8"
    >
      <PixelPanel title="01 · DETAILS">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-2 [&>div]:min-w-0">
          <div
            data-invalid={!!errors.title}
            className="grid scroll-mt-28 content-start gap-2"
          >
            <Label htmlFor="ecf-title">
              EVENT TITLE <span className="text-brand-light">*</span>
            </Label>
            <Input
              id="ecf-title"
              value={f.title}
              placeholder="Enter title…"
              aria-invalid={!!errors.title}
              onChange={(e) => set("title", e.target.value)}
              disabled={isPending}
            />
            {errors.title && <p className={FIELD_ERROR}>{errors.title}</p>}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ecf-type">TYPE</Label>
            <Select
              value={f.eventType}
              onValueChange={(v) => set("eventType", v)}
              disabled={isPending}
            >
              <SelectTrigger id="ecf-type">
                <SelectValue placeholder="SELECT" />
              </SelectTrigger>
              <SelectContent className="z-[200] dark">
                {/* Includes the event's own stored type when it predates the
                    canonical list, so editing never silently rewrites it. */}
                {eventTypeOptions(f.eventType).map((t) => (
                  <SelectItem key={t} value={t}>
                    {eventTypeLabel(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div
            data-invalid={!!errors.eventDate}
            className="grid scroll-mt-28 content-start gap-2"
          >
            <Label htmlFor="ecf-date">
              DATE &amp; TIME <span className="text-brand-light">*</span>
            </Label>
            <Input
              id="ecf-date"
              type="datetime-local"
              style={{ colorScheme: "dark" }}
              value={f.eventDate}
              aria-invalid={!!errors.eventDate}
              onChange={(e) => set("eventDate", e.target.value)}
              disabled={isPending}
            />
            {errors.eventDate && (
              <p className={FIELD_ERROR}>{errors.eventDate}</p>
            )}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="ecf-location">LOCATION</Label>
            <Input
              id="ecf-location"
              value={f.location}
              placeholder="Room or URL…"
              onChange={(e) => set("location", e.target.value)}
              disabled={isPending}
            />
          </div>
        </div>
        <div className="mt-4 grid gap-2">
          <Label htmlFor="ecf-description">DESCRIPTION</Label>
          <Textarea
            id="ecf-description"
            value={f.description}
            placeholder="What is this event about?"
            rows={5}
            onChange={(e) => set("description", e.target.value)}
            disabled={isPending}
          />
        </div>
      </PixelPanel>

      <PixelPanel title="02 · AUDIENCE & CAPACITY">
        <div className="grid grid-cols-1 gap-5 md:grid-cols-3 [&>div]:min-w-0">
          <div className="grid gap-2">
            <Label htmlFor="ecf-audience">WHO CAN REGISTER</Label>
            <Select
              value={f.audience}
              onValueChange={(v) => set("audience", v)}
              disabled={isPending}
            >
              <SelectTrigger id="ecf-audience">
                <SelectValue placeholder="SELECT" />
              </SelectTrigger>
              <SelectContent className="z-[200] dark">
                {AUDIENCE_OPTIONS.map((a) => (
                  <SelectItem key={a.value} value={a.value}>
                    {a.label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div
            data-invalid={!!errors.capacity}
            className="grid scroll-mt-28 content-start gap-2"
          >
            <Label htmlFor="ecf-capacity">CAPACITY (INF IF BLANK)</Label>
            <Input
              id="ecf-capacity"
              type="number"
              min={1}
              value={f.capacity}
              placeholder="Unlimited"
              aria-invalid={!!errors.capacity}
              onChange={(e) => set("capacity", e.target.value)}
              disabled={isPending}
            />
            {errors.capacity && (
              <p className={FIELD_ERROR}>{errors.capacity}</p>
            )}
          </div>
          <div
            data-invalid={!!errors.registrationDeadline}
            className="grid scroll-mt-28 content-start gap-2"
          >
            <Label htmlFor="ecf-deadline">REG. DEADLINE</Label>
            <Input
              id="ecf-deadline"
              type="datetime-local"
              style={{ colorScheme: "dark" }}
              value={f.registrationDeadline}
              aria-invalid={!!errors.registrationDeadline}
              onChange={(e) => set("registrationDeadline", e.target.value)}
              disabled={isPending}
            />
            {errors.registrationDeadline && (
              <p className={FIELD_ERROR}>{errors.registrationDeadline}</p>
            )}
          </div>
        </div>
      </PixelPanel>

      <PixelPanel title="03 · BANNER">
        <Label className="mb-2 block">BANNER IMAGE (16:9)</Label>
        <ImageCropUpload
          aspect={16 / 9}
          kind="event"
          value={f.bannerUrl}
          onChange={(url) => set("bannerUrl", url)}
        />
      </PixelPanel>

      <PixelPanel title="04 · REGISTRATION FORM">
        <FormBuilder
          value={schema}
          onChange={setSchema}
          audience={f.audience as EventAudience}
          showErrors={tried}
        />
      </PixelPanel>

      <PixelPanel title="05 · DEPLOYMENT">
        <div className="grid gap-2">
          <Label htmlFor="ecf-state">INITIAL STATE</Label>
          <Select
            value={f.isPublished}
            onValueChange={(v) => set("isPublished", v)}
            disabled={isPending}
          >
            <SelectTrigger id="ecf-state">
              <SelectValue />
            </SelectTrigger>
            <SelectContent className="z-[200] dark">
              <SelectItem value="false">SAVE AS DRAFT (OFFLINE)</SelectItem>
              <SelectItem value="true">PUBLISH IMMEDIATELY (LIVE)</SelectItem>
            </SelectContent>
          </Select>
        </div>
      </PixelPanel>

      <Button type="submit" disabled={isPending} className="w-fit text-[10px]">
        {isPending
          ? isEdit
            ? "SAVING…"
            : "CREATING…"
          : isEdit
            ? "SAVE CHANGES"
            : "CREATE EVENT"}
      </Button>
    </form>
  );
}
