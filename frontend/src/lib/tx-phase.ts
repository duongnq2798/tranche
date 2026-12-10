// The phases of one transaction, shared by server-safe components and the client hook.
export type TxPhase =
  | { kind: "idle" }
  | { kind: "building" }
  | { kind: "wallet" }
  | { kind: "sent"; hash: string }
  | { kind: "done"; hash: string; at: number }
  | { kind: "error"; message: string };

export const PHASE_TEXT: Partial<Record<TxPhase["kind"], string>> = {
  building: "Preparing the transaction…",
  wallet: "Now sign in your wallet.",
  sent: "Sent. Waiting for Cardano to include it, usually under a minute…",
};

