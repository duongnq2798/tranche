use aiken/crypto.{ScriptHash}
use cardano/assets.{AssetName, PolicyId}
use cardano/transaction.{OutputReference, Transaction}
use tranche/logic
use tranche/types.{MintAction, SpendAction, TrancheDatum}

/// Tranche: milestone escrow for crowdfunds. One multivalidator holds every
/// campaign and pledge order, mints campaign NFTs and share tokens, and is
/// bound by its parameters to:
/// - the contracts-library Settings instance holding the protocol settings
///   (`settings_policy`, `settings_token_name`);
/// - the contracts-library linear vesting validator that released tranches
///   stream through (`vesting_hash`).
///
/// The logic lives in `lib/tranche/logic.ak`; see `spec/tranche.md`.
validator tranche(
  settings_policy: PolicyId,
  settings_token_name: AssetName,
  vesting_hash: ScriptHash,
) {
  mint(redeemer: MintAction, policy_id: PolicyId, self: Transaction) {
    logic.validate_mint(
      settings_policy,
      settings_token_name,
      redeemer,
      policy_id,
      self,
    )
  }

  spend(
    datum: Option<TrancheDatum>,
    redeemer: SpendAction,
    own_ref: OutputReference,
    self: Transaction,
  ) {
    expect Some(d) = datum
    logic.validate_spend(
      settings_policy,
      settings_token_name,
      vesting_hash,
      d,
      redeemer,
      own_ref,
      self,
    )
  }

  else(_) {
    fail
  }
}
