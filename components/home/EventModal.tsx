"use client";

import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { useState } from "react";
import { FormBuilder } from "@/app/admin/events/_form/FormBuilder";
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
import { PixelCheckbox } from "@/components/ui/PixelCheckbox";
import { PixelModal } from "@/components/ui/PixelModal";
import { eventDraftErrors } from "@/lib/event-draft";
import { focusFirstError } from "@/lib/focus-error";
import {
  AUDIENCE_OPTIONS,
  EVENT_TYPES,
  type EventAudience,
  eventTypeLabel,
  type FormFieldDef,
} from "@/lib/forms";

interface EventModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  isAdmin: boolean;
}

// ── Section divider — numbered pixel heading, mirroring the admin event-builder
// panels so the modal reads as the same "create event" surface. ──
function SectionHeading({ children }: { children: ReactNode }) {
  return (
    <h3 className="retro mt-2 border-b-2 border-white/10 pb-2 text-[10px] tracking-widest text-brand-light">
      {children}
    </h3>
  );
}

export function EventModal({ open, onOpenChange, isAdmin }: EventModalProps) {
  const router = useRouter();

  const [title, setTitle] = useState("");
  const [eventType, setEventType] = useState("");
  const [eventDate, setEventDate] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [bannerUrl, setBannerUrl] = useState("");
  const [audience, setAudience] = useState("public");
  const [capacity, setCapacity] = useState("");
  const [registrationDeadline, setRegistrationDeadline] = useState("");
  const [schema, setSchema] = useState<FormFieldDef[]>([]);
  const [publishNow, setPublishNow] = useState(false);
  const [saving, setSaving] = useState(false);
  // Worked out from the form instead of stored, so a message goes away as soon
  // as its field is fixed. Quiet until the first refused save.
  const [tried, setTried] = useState(false);
  const draftErrors = eventDraftErrors({
    title,
    eventDate,
    registrationDeadline,
    capacity,
    schema,
  });
  const errors = tried ? draftErrors : {};

  function reset() {
    setTitle("");
    setEventType("");
    setEventDate("");
    setLocation("");
    setDescription("");
    setBannerUrl("");
    setAudience("public");
    setCapacity("");
    setRegistrationDeadline("");
    setSchema([]);
    setPublishNow(false);
    setTried(false);
  }

  async function handleCreate() {
    if (Object.keys(draftErrors).length > 0) {
      setTried(true);
      toast.error("Please fix the highlighted fields");
      focusFirstError();
      return;
    }

    setSaving(true);
    try {
      const res = await fetch("/api/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title: title.trim(),
          description: description || null,
          bannerUrl: bannerUrl || null,
          eventType: eventType || null,
          eventDate,
          location: location || null,
          audience,
          capacity: capacity ? Number(capacity) : null,
          registrationDeadline: registrationDeadline || null,
          formSchema: schema,
          isPublished: isAdmin ? publishNow : false,
        }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? `HTTP ${res.status}`);

      toast.success(
        isAdmin && publishNow
          ? "Event published"
          : "Event submitted for admin review",
      );
      // First-ever event: point the user to where they can track it and see who
      // registers, since that page isn't obvious. Shown once (server flag).
      if (body.isFirstEvent) {
        toast.success("Find it under YOUR EVENTS in your profile");
      }
      reset();
      onOpenChange(false);
      router.refresh();
    } catch (err) {
      toast.error(`${err instanceof Error ? err.message : "Failed"}`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <PixelModal
      open={open}
      onOpenChange={onOpenChange}
      title="NEW EVENT"
      size="lg"
      footer={
        <Button
          className="w-full text-[10px]"
          disabled={saving}
          onClick={handleCreate}
        >
          {saving
            ? "SUBMITTING"
            : isAdmin
              ? "CREATE EVENT"
              : "SUBMIT FOR REVIEW"}
        </Button>
      }
    >
      {!isAdmin && (
        <p className="retro mb-7 border-2 border-brand/40 bg-brand/[0.05] p-3 text-[10px] leading-relaxed text-muted-foreground">
          Heads up — your event goes to an admin for review before it&apos;s
          published.
        </p>
      )}

      <div className="grid gap-5">
        {/* ── 01 · DETAILS ── */}
        <SectionHeading>01 · DETAILS</SectionHeading>

        <div data-invalid={!!errors.title} className="grid content-start gap-2">
          <Label htmlFor="ev-title">
            TITLE <span className="text-brand-light">*</span>
          </Label>
          <Input
            id="ev-title"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="Hackathon 2026"
            aria-invalid={!!errors.title}
          />
          {errors.title && <p className={FIELD_ERROR}>{errors.title}</p>}
        </div>

        {/* [&>div]:min-w-0 lets each cell shrink to its track so the native
              datetime/number inputs (which have a wide intrinsic min-width)
              clip instead of overflowing the modal. */}
        <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 [&>div]:min-w-0">
          <div className="grid gap-2">
            <Label htmlFor="ev-type">TYPE</Label>
            <Select value={eventType} onValueChange={setEventType}>
              <SelectTrigger id="ev-type">
                <SelectValue placeholder="SELECT" />
              </SelectTrigger>
              <SelectContent className="z-[200] dark">
                {EVENT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {eventTypeLabel(t)}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div
            data-invalid={!!errors.eventDate}
            className="grid content-start gap-2"
          >
            <Label htmlFor="ev-date">
              DATE &amp; TIME <span className="text-brand-light">*</span>
            </Label>
            <Input
              id="ev-date"
              type="datetime-local"
              value={eventDate}
              onChange={(e) => setEventDate(e.target.value)}
              className="text-[10px]"
              style={{ colorScheme: "dark" }}
              aria-invalid={!!errors.eventDate}
            />
            {errors.eventDate && (
              <p className={FIELD_ERROR}>{errors.eventDate}</p>
            )}
          </div>
        </div>

        <div className="grid gap-2">
          <Label htmlFor="ev-loc">LOCATION</Label>
          <Input
            id="ev-loc"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Main Auditorium"
          />
        </div>

        <div className="grid gap-2">
          <Label htmlFor="ev-desc">DESCRIPTION</Label>
          <Textarea
            id="ev-desc"
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="What's it about?"
            rows={4}
          />
        </div>

        {/* ── 02 · AUDIENCE & CAPACITY ── */}
        <SectionHeading>02 · AUDIENCE &amp; CAPACITY</SectionHeading>

        <div className="grid grid-cols-1 gap-5 sm:grid-cols-3 [&>div]:min-w-0">
          <div className="grid gap-2">
            <Label htmlFor="ev-audience">WHO CAN REGISTER</Label>
            <Select value={audience} onValueChange={setAudience}>
              <SelectTrigger id="ev-audience">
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
            className="grid content-start gap-2"
          >
            <Label htmlFor="ev-cap">CAPACITY (INF IF BLANK)</Label>
            <Input
              id="ev-cap"
              type="number"
              min={1}
              value={capacity}
              onChange={(e) => setCapacity(e.target.value)}
              placeholder="Unlimited"
              aria-invalid={!!errors.capacity}
            />
            {errors.capacity && (
              <p className={FIELD_ERROR}>{errors.capacity}</p>
            )}
          </div>
          <div
            data-invalid={!!errors.registrationDeadline}
            className="grid content-start gap-2"
          >
            <Label htmlFor="ev-deadline">REG. DEADLINE</Label>
            <Input
              id="ev-deadline"
              type="datetime-local"
              value={registrationDeadline}
              onChange={(e) => setRegistrationDeadline(e.target.value)}
              className="text-[10px]"
              style={{ colorScheme: "dark" }}
              aria-invalid={!!errors.registrationDeadline}
            />
            {errors.registrationDeadline && (
              <p className={FIELD_ERROR}>{errors.registrationDeadline}</p>
            )}
          </div>
        </div>

        {/* ── 03 · BANNER ── */}
        <SectionHeading>03 · BANNER (16:9)</SectionHeading>
        <ImageCropUpload
          aspect={16 / 9}
          kind="event"
          value={bannerUrl}
          onChange={setBannerUrl}
        />

        {/* ── 04 · REGISTRATION FORM (Google-Forms-style builder) ── */}
        <SectionHeading>04 · REGISTRATION FORM</SectionHeading>
        <p className="retro -mt-1 text-[9px] leading-relaxed text-muted-foreground">
          Name &amp; email are always collected. Add your own questions below —
          registrants see them in order.
        </p>
        <FormBuilder
          value={schema}
          onChange={setSchema}
          audience={audience as EventAudience}
          showErrors={tried}
        />

        {/* ── 05 · DEPLOYMENT ── */}
        {isAdmin && (
          <>
            <SectionHeading>05 · DEPLOYMENT</SectionHeading>
            <div className="flex w-fit items-center gap-3">
              <PixelCheckbox
                checked={publishNow}
                onChange={setPublishNow}
                aria-label="Publish immediately"
              />
              <button
                type="button"
                onClick={() => setPublishNow(!publishNow)}
                className="retro cursor-pointer text-[10px] tracking-wider text-muted-foreground hover:text-white"
              >
                PUBLISH IMMEDIATELY
              </button>
            </div>
          </>
        )}
      </div>
    </PixelModal>
  );
}
