"use client";

import { useRouter } from "next/navigation";
import { signOut } from "next-auth/react";
import { useState } from "react";
import { updateProfile } from "@/app/actions/profile";
import {
  Avatar,
  AvatarFallback,
  AvatarImage,
} from "@/components/ui/8bit-avatar";
import { Button } from "@/components/ui/8bit-button";
import { Input } from "@/components/ui/8bit-input";
import { Label } from "@/components/ui/8bit-label";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/8bit-select";
import { toast } from "@/components/ui/8bit-toast";
import { PixelModal } from "@/components/ui/PixelModal";
import { RollNumberInput } from "@/components/ui/roll-number-input";
import { BRANCHES, isValidYear, yearsFor } from "@/lib/recruitment";
import { isRole, ROLE_LABELS } from "@/lib/roles";
import {
  departmentCodeFor,
  isAjietUsn,
  isRollNumber,
  normalizeStudentId,
  reconcileStudentId,
  rollNumberSuffix,
  studentIdHint,
  studentIdLabel,
  usesLockedRollPrefix,
  withDepartmentPrefix,
} from "@/lib/usn";
import { githubAvatarAt } from "@/lib/utils";
import { LeetCodeConnect } from "./LeetCodeConnect";

export interface ProfileData {
  name: string;
  usn: string;
  branch: string;
  year: number | null;
  lcUsername: string;
  bio: string;
}

interface ProfileModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  userImage: string | null;
  profile: ProfileData;
  /** RBAC tier (e.g. "president", "member"); shown as an 8-bit badge. */
  role?: string | null;
  /** When true (admin-tier user), show a button into the admin panel. */
  isAdmin?: boolean;
}

const EMPTY_PROFILE: ProfileData = {
  name: "",
  usn: "",
  branch: "",
  year: null,
  lcUsername: "",
  bio: "",
};

