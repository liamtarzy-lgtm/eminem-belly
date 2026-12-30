"use client";

import { useEffect, useId, useRef, useState, type FormEvent } from "react";
import { saveProfileAction } from "@/lib/friends/profile-actions";
import type { Audience } from "@/lib/friends/visibility";
import { SocialIcon } from "../../_components/SocialIcon";
import { FriendAvatar } from "../Person";

type Props = {
  accountId: string;
  name: string;
  bio: string;
  avatar: string;
  image: string | null;
  googleImage: string | null;
  suggestions: { key: string; label: string; pictureUrl: string }[];
  shared: boolean;
  audience: Audience;
};

async function cropPhoto(file: File) {
  const bitmap = await createImageBitmap(file);
  try {
    const canvas = document.createElement("canvas");
    canvas.width = canvas.height = 320;
    const ctx = canvas.getContext("2d");
    if (!ctx) throw new Error();
    const side = Math.min(bitmap.width, bitmap.height);
    ctx.fillStyle = "#222";
    ctx.fillRect(0, 0, 320, 320);
    ctx.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 320, 320);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob((blob) => (blob ? resolve(blob) : reject()), "image/jpeg", 0.88);
    });
  } finally {
    bitmap.close();
  }
}

export function EditProfile(props: Props) {
  const [editing, setEditing] = useState(false);
  return (
    <>
      <button
        type="button"
        aria-haspopup="dialog"
        onClick={() => setEditing(true)}
        className="rounded-full border border-(--border) bg-(--surface) px-3 py-2 text-sm font-medium whitespace-nowrap hover:bg-(--surface-2)"
      >
        Edit<span className="max-sm:sr-only"> profile</span>
      </button>
      {editing && <Editor {...props} onClose={() => setEditing(false)} />}
    </>
  );
}

