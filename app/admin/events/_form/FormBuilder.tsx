"use client";

import { useState } from "react";

import { PixelFormField } from "@/app/(main)/events/[id]/register/PixelFormField";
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
import { PixelCheckbox } from "@/components/ui/PixelCheckbox";
import { PixelArrow } from "@/components/ui/PixelIcons";
import {
  audienceCollectsUsn,
  CHOICE_TYPES,
  type EventAudience,
  FIELD_TYPE_LABELS,
  type FieldType,
  type FormFieldDef,
  isFieldVisible,
} from "@/lib/forms";
import { cn } from "@/lib/utils";

const ALL_TYPES = Object.keys(FIELD_TYPE_LABELS) as FieldType[];

// Sentinel for the "Always shown" option (Radix Select items can't be empty).
const NONE = "__none__";

// Drop any conditional-display rule that no longer points at a valid controller:
// the controller must still exist, be a choice question, and come *before* the
// dependent. Run after every edit so reordering / deleting / retyping a question
// can't leave a dangling condition.
function sanitizeConditions(list: FormFieldDef[]): FormFieldDef[] {
  return list.map((f, i) => {
    const c = f.visibleWhen;
    if (!c) return f;
    const ctrlIdx = list.findIndex((q) => q.id === c.fieldId);
    const ctrl = ctrlIdx >= 0 ? list[ctrlIdx] : undefined;
    const ok = !!ctrl && ctrlIdx < i && CHOICE_TYPES.includes(ctrl.type);
    return ok ? f : { ...f, visibleWhen: undefined };
  });
}

