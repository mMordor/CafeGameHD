"use client";

// One field for an image or a video clip with TWO ways to fill it, chosen by the admin:
//   1. link   — paste an address (https://..., or for gallery videos an Aparat/YouTube link / iframe code)
//   2. upload — pick a file from the computer (sent to the server in chunks, with a progress bar)
// The value is always just a string (an address); uploads put /api/media/<id>.<ext> in it.
import { useRef, useState } from "react";
import { uploadMedia } from "@/lib/uploadClient";

export type MediaFieldKind = "image" | "clip" | "video";

const ACCEPT: Record<MediaFieldKind, string> = {
  image: "image/png,image/jpeg,image/webp,image/gif,image/avif",
  clip: "video/mp4,video/webm,video/ogg",
  video: "video/mp4,video/webm,video/ogg",
};
const LINK_PLACEHOLDER: Record<MediaFieldKind, string> = {
  image: "/images/about/1big.jpg  یا  https://...",
  clip: "لینک یوتیوب یا https://.../clip.mp4",
  video: "لینک آپارات / یوتیوب، کد iframe یا آدرس فایل mp4",
};

const isUploaded = (v: string) => v.startsWith("/api/media/");

export default function MediaField({
  label, kind, value, onChange, required, error, hint,
}: { label: string; kind: MediaFieldKind; value: string; onChange: (v: string) => void; required?: boolean; error?: string; hint?: string }) {
  const [mode, setMode] = useState<"link" | "upload">(isUploaded(value) ? "upload" : "link");
  const [progress, setProgress] = useState<number | null>(null);
  const [message, setMessage] = useState("");
  const [failed, setFailed] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function pick(file: File | undefined) {
    if (!file) return;
    setFailed(false);
    setMessage("");
    setProgress(0);
    try {
      const r = await uploadMedia(file, setProgress);
      onChange(r.url);
      setMessage("فایل آپلود شد.");
    } catch (e) {
      setFailed(true);
      setMessage(e instanceof Error ? e.message : "آپلود انجام نشد.");
    } finally {
      setProgress(null);
      if (input.current) input.current.value = "";
    }
  }

  const v = value.trim();
  const showImage = kind === "image" && /^(\/|https:\/\/)/.test(v);
  const showVideo = kind !== "image" && (isUploaded(v) || /^https:\/\/\S+\.(mp4|webm|ogg)(\?\S*)?$/i.test(v) || /^\/\S+\.(mp4|webm|ogg)$/i.test(v));

  return (
    <div className="adm-field full">
      <span>{label}{required ? "" : " (اختیاری)"}</span>
      <div className="adm-seg" role="group" aria-label={`روش وارد کردن ${label}`}>
        <button type="button" className={mode === "link" ? "on" : ""} aria-pressed={mode === "link"} onClick={() => setMode("link")}>لینک</button>
        <button type="button" className={mode === "upload" ? "on" : ""} aria-pressed={mode === "upload"} onClick={() => setMode("upload")}>آپلود فایل</button>
      </div>

      {mode === "link" ? (
        kind === "video" ? (
          <textarea rows={2} dir="ltr" value={value} onChange={(e) => onChange(e.target.value)} placeholder={LINK_PLACEHOLDER[kind]} required={required} />
        ) : (
          <input dir="ltr" value={value} onChange={(e) => onChange(e.target.value)} placeholder={LINK_PLACEHOLDER[kind]} maxLength={500} required={required} />
        )
      ) : (
        <div className="adm-upload">
          <input ref={input} type="file" accept={ACCEPT[kind]} onChange={(e) => pick(e.target.files?.[0])} disabled={progress !== null} />
          {progress !== null && (
            <div className="adm-progress" role="progressbar" aria-valuenow={progress} aria-valuemin={0} aria-valuemax={100}>
              <i style={{ width: `${progress}%` }} />
              <b>{progress}٪</b>
            </div>
          )}
          {isUploaded(value) && progress === null && (
            <span className="adm-note-line">
              فایل آپلودشده: <span dir="ltr">{value}</span>{" "}
              <button type="button" className="adm-link" onClick={() => onChange("")}>حذف</button>
            </span>
          )}
        </div>
      )}

      {message && <small className={failed ? "adm-field-error" : "adm-hint"} role={failed ? "alert" : "status"}>{message}</small>}
      {hint && <small className="adm-hint">{hint}</small>}
      {showImage && <img className="adm-preview" src={v} alt="" />}
      {showVideo && <video className="adm-preview" src={v} muted controls preload="metadata" />}
      {error && <small className="adm-field-error" role="alert">{error}</small>}
    </div>
  );
}