export function ProfileModal({
  open,
  onOpenChange,
  userImage,
  profile = EMPTY_PROFILE,
  role = null,
  isAdmin = false,
}: ProfileModalProps) {
  const router = useRouter();

  const roleLabel = isRole(role) ? ROLE_LABELS[role] : null;
  // faculty have no USN, year or LeetCode; the server ignores those for them
  const isFaculty = role === "faculty";

  const [name, setName] = useState(profile.name);
  // A stored roll number with a foreign prefix (typed before prefixes were
  // locked) is healed to the account branch's code on open.
  const [usn, setUsn] = useState(() =>
    isRollNumber(profile.usn)
      ? reconcileStudentId(profile.usn, profile.year, profile.branch)
      : profile.usn,
  );
  const [branch, setBranch] = useState(profile.branch);
  const [year, setYear] = useState(profile.year ? String(profile.year) : "");
  const [lcUsername, setLcUsername] = useState(profile.lcUsername);
  const [bio, setBio] = useState(profile.bio);
  const yearNum = year ? Number(year) : null;

  // switching to a 2-year course drops a year it doesn't have
  const pickBranch = (b: string) => {
    const nextYear = year && !isValidYear(b, Number(year)) ? "" : year;
    setBranch(b);
    setYear(nextYear);
    // A roll number's department prefix follows the branch; an ID that no
    // longer fits the year is cleared rather than saved stale.
    setUsn((u) => reconcileStudentId(u, nextYear ? Number(nextYear) : null, b));
  };

  const pickYear = (y: string) => {
    setYear(y);
    setUsn((u) => reconcileStudentId(u, Number(y), branch));
  };

  const [confirmOpen, setConfirmOpen] = useState(false);
  const [photoPopup, setPhotoPopup] = useState(false);
  const [saving, setSaving] = useState(false);

  const initials = (name || "?")
    .split(" ")
    .map((w) => w[0])
    .join("")
    .slice(0, 2)
    .toUpperCase();

  async function handleSave() {
    setSaving(true);
    const fd = new FormData();
    fd.set("name", name);
    fd.set("usn", usn);
    fd.set("branch", branch);
    fd.set("year", year);
    fd.set("lc_username", lcUsername);
    fd.set("bio", bio);

    const res = await updateProfile(fd);
    setSaving(false);
    setConfirmOpen(false);

    if (res?.error) {
      toast.error(`${res.error}`);
      return;
    }
    toast.success("Profile updated");
    onOpenChange(false);
    router.refresh();
  }

  return (
    <>
      <PixelModal
        open={open}
        onOpenChange={onOpenChange}
        title="EDIT PROFILE"
        size="xl"
        footer={
          <>
            <Button
              className="flex-1 text-[10px]"
              onClick={() => setConfirmOpen(true)}
            >
              SAVE CHANGES
            </Button>
            {/* Destructive action separated from the primary one — previously
                they sat side by side in the same row with the same weight. */}
            <div
              aria-hidden
              className="hidden h-8 w-px shrink-0 bg-white/15 sm:block"
            />
            <Button
              variant="outline"
              className="text-[10px] !border-red-500/70 !text-red-400 hover:!bg-red-500/10 sm:w-auto sm:min-w-[140px]"
              onClick={() => signOut({ callbackUrl: "/" })}
            >
              LOG OUT
            </Button>
          </>
        }
      >
        <div className="grid gap-10 md:grid-cols-[240px_1fr] md:gap-12">
          {/* ── Left: avatar + edit photo ── */}
          <div className="flex flex-col items-center gap-6">
            {/* Phones: a small photo beside the role, so the fields start on
                the first screen. */}
            <div className="flex items-center gap-5 md:flex-col md:gap-6">
              <Avatar className="size-20 md:size-44">
                {userImage ? (
                  <AvatarImage
                    src={githubAvatarAt(userImage, 352)}
                    alt={name}
                    className="object-cover"
                  />
                ) : (
                  <AvatarFallback>{initials}</AvatarFallback>
                )}
              </Avatar>

              {roleLabel && (
                <span
                  className={`retro inline-block border-2 px-3 py-1.5 text-[9px] tracking-widest uppercase ${
                    isAdmin
                      ? "border-brand bg-brand/[0.08] text-brand-light"
                      : "border-white/25 bg-white/[0.04] text-zinc-300"
                  }`}
                >
                  {roleLabel}
                </span>
              )}
            </div>

            {/* Equal-width action buttons — full-width within the avatar column
                  so EDIT PHOTO and ADMIN line up identically regardless of label
                  length. mt-auto keeps them grouped under the badge. */}
            <div className="flex w-full max-w-[220px] flex-col gap-4">
              <Button
                className="w-full text-[10px]"
                onClick={() => setPhotoPopup(true)}
              >
                EDIT PHOTO
              </Button>

              {/* Open to every signed-in member — their own created events +
                    registration rosters live behind this, not just admins'. */}
              <Button
                className="w-full text-[10px]"
                onClick={() => {
                  onOpenChange(false);
                  router.push("/my-events");
                }}
              >
                YOUR EVENTS
              </Button>

              {isAdmin && (
                <Button
                  className="w-full text-[10px] !bg-brand hover:!bg-brand-light !text-black"
                  onClick={() => {
                    onOpenChange(false);
                    router.push("/admin");
                  }}
                >
                  ADMIN
                </Button>
              )}
            </div>
          </div>

          {/* ── Right: editable details ── */}
          <div className="grid gap-5">
            <div className="grid gap-2">
              <Label htmlFor="pm-name">NAME</Label>
              <Input
                id="pm-name"
                value={name}
                onChange={(e) => setName(e.target.value)}
              />
            </div>

            {!isFaculty && (
              <div className="grid gap-2">
                <Label htmlFor="pm-lc">LEETCODE</Label>
                <LeetCodeConnect
                  id="pm-lc"
                  value={lcUsername}
                  onChange={setLcUsername}
                  placeholder="lc_handle"
                />
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-5">
              <div className="grid gap-2">
                <Label htmlFor="pf-branch">
                  {isFaculty ? "DEPARTMENT" : "BRANCH"}
                </Label>
                <Select value={branch} onValueChange={pickBranch}>
                  <SelectTrigger id="pf-branch">
                    <SelectValue placeholder="SELECT" />
                  </SelectTrigger>
                  <SelectContent className="z-[200] dark">
                    {BRANCHES.map((b) => (
                      <SelectItem key={b} value={b}>
                        {b}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              {!isFaculty && (
                <div className="grid gap-2">
                  <Label htmlFor="pf-year">YEAR</Label>
                  <Select value={year} onValueChange={pickYear}>
                    <SelectTrigger id="pf-year">
                      <SelectValue placeholder="SELECT" />
                    </SelectTrigger>
                    <SelectContent className="z-[200] dark">
                      {yearsFor(branch).map((y) => (
                        <SelectItem key={y} value={String(y)}>
                          {y}
                        </SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              )}
            </div>

            {!isFaculty && (
              <div className="grid gap-2">
                <Label htmlFor="pm-usn">{studentIdLabel(yearNum)}</Label>
                {usesLockedRollPrefix(usn, yearNum, branch) ? (
                  <RollNumberInput
                    id="pm-usn"
                    code={departmentCodeFor(branch) ?? ""}
                    value={rollNumberSuffix(usn, branch)}
                    placeholder="01-G"
                    autoCapitalize="characters"
                    onChange={(s) => setUsn(withDepartmentPrefix(s, branch))}
                  />
                ) : (
                  <Input
                    id="pm-usn"
                    value={usn}
                    placeholder={
                      yearNum === 1 && !isAjietUsn(usn) ? "14-A" : "4JK24CS014"
                    }
                    onChange={(e) => setUsn(normalizeStudentId(e.target.value))}
                  />
                )}
                <p className="text-[10px] leading-relaxed text-muted-foreground">
                  {yearNum === 1 && !isAjietUsn(usn)
                    ? studentIdHint(1, branch)
                    : "4JK, admission year, course, 3 digits"}
                </p>
              </div>
            )}

            <div className="grid gap-2">
              <Label htmlFor="pm-bio">BIO</Label>
              <Input
                id="pm-bio"
                value={bio}
                maxLength={160}
                placeholder="160 chars max"
                onChange={(e) => setBio(e.target.value)}
              />
            </div>
          </div>
        </div>
      </PixelModal>

      {/* ── "Edit photo" popup ── */}
      <PixelModal
        open={photoPopup}
        onOpenChange={setPhotoPopup}
        title="PROFILE PHOTO"
        layer="nested"
        size="sm"
        footer={
          <Button
            className="w-full text-[10px]"
            onClick={() => setPhotoPopup(false)}
          >
            GOT IT
          </Button>
        }
      >
        <div className="space-y-4 text-center">
          <p className="text-sm leading-relaxed text-white">
            We&apos;re too broke to store your photos
          </p>
          <p className="text-[12px] leading-relaxed text-muted-foreground">
            Change it on GitHub and it&apos;ll sync on your next sign-in.
          </p>
        </div>
      </PixelModal>

      {/* ── Save confirmation ── */}
      <PixelModal
        open={confirmOpen}
        onOpenChange={setConfirmOpen}
        title="SAVE CHANGES?"
        description="Update your profile with the new details."
        layer="confirm"
        size="sm"
        tone="accent"
        hideClose
        footer={
          <>
            <Button
              className="flex-1 text-[10px]"
              disabled={saving}
              onClick={handleSave}
            >
              {saving ? "SAVING" : "CONFIRM"}
            </Button>
            <Button
              variant="outline"
              className="flex-1 text-[10px]"
              disabled={saving}
              onClick={() => setConfirmOpen(false)}
            >
              CANCEL
            </Button>
          </>
        }
      >
        <p className="text-[12px] leading-relaxed text-muted-foreground">
          {isFaculty
            ? "Your name, department and bio will be updated."
            : "Your name, college ID, branch, year, LeetCode handle and bio will be updated."}
        </p>
      </PixelModal>
    </>
  );
}
