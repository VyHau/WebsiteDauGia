# Stripe Checkout Sandbox

Stripe card deposits use the existing user wallet and `wallet_transactions` ledger. No live keys are accepted: set `STRIPE_ENABLED=true` only with an `sk_test_` key. VND is a zero-decimal currency, so Checkout `unit_amount` is the integer number of đồng.

## Configure and run

1. In the Stripe Dashboard, create or select a sandbox and copy its test secret key (`sk_test_...`). Set `STRIPE_ENABLED=true`, `STRIPE_SECRET_KEY` and `STRIPE_PUBLISHABLE_KEY` in the root `.env`; never put the secret in Vite variables.
2. For Docker Compose, set `COMPOSE_PROFILES=stripe` in the root `.env`. Get the signing secret for the current sandbox using the bundled [Stripe CLI](https://docs.stripe.com/cli/listen). Keep the output private.

   ```sh
   docker compose run --rm --no-deps stripe-cli listen --print-secret
   ```

3. Copy the CLI `whsec_...` signing secret to `STRIPE_WEBHOOK_SECRET` in `.env`, then start the project.

   ```sh
   docker compose up -d --build
   ```

   The `stripe-cli` service forwards Checkout events to `http://backend:8000/payments/stripe/webhook` on the Docker network. Check `docker compose ps stripe-cli` and `docker compose logs --tail 50 backend` for delivery status. The CLI's own logs are disabled because its startup output includes the signing secret.

   If running outside Docker, use `stripe listen --events checkout.session.completed,checkout.session.expired,checkout.session.async_payment_succeeded,checkout.session.async_payment_failed --forward-to http://localhost:8000/payments/stripe/webhook` with the same sandbox. Use the secret from that listener.

4. Open `/profile`, select an amount from 20,000 to 10,000,000 VND, and use card `4242 4242 4242 4242`, any future expiry, and any CVC.

Stripe docs: [Checkout](https://docs.stripe.com/payments/checkout), [webhooks](https://docs.stripe.com/webhooks), [testing](https://docs.stripe.com/testing), [sandboxes](https://docs.stripe.com/sandboxes).

## API

- `POST /wallets/deposit/stripe` `{ "amount": 50000 }` creates a pending ledger entry and Checkout URL.
- `POST /payments/stripe/webhook` verifies raw-body signature and processes completion/expiry and asynchronous card events.
- `GET /payments/stripe/status/{transaction_id_or_session_id}` is scoped to the signed-in owner.
- `GET /wallets/transactions` returns the caller's paginated history.
- `GET /admin/stripe/reconciliation?status=SUCCESS&q=&page=1&page_size=20` returns Stripe deposit totals and records to Admin.

The wallet document stores `applied_deposits` IDs. MongoDB atomically increments the balance and records the ID in one document write. Replayed or concurrent events cannot credit twice; retrying after a crash repairs the transaction status. Existing MongoDB volumes are preserved. The old direct deposit endpoints return HTTP 410.
