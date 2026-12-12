// A person at work, with two things that already happened on preprod laid
// over the photo. The photo is illustration; the cards are the record.
import Image from "next/image";
import Link from "next/link";

import { type Fact, PROOF } from "@/lib/proof";

function Check() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M5 12.5l4.2 4.2L19 7" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Back() {
  return (
    <svg viewBox="0 0 24 24" width="20" height="20" aria-hidden="true">
      <path d="M9 7L4 12l5 5M4.5 12H15a5 5 0 010 10h-2" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function Card({ fact, kind }: { fact: Fact; kind: "paid" | "back" }) {
  return (
    <Link className={`proof-card proof-${kind}`} href={fact.href}>
      <span className="proof-icon">{kind === "paid" ? <Check /> : <Back />}</span>
      <span>
        <b>{fact.title}</b>
        <span className="proof-body">{fact.body}</span>
        <span className="proof-link">{fact.linkLabel} →</span>
      </span>
    </Link>
  );
}

export function PhotoProof() {
  return (
    <section className="proof-sec" aria-labelledby="proof-title">
      <div className="wrap">
        <div className="eyebrow-d">On preprod today</div>
        <h2 className="serif" id="proof-title">
          Real projects. Real&nbsp;payouts.
        </h2>
        <p className="lead">The work happens off chain. The money follows it on chain, where anyone can check it.</p>
        <div className="proof-stage">
          <div className="proof-photo">
            <Image
              src="/img/solar.webp"
              alt="A technician in an orange hard hat fixing a solar panel to its frame"
              fill
              sizes="(max-width: 900px) 100vw, 1000px"
              style={{ objectFit: "cover", objectPosition: "60% 30%" }}
            />
          </div>
          <div className="proof-cards">
            <Card fact={PROOF.committee} kind="paid" />
            <Card fact={PROOF.refund} kind="back" />
          </div>
        </div>
      </div>
    </section>
  );
}
