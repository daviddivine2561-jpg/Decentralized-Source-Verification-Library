(define-constant ERR-UNAUTHORIZED (err u1000))
(define-constant ERR-USER-EXISTS (err u1001))
(define-constant ERR-INVALID-PRINCIPAL (err u1002))
(define-constant ERR-INVALID-ROLE (err u1003))
(define-constant ERR-INVALID-USERNAME (err u1004))
(define-constant ERR-INVALID-EMAIL (err u1005))
(define-constant ERR-INVALID-LOCATION (err u1013))
(define-constant ERR-INVALID-CURRENCY (err u1014))
(define-constant ERR-INVALID-VERIFICATION-CODE (err u1009))
(define-constant ERR-USER-NOT-FOUND (err u1010))
(define-constant ERR-ROLE-NOT-VERIFIED (err u1012))
(define-constant ERR-MAX-USERS-EXCEEDED (err u1008))
(define-constant ERR-AUTHORITY-NOT-VERIFIED (err u1007))

(define-data-var next-user-id uint u0)
(define-data-var max-users uint u5000)
(define-data-var registration-fee uint u500)
(define-data-var authority-contract (optional principal) none)
(define-data-var admin principal tx-sender)

(define-map users
  principal
  {
    id: uint,
    username: (string-ascii 50),
    role: (string-ascii 20),
    verified: bool,
    joined: uint,
    email: (string-ascii 100),
    location: (string-ascii 100),
    currency: (string-ascii 10),
    status: bool,
    verification-code: (string-ascii 32)
  }
)

(define-map users-by-username
  (string-ascii 50)
  principal
)

(define-map user-updates
  principal
  {
    update-username: (string-ascii 50),
    update-role: (string-ascii 20),
    update-email: (string-ascii 100),
    update-timestamp: uint,
    updater: principal
  }
)

(define-read-only (get-user (user principal))
  (map-get? users user)
)

(define-read-only (get-user-updates (user principal))
  (map-get? user-updates user)
)

(define-read-only (is-user-registered (username (string-ascii 50)))
  (is-some (map-get? users-by-username username))
)

(define-private (validate-username (name (string-ascii 50)))
  (if (and (> (len name) u0) (<= (len name) u50))
      (ok true)
      (err ERR-INVALID-USERNAME))
)

(define-private (validate-role (role (string-ascii 20)))
  (if (or
        (is-eq role "author")
        (is-eq role "verifier")
        (is-eq role "admin")
        (is-eq role "user"))
      (ok true)
      (err ERR-INVALID-ROLE))
)

(define-private (validate-email (email (string-ascii 100)))
  (if (and (> (len email) u0) (<= (len email) u100))
      (ok true)
      (err ERR-INVALID-EMAIL))
)

(define-private (validate-location (loc (string-ascii 100)))
  (if (and (> (len loc) u0) (<= (len loc) u100))
      (ok true)
      (err ERR-INVALID-LOCATION))
)

(define-private (validate-currency (cur (string-ascii 10)))
  (if (or (is-eq cur "STX") (is-eq cur "USD") (is-eq cur "BTC"))
      (ok true)
      (err ERR-INVALID-CURRENCY))
)

(define-private (validate-verification-code (code (string-ascii 32)))
  (if (is-eq (len code) u32)
      (ok true)
      (err ERR-INVALID-VERIFICATION-CODE))
)

(define-public (set-authority-contract (contract-principal principal))
  (begin
    (asserts! (not (is-eq contract-principal tx-sender)) (err ERR-UNAUTHORIZED))
    (asserts! (is-none (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set authority-contract (some contract-principal))
    (ok true)
  )
)

(define-public (set-registration-fee (new-fee uint))
  (begin
    (asserts! (is-some (var-get authority-contract)) (err ERR-AUTHORITY-NOT-VERIFIED))
    (var-set registration-fee new-fee)
    (ok true)
  )
)

(define-public (register-user
  (username (string-ascii 50))
  (role (string-ascii 20))
  (email (string-ascii 100))
  (location (string-ascii 100))
  (currency (string-ascii 10))
  (verification-code (string-ascii 32))
)
  (let (
        (next-id (var-get next-user-id))
        (current-max (var-get max-users))
        (authority (var-get authority-contract))
      )
    (asserts! (< next-id current-max) (err ERR-MAX-USERS-EXCEEDED))
    (try! (validate-username username))
    (try! (validate-role role))
    (try! (validate-email email))
    (try! (validate-location location))
    (try! (validate-currency currency))
    (try! (validate-verification-code verification-code))
    (asserts! (is-none (map-get? users-by-username username)) (err ERR-USER-EXISTS))
    (let ((recipient (unwrap! authority (err ERR-AUTHORITY-NOT-VERIFIED))))
      (try! (stx-transfer? (var-get registration-fee) tx-sender recipient))
    )
    (map-set users tx-sender
      {
        id: next-id,
        username: username,
        role: role,
        verified: false,
        joined: block-height,
        email: email,
        location: location,
        currency: currency,
        status: true,
        verification-code: verification-code
      }
    )
    (map-set users-by-username username tx-sender)
    (var-set next-user-id (+ next-id u1))
    (ok next-id)
  )
)

(define-public (verify-user (target principal) (code (string-ascii 32)))
  (let ((user (map-get? users target)))
    (match user
      u
        (begin
          (asserts! (is-eq (get verification-code u) code) (err ERR-INVALID-VERIFICATION-CODE))
          (asserts! (is-eq tx-sender (var-get admin)) (err ERR-UNAUTHORIZED))
          (map-set users target
            (merge u {verified: true, verification-code: ""})
          )
          (ok true)
        )
      (err ERR-USER-NOT-FOUND)
    )
  )
)

(define-public (update-user
  (update-username (string-ascii 50))
  (update-role (string-ascii 20))
  (update-email (string-ascii 100))
)
  (let ((user (map-get? users tx-sender)))
    (match user
      u
        (begin
          (asserts! (get verified u) (err ERR-ROLE-NOT-VERIFIED))
          (try! (validate-username update-username))
          (try! (validate-role update-role))
          (try! (validate-email update-email))
          (let ((existing (map-get? users-by-username update-username)))
            (match existing
              p (asserts! (is-eq p tx-sender) (err ERR-USER-EXISTS))
              true
            )
          )
          (let ((old-username (get username u)))
            (if (not (is-eq old-username update-username))
                (begin
                  (map-delete users-by-username old-username)
                  (map-set users-by-username update-username tx-sender)
                )
                true
            )
          )
          (map-set users tx-sender
            (merge u
              {
                username: update-username,
                role: update-role,
                email: update-email
              }
            )
          )
          (map-set user-updates tx-sender
            {
              update-username: update-username,
              update-role: update-role,
              update-email: update-email,
              update-timestamp: block-height,
              updater: tx-sender
            }
          )
          (ok true)
        )
      (err ERR-USER-NOT-FOUND)
    )
  )
)

(define-public (deactivate-user (target principal))
  (let ((user (map-get? users target)))
    (match user
      u
        (begin
          (asserts! (is-eq tx-sender (var-get admin)) (err ERR-UNAUTHORIZED))
          (map-set users target (merge u {status: false}))
          (ok true)
        )
      (err ERR-USER-NOT-FOUND)
    )
  )
)

(define-read-only (get-user-count)
  (ok (var-get next-user-id))
)

(define-read-only (check-user-existence (username (string-ascii 50)))
  (ok (is-user-registered username))
)