# Decentralized Source Verification Library (DSVL)

## Overview

**Decentralized Source Verification Library (DSVL)** is a Web3 project built on the Stacks blockchain using Clarity smart contracts. It addresses real-world problems in academic research, journalism, and education by providing a tamper-proof system for registering, verifying, and linking digital sources (e.g., articles, PDFs, datasets) with authenticity checks. 

### Real-World Problems Solved
- **Misinformation and Source Tampering**: Traditional libraries or databases rely on centralized authorities, making them vulnerable to edits, deletions, or fake injections. DSVL uses blockchain timestamps and cryptographic proofs to ensure sources remain immutable.
- **Plagiarism and Attribution Issues**: Researchers and writers struggle to prove originality or link to verified sources. DSVL enables secure linking with provenance tracking.
- **Access and Trust in Open Knowledge**: In regions with limited reliable internet (e.g., parts of Africa like Nigeria), users need a decentralized way to verify educational resources without trusting intermediaries.
- **Scalability for Global Collaboration**: Enables community-driven verification, rewarding contributors with tokens, fostering a trustless ecosystem for global knowledge sharing.

DSVL leverages Stacks' Bitcoin-anchored security for finality, ensuring high trust. Users submit sources via a simple dApp interface (not included here; integrate with stacks.js), which triggers on-chain verification.

### Key Features
- **Source Registration**: Upload metadata (hash, URL, author) and get a unique ID with timestamp.
- **Authenticity Checks**: Zero-knowledge proofs (via off-chain oracles) or community voting to verify integrity.
- **Library Linking**: Create bidirectional links between sources (e.g., citations) with access controls.
- **Incentive Mechanism**: STX-based rewards for verifiers.
- **Query API**: Retrieve verified links with proof trails.

The project uses 6 core Clarity smart contracts for modularity and security. Contracts are designed to be auditable, gas-efficient, and composable.

## Architecture

```
DSVL dApp
├── Frontend (React + stacks.js)  // Not included; placeholder for user interactions
├── Off-chain Oracle (for hash verification)  // Integrates with IPFS/Arweave for storage
└── Stacks Blockchain
    ├── SourceRegistry.clar
    ├── AuthenticityVerifier.clar
    ├── LibraryLinker.clar
    ├── UserRegistry.clar
    ├── VotingEscrow.clar
    └── RewardDistributor.clar
```

- **Storage**: Metadata on-chain; full files pinned to IPFS.
- **Security**: All contracts use principal-based access control; errors for invalid states.
- **Deployment**: Use Clarinet for local testing; deploy via Hiro CLI.

## Smart Contracts

Below are the full Clarity implementations for the 6 contracts. Each is self-contained, with traits for interoperability. Deploy them in order: UserRegistry → SourceRegistry → etc.

### 1. UserRegistry.clar
Manages user profiles and roles (e.g., verifier, author).

```clarity
(define-constant ERR_UNAUTHORIZED (err u1000))
(define-constant ERR_USER_EXISTS (err u1001))
(define-constant ERR_INVALID_PRINCIPAL (err u1002))

(define-data-var admin principal tx-sender)
(define-map users principal {role: (string-ascii 20), verified: bool, joined: uint})

(define-public (register-user (role-str (string-ascii 20)))
  (let ((sender tx-sender))
    (asserts! (not (map-get? users sender)) ERR_USER_EXISTS)
    (map-set users sender {role: role-str, verified: false, joined: block-height})
    (ok true)))

(define-public (verify-user (target principal))
  (let ((sender tx-sender))
    (asserts! (is-eq sender (var-get admin)) ERR_UNAUTHORIZED)
    (map-set users target (merge (map-get? users target) {verified: true}))
    (ok true)))

(define-read-only (get-user (user principal))
  (map-get? users user))

(define-public (update-role (new-role (string-ascii 20)))
  (let ((sender tx-sender))
    (asserts! (map-get? users sender) ERR_INVALID_PRINCIPAL)
    (map-set users sender (merge (map-get? users sender) {role: new-role}))
    (ok true)))
```

### 2. SourceRegistry.clar
Registers sources with hashes for authenticity baseline.

```clarity
(use-trait user-trait .UserRegistry.clar)

(define-constant ERR_INVALID_HASH (err u2000))
(define-constant ERR_SOURCE_EXISTS (err u2001))

(define-map sources uint {hash: (string-ascii 64), author: principal, timestamp: uint, verified: bool})

(define-public (register-source (source-hash (string-ascii 64)) (user principal))
  (let ((sender tx-sender)
        (next-id (+ (map-length sources) u1)))
    (asserts! (is-eq sender user) ERR_UNAUTHORIZED)
    (asserts! (> (len source-hash) u0) ERR_INVALID_HASH)
    (asserts! (not (map-get? sources next-id)) ERR_SOURCE_EXISTS)
    (map-insert sources next-id {hash: source-hash, author: user, timestamp: block-height, verified: false})
    (ok next-id)))
```

