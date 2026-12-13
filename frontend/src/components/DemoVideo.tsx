"use client";
import { useEffect, useRef, useState } from "react";

import { DEMO_VIDEO_POSTER, DEMO_VIDEO_URL } from "@/lib/config";

/**
 * "Watch demo" in the header: plays the walkthrough in a dialog on this page. The video is served from this site,
 * so nothing third-party loads; it is only fetched once the dialog opens, and it is removed on close so it stops.
 */
export function DemoVideo() {
  const dialog = useRef<HTMLDialogElement>(null);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const d = dialog.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);

  return (
    <>
      <button type="button" className="nav-demo" aria-haspopup="dialog" aria-label="Watch demo" onClick={() => setOpen(true)}>
        <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
          <circle cx="9" cy="9" r="8.25" fill="none" stroke="currentColor" strokeWidth="1.5" />
          <path d="M7.25 5.9v6.2L12.2 9z" fill="currentColor" />
        </svg>
        <span className="nav-demo-long">Watch demo</span>
        <span className="nav-demo-short">Demo</span>
      </button>
      <dialog
        ref={dialog}
        className="demo-dialog"
        aria-labelledby="demo-title"
        onClose={() => setOpen(false)}
        onClick={(e) => e.target === e.currentTarget && setOpen(false)}
      >
        <div className="demo-head">
          <h2 id="demo-title">Back a project, then launch one</h2>
          <p className="small">Two and a half minutes: a real Lace wallet on preprod, then a project raised in dollars and the mainnet copy.</p>
          <button type="button" className="demo-close" aria-label="Close the video" onClick={() => setOpen(false)}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="demo-frame">
          {open && (
            <video src={DEMO_VIDEO_URL} poster={DEMO_VIDEO_POSTER} controls autoPlay playsInline preload="auto"
              aria-label="Tranche walkthrough: back a project, launch one, then dollars and mainnet" />
          )}
        </div>
        <p className="small demo-foot">
          Captions are part of the video.{" "}
          <a href={DEMO_VIDEO_URL} target="_blank" rel="noopener noreferrer">
            Open the video file
          </a>
        </p>
      </dialog>
    </>
  );
}
