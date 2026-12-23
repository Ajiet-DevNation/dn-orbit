"use client";

import Image from "next/image";
import { useRouter } from "next/navigation";
import { useSession } from "next-auth/react";
import { useState } from "react";
import { submitOnboarding } from "@/app/actions/onboarding";
import { LeetCodeConnect } from "@/components/home/LeetCodeConnect";
import { Button } from "@/components/ui/8bit-button";
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
} from "@/components/ui/8bit-card";
import { FIELD_ERROR, Input } from "@/components/ui/8bit-input";
import { Label } from "@/components/ui/8bit-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/8bit-select";
import { toast } from "@/components/ui/8bit-toast";
import { PixelStarfield } from "@/components/ui/PixelStarfield";
import { RollNumberInput } from "@/components/ui/roll-number-input";
import { BRANCHES, isValidYear, yearsFor } from "@/lib/recruitment";
import {
  departmentCodeFor,
  isAjietUsn,
  isRollNumber,
  isStudentId,
  normalizeStudentId,
  reconcileStudentId,
  rollNumberSuffix,
  studentIdHint,
  studentIdLabel,
  usesLockedRollPrefix,
  withDepartmentPrefix,
} from "@/lib/usn";
import { cn } from "@/lib/utils";

// ── Validation ───────────────────────────────────────────────────────────────

const LC_REGEX = /^[a-zA-Z0-9_-]+$/;

// faculty only fill name + department; the server applies the same split
function validate(
  fields: {
    name: string;
    usn: string;
    branch: string;
    year: string;
    lcUsername: string;
  },
  isFaculty: boolean,
): Record<string, string> {
  const e: Record<string, string> = {};
  if (!fields.name.trim()) e.name = "REQUIRED";
  if (!fields.branch) e.branch = "REQUIRED";
  if (isFaculty) return e;
  const y = fields.year ? Number(fields.year) : null;
  const code = departmentCodeFor(fields.branch);
  // Year 1 asks for a roll number, every other year for the USN (lib/usn.ts).
  if (!isStudentId(fields.usn, y)) {
    e.usn = studentIdHint(y, fields.branch);
  } else if (
    y === 1 &&
    code &&
    isRollNumber(fields.usn) &&
    !fields.usn.startsWith(`${code}-`)
  ) {
    e.usn = `ROLL NUMBERS IN ${fields.branch} START WITH ${code}-`;
  }
  if (!fields.year) e.year = "REQUIRED";
  if (!fields.lcUsername.trim()) e.lcUsername = "REQUIRED";
  else if (!LC_REGEX.test(fields.lcUsername))
    e.lcUsername = "ALPHANUMERIC + UNDERSCORE + HYPHEN ONLY";
  return e;
}

// ── Success overlay ──────────────────────────────────────────────────────────

function SuccessOverlay() {
  return (
    <div className="fixed inset-0 z-[100] flex items-center justify-center bg-background retro dark">
      {/* Scanlines */}
      <div
        className="pointer-events-none absolute inset-0 z-0 opacity-[0.03]"
        style={{
          backgroundImage:
            "repeating-linear-gradient(0deg, transparent, transparent 2px, rgba(0,0,0,0.3) 2px, rgba(0,0,0,0.3) 4px)",
          backgroundSize: "100% 4px",
        }}
      />
      <div className="relative z-10 text-center space-y-6">
        <div
          className="w-3 h-3 bg-brand mx-auto"
          style={{
            animation: "pixel-pulse 1.5s step-end infinite",
            boxShadow: "0 0 12px rgba(16,185,129,0.8)",
          }}
        />
        <h2 className="text-3xl md:text-5xl uppercase text-white drop-shadow-[0_4px_0_rgba(255,255,255,0.2)] leading-relaxed">
          PROFILE
          <br />
          COMMITTED
        </h2>
        <p
          className="text-xs text-brand-light tracking-widest uppercase opacity-80"
          style={{ animation: "pixel-pulse 1.5s step-end infinite" }}
        >
          &gt; UPLINK_SUCCESS · REDIRECTING
        </p>
      </div>
      <style>{`
        @keyframes pixel-pulse {
          0%, 49% { opacity: 1; }
          50%, 100% { opacity: 0; }
        }
      `}</style>
    </div>
  );
}

// ── Main Page ────────────────────────────────────────────────────────────────