function Editor({ accountId, name, bio, avatar, image, googleImage, suggestions, shared, audience, onClose }: Props & {
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const [text, setText] = useState(bio);
  const [selected, setSelected] = useState(avatar === "google" && !googleImage ? "initials" : avatar);
  const [photo, setPhoto] = useState<{ blob: Blob; url: string } | null>(null);
  const [processing, setProcessing] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const showCurrent = avatar === "upload" ||
    (avatar.startsWith("a:") && !suggestions.some((artist) => artist.key === avatar));

  useEffect(() => {
    dialog.current?.showModal();
  }, []);
  useEffect(() => () => {
    if (photo) URL.revokeObjectURL(photo.url);
  }, [photo]);

  async function upload(file: File) {
    if (!["image/jpeg", "image/png", "image/webp"].includes(file.type) || file.size > 12 * 1024 * 1024) {
      setError("Choose a JPEG, PNG or WebP photo up to 12 MB.");
      return;
    }
    setError("");
    setProcessing(true);
    try {
      const blob = await cropPhoto(file);
      if (!dialog.current?.open) return;
      setPhoto({ blob, url: URL.createObjectURL(blob) });
      setSelected("new");
    } catch {
      setError("Couldn’t open this photo. Try a different one.");
    } finally {
      setProcessing(false);
    }
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (processing || saving) return;
    const data = new FormData();
    data.set("bio", text);
    data.set("avatar", selected === "new" ? "upload" : selected);
    if (selected === "new" && photo) data.set("photo", photo.blob, "profile.jpg");
    setError("");
    setSaving(true);
    try {
      const result = await saveProfileAction(accountId, data);
      if ("error" in result && result.error) setError(result.error);
      else dialog.current?.close();
    } catch {
      setError("Couldn’t save your profile. Please try again.");
    } finally {
      setSaving(false);
    }
  }

  function choice(key: string, label: string, url: string | null) {
    return (
      <label key={key} title={label} className="relative flex min-w-0 cursor-pointer flex-col items-center gap-2">
        <input
          className="peer sr-only"
          type="radio"
          name="avatar"
          value={key}
          checked={selected === key}
          onChange={() => { setSelected(key); setError(""); }}
        />
        <span className="rounded-full ring-offset-2 ring-offset-(--surface) peer-checked:ring-2 peer-checked:ring-(--accent-soft) peer-focus-visible:outline-2 peer-focus-visible:outline-offset-4">
          <FriendAvatar name={name} image={url} size={48} />
        </span>
        {selected === key && (
          <span className="absolute top-8 left-[calc(50%+9px)] grid size-5 place-items-center rounded-full bg-(--accent) text-white">
            <SocialIcon name="check" size={14} />
          </span>
        )}
        <span className="max-w-full truncate text-xs text-neutral-400 peer-checked:font-medium peer-checked:text-foreground">{label}</span>
      </label>
    );
  }

  return (
    <dialog
      ref={dialog}
      aria-labelledby={heading}
      onClose={onClose}
      onCancel={(event) => { if (saving) event.preventDefault(); }}
      onClick={(event) => { if (!saving && event.target === event.currentTarget) event.currentTarget.close(); }}
      className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-md overflow-y-auto overscroll-contain rounded-2xl border border-(--border) bg-(--surface) p-0 text-left text-foreground shadow-xl backdrop:bg-black/70"
    >
      <form onSubmit={save} className="space-y-5 p-4 sm:p-6">
        <div className="flex items-center justify-between">
          <h2 id={heading} className="text-xl font-bold tracking-tight">Edit profile</h2>
          <button
            type="button"
            disabled={saving}
            aria-label="Close editor"
            onClick={() => dialog.current?.close()}
            className="grid size-10 place-items-center rounded-full bg-white/5 hover:bg-(--border)"
          >
            <SocialIcon name="close" />
          </button>
        </div>
        <fieldset disabled={saving || processing} className="min-w-0">
          <legend className="sr-only">Profile picture</legend>
          <div className="mb-3 flex items-center justify-between text-sm font-semibold">
            <span>Profile picture</span>
            <label className="flex min-h-10 cursor-pointer items-center rounded text-(--accent-soft) hover:underline focus-within:outline-2">
              {processing ? "Preparing…" : "Upload photo"}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp"
                className="sr-only"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  event.target.value = "";
                  if (file) void upload(file);
                }}
              />
            </label>
          </div>
          <div className="grid grid-cols-4 gap-2">
            {showCurrent && choice(avatar, "Current", image)}
            {googleImage && choice("google", "Google", googleImage)}
            {choice("initials", "Initials", null)}
            {photo && choice("new", "New photo", photo.url)}
          </div>
          {suggestions.length > 0 && (
            <>
              <p className="mt-4 mb-3 text-sm font-semibold">Most-ranked artists</p>
              <div className="grid grid-cols-4 gap-x-2 gap-y-4">
                {suggestions.map((artist) => choice(artist.key, artist.label, artist.pictureUrl))}
              </div>
            </>
          )}
        </fieldset>
        <div>
          <label className="block text-sm font-semibold">
            What kind of fan are you?
            <textarea
              name="bio"
              value={text}
              disabled={saving}
              maxLength={300}
              rows={3}
              onChange={(event) => setText(event.target.value)}
              placeholder="My dad played Prince on every road trip. Now I make the playlists."
              className="mt-2 block w-full resize-y rounded-xl border border-(--border) bg-background p-3 text-base font-normal focus:border-(--accent-soft) focus:outline-none"
            />
          </label>
          <div className="mt-1.5 flex justify-between gap-3 text-xs text-neutral-400">
            <span>{audience === "public" ? "Your profile is public and can appear in search."
              : audience === "private" ? "Only you can see your bio."
              : shared ? "Visible to friends and anyone with your profile link." : "Visible to friends only."}</span>
            <span className="tabular-nums">{text.length}/300</span>
          </div>
        </div>
        {error && <p role="alert" className="text-sm text-(--accent-soft)">{error}</p>}
        <div className="flex justify-end gap-2 text-sm font-semibold">
          <button
            type="button"
            disabled={saving}
            onClick={() => dialog.current?.close()}
            className="min-h-11 rounded-full px-4 hover:bg-(--surface-2)"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving || processing}
            className="min-h-11 rounded-full bg-(--accent) px-5 text-white hover:brightness-110 disabled:opacity-60"
          >
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>
    </dialog>
  );
}
