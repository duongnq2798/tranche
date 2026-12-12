/**
 * A wallet's name as people know it. CIP-30 wallets report their own name,
 * and some report it in lower case ("lace", "eternl").
 */
export function walletName(name: string | undefined, id = ""): string {
  const n = name?.trim() || id.trim();
  return n.charAt(0).toUpperCase() + n.slice(1);
}