// Small square pixel control used for reorder / delete on each question.
function IconBtn({
  children,
  danger,
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { danger?: boolean }) {
  return (
    <button
      type="button"
      {...props}
      className={cn(
        "retro flex size-11 shrink-0 items-center md:size-7 justify-center border-2 text-[10px] transition-colors disabled:cursor-not-allowed disabled:opacity-25",
        danger
          ? "border-[#ef4444]/50 text-[#ef4444] hover:bg-[#ef4444] hover:text-black"
          : "border-white/25 text-white/70 hover:border-brand hover:text-brand-light",
      )}
    >
      {children}
    </button>
  );
}

export function FormBuilder({
  value,
  onChange,
  audience = "public",
  showErrors = false,
}: {
  value: FormFieldDef[];
  onChange: (next: FormFieldDef[]) => void;
  /** Drives which default fields are auto-collected (USN for college/members). */
  audience?: EventAudience;
  /** Marks questions without a label, after a save was refused. */
  showErrors?: boolean;
}) {
  // Fields the registration form always collects — shown here (locked) so admins
  // don't re-create Name / Email / USN as custom questions (which caused
  // duplicate Name/Email fields on the live form).
  const defaultFields = [
    "NAME",
    "EMAIL",
    ...(audienceCollectsUsn(audience) ? ["USN / COLLEGE ID"] : []),
  ];
  // All mutations flow through emit() so conditional-display rules stay valid.
  const emit = (next: FormFieldDef[]) => onChange(sanitizeConditions(next));
  const update = (id: string, patch: Partial<FormFieldDef>) =>
    emit(value.map((f) => (f.id === id ? { ...f, ...patch } : f)));
  const remove = (id: string) => emit(value.filter((f) => f.id !== id));
  const move = (idx: number, dir: -1 | 1) => {
    const j = idx + dir;
    if (j < 0 || j >= value.length) return;
    const next = [...value];
    [next[idx], next[j]] = [next[j], next[idx]];
    emit(next);
  };
  const add = () =>
    emit([
      ...value,
      {
        id: crypto.randomUUID(),
        type: "short_text",
        label: "",
        required: false,
      },
    ]);

  return (
    <div className="flex flex-col gap-5">
      {/* Always-collected default fields — locked, so they aren't duplicated. */}
      <div className="flex flex-col gap-2.5 border-2 border-brand/25 bg-brand/[0.04] p-4">
        <span className="retro text-[9px] tracking-widest text-brand-light">
          ALWAYS COLLECTED
        </span>
        <div className="flex flex-wrap gap-2">
          {defaultFields.map((d) => (
            <span
              key={d}
              className="retro inline-flex items-center gap-2 border-2 border-white/15 bg-black/40 px-3 py-2 text-[9px] text-white/60"
            >
              <span aria-hidden className="text-brand-light/70">
                ▣
              </span>
              {d}
            </span>
          ))}
        </div>
        <p className="retro text-[8px] leading-relaxed text-muted-foreground">
          ADDED AUTOMATICALLY · DON&apos;T RE-ADD THESE AS QUESTIONS BELOW.
        </p>
      </div>

      {/* Branching primer — surfaces the conditional-display feature so admins
          know follow-up questions can be gated on an earlier answer. */}
      <div className="flex flex-col gap-1.5 border-2 border-brand/25 bg-black/30 p-4">
        <span className="retro inline-flex items-center gap-2 text-[9px] tracking-widest text-brand-light">
          <span aria-hidden>⑂</span> BRANCHING SUPPORTED
        </span>
        <p className="retro text-[8px] leading-relaxed text-muted-foreground">
          ADD A MULTIPLE-CHOICE QUESTION (e.g. INDIVIDUAL / TEAM), THEN ADD
          FOLLOW-UP QUESTIONS BELOW IT. EACH ONE HAS A “SHOW ONLY IF” CONTROL TO
          REVEAL IT ONLY FOR A CHOSEN ANSWER — e.g. ASK FOR TEAM LEADERS ONLY
          WHEN “TEAM” IS PICKED.
        </p>
      </div>

      {value.length === 0 && (
        <div className="border-2 border-dashed border-white/15 bg-black/30 p-6 text-center">
          <p className="retro text-[9px] leading-relaxed text-muted-foreground">
            NO CUSTOM QUESTIONS YET · ADD ONE BELOW.
          </p>
        </div>
      )}

      {value.map((f, idx) => {
        const isChoice = CHOICE_TYPES.includes(f.type);
        // Only earlier choice questions can drive this one's visibility.
        const condCandidates = value
          .slice(0, idx)
          .filter((q) => CHOICE_TYPES.includes(q.type));
        // Bound once so neither a non-null assertion nor an optional chain is
        // needed — the latter would widen fieldId to `string | undefined` and
        // break the VisibleWhen shape.
        const rule = f.visibleWhen;
        const controlling = rule
          ? value.find((q) => q.id === rule.fieldId)
          : undefined;
        return (
          <div
            key={f.id}
            className="flex flex-col gap-4 border-2 border-white/15 bg-black/30 p-4"
          >
            {/* Card header: index + reorder / delete */}
            <div className="flex items-center justify-between gap-2">
              <span className="retro text-[9px] tracking-widest text-brand-light">
                {/* Short on phones, beside three 44px buttons. */}
                <span className="sm:hidden">Q{idx + 1}</span>
                <span className="max-sm:hidden">QUESTION {idx + 1}</span>
              </span>
              <div className="flex gap-2">
                <IconBtn
                  onClick={() => move(idx, -1)}
                  disabled={idx === 0}
                  aria-label="Move question up"
                >
                  <PixelArrow dir="up" />
                </IconBtn>
                <IconBtn
                  onClick={() => move(idx, 1)}
                  disabled={idx === value.length - 1}
                  aria-label="Move question down"
                >
                  <PixelArrow dir="down" />
                </IconBtn>
                <IconBtn
                  danger
                  onClick={() => remove(f.id)}
                  aria-label="Delete question"
                >
                  ×
                </IconBtn>
              </div>
            </div>

            {/* Label + type */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div
                data-invalid={showErrors && !f.label.trim()}
                className="grid scroll-mt-28 content-start gap-2"
              >
                <Label htmlFor={`${f.id}-label`}>
                  QUESTION <span className="text-brand-light">*</span>
                </Label>
                <Input
                  id={`${f.id}-label`}
                  value={f.label}
                  placeholder="e.g. T-shirt size"
                  aria-invalid={showErrors && !f.label.trim()}
                  onChange={(e) => update(f.id, { label: e.target.value })}
                />
                {showErrors && !f.label.trim() && (
                  <p className={FIELD_ERROR}>Add a label</p>
                )}
              </div>
              <div className="grid gap-2">
                <Label htmlFor={`${f.id}-type`}>TYPE</Label>
                <Select
                  value={f.type}
                  onValueChange={(type) =>
                    update(f.id, {
                      type: type as FieldType,
                      options: CHOICE_TYPES.includes(type as FieldType)
                        ? (f.options ?? ["Option 1"])
                        : undefined,
                    })
                  }
                >
                  <SelectTrigger id={`${f.id}-type`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="z-[200] dark">
                    {ALL_TYPES.map((t) => (
                      <SelectItem key={t} value={t}>
                        {FIELD_TYPE_LABELS[t]}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
            </div>

            {/* Help text + placeholder (placeholder only for free-text inputs) */}
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="grid gap-2">
                <Label htmlFor={`${f.id}-help`}>HELP TEXT</Label>
                <Input
                  id={`${f.id}-help`}
                  value={f.description ?? ""}
                  placeholder="Optional"
                  onChange={(e) =>
                    update(f.id, { description: e.target.value })
                  }
                />
              </div>
              {!isChoice && (
                <div className="grid gap-2">
                  <Label htmlFor={`${f.id}-placeholder`}>PLACEHOLDER</Label>
                  <Input
                    id={`${f.id}-placeholder`}
                    value={f.placeholder ?? ""}
                    placeholder="Optional"
                    onChange={(e) =>
                      update(f.id, { placeholder: e.target.value })
                    }
                  />
                </div>
              )}
            </div>

            {/* Options editor for choice-style fields */}
            {isChoice && (
              <div className="flex flex-col gap-2.5">
                <Label>OPTIONS</Label>
                {(f.options ?? []).map((opt, oi) => (
                  // biome-ignore lint/suspicious/noArrayIndexKey: options are plain controlled strings; position is their identity
                  <div key={oi} className="flex items-center gap-3">
                    <Input
                      className="flex-1"
                      value={opt}
                      placeholder={`Option ${oi + 1}`}
                      onChange={(e) => {
                        const options = [...(f.options ?? [])];
                        options[oi] = e.target.value;
                        update(f.id, { options });
                      }}
                    />
                    <IconBtn
                      danger
                      disabled={(f.options ?? []).length <= 1}
                      onClick={() =>
                        update(f.id, {
                          options: (f.options ?? []).filter((_, k) => k !== oi),
                        })
                      }
                      aria-label="Remove option"
                    >
                      ×
                    </IconBtn>
                  </div>
                ))}
                <button
                  type="button"
                  className="retro w-fit border-2 border-brand/50 px-3 py-1.5 max-md:min-h-11 text-[8px] tracking-widest text-brand-light transition-colors hover:bg-brand hover:text-black"
                  onClick={() =>
                    update(f.id, {
                      options: [
                        ...(f.options ?? []),
                        `Option ${(f.options?.length ?? 0) + 1}`,
                      ],
                    })
                  }
                >
                  + ADD OPTION
                </button>
              </div>
            )}

            {/* Conditional display — show this question only for a chosen answer
                to an earlier choice question (branching forms). */}
            {condCandidates.length > 0 && (
              <div className="grid gap-2 border-t-2 border-white/10 pt-4">
                <Label>
                  <span aria-hidden className="mr-2 text-brand-light">
                    ⑂
                  </span>
                  SHOW ONLY IF{" "}
                  <span className="text-muted-foreground">
                    (BRANCHING · OPTIONAL)
                  </span>
                </Label>
                <div className="grid gap-3 sm:grid-cols-2">
                  <Select
                    value={f.visibleWhen?.fieldId ?? NONE}
                    onValueChange={(fieldId) =>
                      update(f.id, {
                        visibleWhen:
                          fieldId === NONE
                            ? undefined
                            : {
                                fieldId,
                                equals:
                                  value.find((q) => q.id === fieldId)
                                    ?.options?.[0] ?? "",
                              },
                      })
                    }
                  >
                    <SelectTrigger aria-label="Show only if question">
                      <SelectValue placeholder="Always shown" />
                    </SelectTrigger>
                    <SelectContent className="z-[200] dark">
                      <SelectItem value={NONE}>Always shown</SelectItem>
                      {condCandidates.map((q) => (
                        <SelectItem key={q.id} value={q.id}>
                          {q.label.trim() || `Question ${value.indexOf(q) + 1}`}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>

                  {f.visibleWhen && (
                    <Select
                      value={f.visibleWhen.equals}
                      onValueChange={(equals) =>
                        update(f.id, {
                          // The `f.visibleWhen &&` guard on this branch proves
                          // it is set; TypeScript can't carry that narrowing
                          // into a callback, and an optional chain would widen
                          // fieldId to `string | undefined`.
                          visibleWhen: {
                            // biome-ignore lint/style/noNonNullAssertion: guarded by the `f.visibleWhen &&` branch above; see the comment.
                            fieldId: f.visibleWhen!.fieldId,
                            equals,
                          },
                        })
                      }
                    >
                      <SelectTrigger aria-label="Show only if answer is">
                        <SelectValue placeholder="Select an answer" />
                      </SelectTrigger>
                      <SelectContent className="z-[200] dark">
                        {(controlling?.options ?? []).map((o) => (
                          <SelectItem key={o} value={o}>
                            {o}
                          </SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  )}
                </div>
                <p className="retro text-[8px] leading-relaxed text-muted-foreground">
                  {f.visibleWhen
                    ? `SHOWN ONLY WHEN “${
                        controlling?.label.trim() || "QUESTION ABOVE"
                      }” IS “${f.visibleWhen.equals || "…"}”.`
                    : "LEAVE AS “ALWAYS SHOWN” TO ASK EVERYONE, OR PICK AN EARLIER ANSWER TO BRANCH."}
                </p>
              </div>
            )}

            {/* Required toggle — checkbox + label as siblings (no nested button) */}
            <div className="flex w-fit items-center gap-2.5">
              <PixelCheckbox
                checked={f.required}
                onChange={(next) => update(f.id, { required: next })}
                aria-label="Required question"
              />
              <button
                type="button"
                onClick={() => update(f.id, { required: !f.required })}
                className="retro cursor-pointer text-[9px] tracking-widest text-white/80 hover:text-white"
              >
                REQUIRED
              </button>
            </div>
          </div>
        );
      })}

      <Button
        type="button"
        onClick={add}
        className="w-fit text-[9px] !bg-brand !text-black hover:!bg-brand-light"
      >
        + ADD QUESTION
      </Button>

      {value.length > 0 && (
        <details className="border-2 border-white/15 bg-black/30 p-4">
          <summary className="retro cursor-pointer text-[9px] tracking-widest text-brand-light">
            LIVE PREVIEW
          </summary>
          <LivePreview fields={value} />
        </details>
      )}
    </div>
  );
}

// Interactive preview of the registration form. Holds its own throwaway answer
// state so admins can actually type, pick dates, and select options exactly as
// a registrant would — mirroring the real renderer in RegistrationForm, including
// conditional-display rules (a field hidden until its controlling answer matches).
function LivePreview({ fields }: { fields: FormFieldDef[] }) {
  const [responses, setResponses] = useState<Record<string, unknown>>({});

  return (
    <div className="mt-4 flex flex-col gap-5">
      {fields.map((f) =>
        isFieldVisible(f, responses) ? (
          <PixelFormField
            key={f.id}
            field={f}
            value={responses[f.id]}
            onChange={(v) => setResponses((prev) => ({ ...prev, [f.id]: v }))}
          />
        ) : null,
      )}
    </div>
  );
}
