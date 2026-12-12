"use client";
import { useEffect, useRef, useState } from "react";

import { DEMO_VIDEO_EMBED, DEMO_VIDEO_URL } from "@/lib/config";

/**
 * "Watch demo" in the header: plays the walkthrough in a dialog on this page. The Vimeo player is only loaded
 * once the dialog opens, with Vimeo's do-not-track flag so it sets no cookies, and it is removed on close so
 * the video stops.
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
          <p className="small">Two minutes with a real Lace wallet on Cardano preprod. Test ADA only.</p>
          <button type="button" className="demo-close" aria-label="Close the video" onClick={() => setOpen(false)}>
            <svg width="18" height="18" viewBox="0 0 18 18" aria-hidden="true">
              <path d="M4 4l10 10M14 4L4 14" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" />
            </svg>
          </button>
        </div>
        <div className="demo-frame">
          {open && (
            <iframe
              src={DEMO_VIDEO_EMBED}
              title="Tranche walkthrough: back a project, then launch one"
              allow="autoplay; fullscreen; picture-in-picture"
              allowFullScreen
              referrerPolicy="strict-origin-when-cross-origin"
            />
          )}
        </div>
        <p className="small demo-foot">
          Captions are in the player.{" "}
          <a href={DEMO_VIDEO_URL} target="_blank" rel="noopener noreferrer">
            Open on Vimeo
          </a>
        </p>
      </dialog>
    </>
  );
}