### 3. AuthenticityVerifier.clar
Handles proof submission for source integrity (e.g., SHA-256 match).

```clarity
(use-trait source-trait .SourceRegistry.clar)

(define-constant ERR_MISMATCH (err u3000))
(define-constant ERR_ALREADY_VERIFIED (err u3001))

(define-map verifications uint {proof: (string-ascii 128), verifier: principal, block: uint})

(define-public (submit-proof (source-id uint) (proof (string-ascii 128)) (user principal))
  (let ((sender tx-sender)
        (source (unwrap! (contract-call? .SourceRegistry get-source source-id) ERR_INVALID_SOURCE)))
    (asserts! (is-eq sender user) ERR_UNAUTHORIZED)
    (asserts! (not (get verified source)) ERR_ALREADY_VERIFIED)
    (asserts! (is-eq (get hash source) (hash-proof proof)) ERR_MISMATCH)  ;; Pseudo-hash check; integrate ZK
    (map-insert verifications source-id {proof: proof, verifier: user, block: block-height})
    ;; Update source verified
    (map-set sources source-id (merge source {verified: true}))
    (ok true)))
```

### 4. LibraryLinker.clar
Creates and manages links between sources (e.g., citations).

```clarity
(use-trait source-trait .SourceRegistry.clar)

(define-constant ERR_INVALID_LINK (err u4000))
(define-constant ERR_ACCESS_DENIED (err u4001))

(define-map links {from: uint, to: uint} {link-type: (string-ascii 20), created: uint, approved: bool})

(define-public (create-link (from-id uint) (to-id uint) (link-type (string-ascii 20)) (author principal))
  (let ((sender tx-sender)
        (key {from: from-id, to: to-id}))
    (asserts! (is-eq sender author) ERR_ACCESS_DENIED)
    (asserts! (and (> from-id u0) (> to-id u0)) ERR_INVALID_LINK)
    (asserts! (not (map-get? links key)) ERR_LINK_EXISTS)
    (map-insert links key {link-type: link-type, created: block-height, approved: false})
    (ok key)))
```

### 5. VotingEscrow.clar
Community voting for disputed verifications.

```clarity
(use-trait user-trait .UserRegistry.clar)

(define-constant ERR_NOT_VERIFIER (err u5000))
(define-constant ERR_VOTE_CAST (err u5001))

(define-map votes uint {up: uint, down: uint, total: uint})

(define-public (vote-on-source (source-id uint) (is-up bool) (user principal))
  (let ((sender tx-sender)
        (user-data (unwrap! (contract-call? .UserRegistry get-user user) ERR_INVALID_USER))
        (current (default-to {up: u0, down: u0, total: u0} (map-get? votes source-id))))
    (asserts! (get verified user-data) ERR_NOT_VERIFIER)
    (if is-up
      (map-set votes source-id {up: (+ (get up current) u1), down: (get down current), total: (+ (get total current) u1)})
      (map-set votes source-id {up: (get up current), down: (+ (get down current) u1), total: (+ (get total current) u1)}))
    (ok true)))
```

### 6. RewardDistributor.clar
Distributes STX rewards based on verifications and votes.

```clarity
(use-trait source-trait .SourceRegistry.clar)

(define-constant ERR_INSUFFICIENT_FUNDS (err u6000))

(define-data-var reward-pool uint u1000000)  ;; Initial STX pool

(define-public (claim-reward (source-id uint) (claimer principal))
  (let ((sender tx-sender)
        (source (unwrap! (contract-call? .SourceRegistry get-source source-id) ERR_INVALID_SOURCE))
        (votes (default-to u0 (get total (map-get? .VotingEscrow votes source-id))))
        (reward-amount (/ (* (var-get reward-pool) u1) (+ u1 votes))))  ;; Simple formula
    (asserts! (is-eq sender (get author source)) ERR_UNAUTHORIZED)
    (asserts! (> reward-amount u0) ERR_INSUFFICIENT_FUNDS)
    (var-set reward-pool (- (var-get reward-pool) reward-amount))
    (as-contract (stx-transfer? reward-amount tx-sender sender))
    (ok true)))
```

## Setup and Deployment

### Prerequisites
- Clarinet (Stacks dev tool): `cargo install clarinet`
- Stacks wallet with STX for deployment.

### Local Development
1. Clone repo: `git clone <your-repo>`
2. Run `clarinet integrate` for tests.
3. Deploy locally: `clarinet deploy --manifest Clarinets.toml`

### Tests
Included in `tests/` folder (example for SourceRegistry):
```clarity
(concatenate-integration
  (begin
    (contract-call? .SourceRegistry register-source "abc123..." tx-sender)
    (ok? .SourceRegistry get-source u1)
  )
)
```

### Deployment to Mainnet
1. Update `Clarinets.toml` with mainnet settings.
2. `clarinet deploy --network mainnet`

## Contributing
- Fork and PR improvements to contracts.
- Audit suggestions welcome.

## License
MIT License. See LICENSE.md.