export default function OnboardingPage() {
  const router = useRouter();
  const { data: session, update } = useSession();

  const [serverError, setServerError] = useState<string | null>(null);
  const [showSuccess, setShowSuccess] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const [name, setName] = useState(session?.user?.name ?? "");
  const [usn, setUsn] = useState("");
  const [branch, setBranch] = useState("");
  const [year, setYear] = useState("");
  const [lcUsername, setLcUsername] = useState("");
  const [bio, setBio] = useState("");

  const githubUsername = session?.user?.githubUsername ?? "";
  const isFaculty = session?.user?.role === "faculty";
  const yearNum = year ? Number(year) : null;

  // A year or branch change can make the last ID rejection stale, so drop it
  // along with the ID it referred to.
  const clearIdErrors = () =>
    setFieldErrors((p) => {
      if (!p.usn && !p.year) return p;
      const next = { ...p };
      delete next.usn;
      delete next.year;
      return next;
    });

  // switching to a 2-year course drops a year it doesn't have
  const pickBranch = (b: string) => {
    const nextYear = year && !isValidYear(b, Number(year)) ? "" : year;
    setBranch(b);
    setYear(nextYear);
    // A roll number's department prefix follows the branch; an ID that no
    // longer fits the year is cleared rather than submitted stale.
    setUsn((u) => reconcileStudentId(u, nextYear ? Number(nextYear) : null, b));
    clearIdErrors();
  };

  const pickYear = (y: string) => {
    setYear(y);
    setUsn((u) => reconcileStudentId(u, Number(y), branch));
    clearIdErrors();
  };

  async function handleSubmit(formData: FormData) {
    const errors = validate({ name, usn, branch, year, lcUsername }, isFaculty);
    if (Object.keys(errors).length > 0) {
      setFieldErrors(errors);
      return;
    }
    setFieldErrors({});
    setServerError(null);

    const result = await submitOnboarding(formData);

    if (result.error) {
      if (result.error.includes("LeetCode")) {
        // Shown in full under the field: it may carry the ownership code the
        // member has to add to their LeetCode profile (lib/lc-verify.ts).
        setFieldErrors({ lcUsername: result.error });
        toast.error("CHECK YOUR LEETCODE USERNAME");
      } else {
        setServerError(result.error);
      }
    } else if (result.success && result.user) {
      // Update the local session so middleware sees the new data
      await update({
        usn: result.user.usn,
        branch: result.user.branch,
        lcUsername: result.user.lcUsername,
        name: result.user.name,
      });
      setShowSuccess(true);
      setTimeout(() => router.push("/"), 2000);
    }
  }

  if (showSuccess) return <SuccessOverlay />;

  return (
    <div className="dark flex w-full min-h-svh items-center justify-center bg-black p-6 md:p-12 retro relative">
      <PixelStarfield className="z-0" />
      <div className="w-full max-w-lg relative z-10">
        <Card>
          <CardHeader className="p-6 pb-2 flex flex-col items-center text-center space-y-0">
            <div className="flex items-center justify-center gap-2">
              <Image
                src="/assets/DNLogoTransparent.png"
                alt="DN Logo"
                width={84}
                height={84}
                priority
                className="w-[84px] h-[84px] pixelated drop-shadow-md"
              />
              <div className="font-black text-[32px] tracking-widest uppercase mt-1">
                ORBIT
              </div>
            </div>
            <CardTitle className="text-2xl leading-tight uppercase">
              CREATE YOUR PROFILE
            </CardTitle>
          </CardHeader>
          <CardContent className="p-8 pt-0">
            {serverError && (
              <div className="border-y-[3px] border-destructive mb-8 px-4 py-3 bg-destructive/10">
                <p className={cn(FIELD_ERROR, "text-center")}>{serverError}</p>
              </div>
            )}

            <form action={handleSubmit} className="space-y-6">
              {/* Hidden fields — always submitted */}
              <input type="hidden" name="name" value={name} />
              <input type="hidden" name="usn" value={usn} />
              <input type="hidden" name="branch" value={branch} />
              <input type="hidden" name="year" value={year} />
              <input type="hidden" name="lc_username" value={lcUsername} />
              <input type="hidden" name="bio" value={bio} />

              <div className="space-y-5">
                <div className="grid gap-3">
                  <Label htmlFor="name">FULL NAME</Label>
                  <Input
                    id="name"
                    placeholder="YOUR NAME"
                    value={name}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setName(e.target.value)
                    }
                    aria-invalid={!!fieldErrors.name}
                  />
                  {fieldErrors.name && (
                    <p className={FIELD_ERROR}>{fieldErrors.name}</p>
                  )}
                </div>

                <div className="grid gap-3">
                  <Label htmlFor="branch">
                    {isFaculty ? "DEPARTMENT" : "BRANCH"}
                  </Label>
                  <Select value={branch} onValueChange={pickBranch}>
                    <SelectTrigger
                      id="branch"
                      aria-invalid={!!fieldErrors.branch}
                    >
                      <SelectValue placeholder="SELECT" />
                    </SelectTrigger>
                    <SelectContent>
                      {BRANCHES.map((b) => (
                        <SelectItem key={b} value={b}>
                          {b}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                  {fieldErrors.branch && (
                    <p className={FIELD_ERROR}>{fieldErrors.branch}</p>
                  )}
                </div>

                {!isFaculty && (
                  <div className="grid gap-3">
                    <Label id="year-label">YEAR</Label>
                    <div
                      role="radiogroup"
                      aria-labelledby="year-label"
                      className="grid grid-cols-4 gap-3"
                    >
                      {yearsFor(branch)
                        .map(String)
                        .map((y) => (
                          <label
                            key={y}
                            className="retro flex h-11 cursor-pointer items-center justify-center border-2 border-white/15 bg-[#0d0d0d] text-xs text-white/70 transition-colors duration-150 hover:border-brand/40 hover:text-white has-[:checked]:border-brand has-[:checked]:bg-brand has-[:checked]:text-[#0a0a0a] has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-brand-light"
                          >
                            <input
                              type="radio"
                              name="year-choice"
                              value={y}
                              checked={year === y}
                              onChange={() => pickYear(y)}
                              className="sr-only"
                            />
                            {y}
                          </label>
                        ))}
                    </div>
                    {fieldErrors.year && (
                      <p className={FIELD_ERROR}>{fieldErrors.year}</p>
                    )}
                  </div>
                )}

                {!isFaculty && (
                  <div className="grid gap-3">
                    <Label htmlFor="usn">{studentIdLabel(yearNum)}</Label>
                    {usesLockedRollPrefix(usn, yearNum, branch) ? (
                      <RollNumberInput
                        id="usn"
                        code={departmentCodeFor(branch) ?? ""}
                        value={rollNumberSuffix(usn, branch)}
                        placeholder="01-G"
                        invalid={!!fieldErrors.usn}
                        autoCapitalize="characters"
                        onChange={(s) =>
                          setUsn(withDepartmentPrefix(s, branch))
                        }
                      />
                    ) : (
                      <Input
                        id="usn"
                        placeholder={
                          yearNum === 1 && !isAjietUsn(usn)
                            ? "14-A"
                            : "4JK24CS014"
                        }
                        value={usn}
                        onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                          setUsn(normalizeStudentId(e.target.value))
                        }
                        className="[&_input]:uppercase"
                        aria-invalid={!!fieldErrors.usn}
                      />
                    )}
                    {fieldErrors.usn && (
                      <p className={FIELD_ERROR}>{fieldErrors.usn}</p>
                    )}
                  </div>
                )}

                {!isFaculty && (
                  <div className="grid gap-3">
                    <Label htmlFor="lc_username">LEETCODE USERNAME</Label>
                    {/* CONNECT verifies the handle against the live profile so a
                      typo or wrong name can't be committed. */}
                    <LeetCodeConnect
                      id="lc_username"
                      value={lcUsername}
                      onChange={setLcUsername}
                      placeholder="LC_HANDLE"
                      invalid={!!fieldErrors.lcUsername}
                    />
                    {fieldErrors.lcUsername && (
                      <p className={FIELD_ERROR}>{fieldErrors.lcUsername}</p>
                    )}
                  </div>
                )}

                <div className="grid gap-3">
                  <Label htmlFor="bio">
                    BIO{" "}
                    <span className="text-muted-foreground">(OPTIONAL)</span>
                  </Label>
                  <Input
                    id="bio"
                    placeholder="160 CHARS MAX"
                    value={bio}
                    maxLength={160}
                    onChange={(e: React.ChangeEvent<HTMLInputElement>) =>
                      setBio(e.target.value)
                    }
                  />
                </div>

                <div className="grid gap-3">
                  <Label htmlFor="github">
                    GITHUB USERNAME{" "}
                    <span className="whitespace-nowrap text-muted-foreground">
                      (AUTO-FILLED)
                    </span>
                  </Label>
                  <Input id="github" value={githubUsername} readOnly disabled />
                </div>
              </div>

              <Button
                type="submit"
                className="w-full mt-6 text-[10px] py-4 h-auto shadow-[0_0_15px_rgba(255,255,255,0.2)]"
              >
                &gt; COMMIT_PROFILE
              </Button>
            </form>
          </CardContent>
        </Card>
      </div>
    </div>
  );
}
