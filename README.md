# RecoverX

[![CI](https://github.com/AdityaKrishnamurthy/RecoverX/actions/workflows/ci.yml/badge.svg)](https://github.com/AdityaKrishnamurthy/RecoverX/actions/workflows/ci.yml)

RecoverX detects failed payments, abandoned checkouts, subscription failures, and overdue invoices. It diagnoses each signal, chooses a bounded intervention, and records the simulated result in an exportable audit trail.

Solo project for the **Razorpay Buildathon 2026**.

[Run locally](#run-locally) · [Verify a recovery](#verify-a-recovery) · [Deploy the demo](#deploy-the-demo)

<!-- Add the deployed URL and a detect → diagnose → recover → audit GIF here after deployment. -->

| Workflow | Example intervention |
| --- | --- |
| Payment failure | Retry a transient failure or request a card update |
| Abandoned checkout | Send a reminder or offer an incentive |
| Failed subscription | Retry billing or request a new payment method |
| Overdue receivable | Capture a promise to pay or escalate for human review |

The sandbox simulates every payment, reminder, and escalation. Analytics total INR cases, while historical records retain their original currency. The dashboard also shows stopped cases, escalations, and cases with audit entries.

## Run locally

Use Node.js 24. From the repository root, copy `.env.example` to `.env`, then run:

```sh
npm ci
npx prisma generate
npx prisma db push
npm run seed
npm run dev
```

Open [the recovery queue](http://localhost:3000/queue). The seed supplies 52 sample cases across four workflows. `npm run seed` skips a populated database. Use `npm run seed -- --reset` only when you want to replace disposable local data.

For durable workflows, set `INNGEST_DEV=1` in the app's environment and start a second terminal:

```sh
npx -y inngest-cli@latest dev -u http://localhost:3000/api/inngest
```

Diagnosis works with deterministic rules. Optional provider keys are `GROQ_API_KEY`, `MISTRAL_API_KEY`, `NVIDIA_API_KEY`, and `GEMINI_API_KEY`.

## Verify a recovery

1. Open the queue and choose **Simulate Signal**. Submit a payment failure or overdue invoice, then open the new case.
2. Check the case timeline for signal ingestion, diagnosis, intervention selection, and a simulated outcome. The Inngest dev server must be running for those last two steps.
3. Open **Analytics** to verify rupee totals and recovery status. From **Audit**, export JSON or CSV and check that the case's events appear in order.
4. Run `npm test` for detection, stopping rules, fallback, currency formatting, and audit export. The suite creates and seeds a disposable SQLite database.

## Deploy the demo

1. Create a Turso libSQL database and apply [the initial schema](prisma/turso-initial.sql) once. From a Bash terminal with the Turso CLI authenticated, use `turso db shell recoverx < prisma/turso-initial.sql` if the database is named `recoverx`.
2. Import the repository into Vercel Hobby with the Next.js preset, repository root, Node.js 24, and automatic Git deployments from `main`. The committed build command generates Prisma and seeds an empty hosted database. Set `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN` in Production.
3. Connect Inngest Cloud's free environment to Vercel, or set `INNGEST_EVENT_KEY` and `INNGEST_SIGNING_KEY` in the same environment and sync `https://<your-domain>/api/inngest`. Leave `INNGEST_DEV` unset in Production.
4. Keep `DEMO_ALLOW_RESET=false` on the hosted workspace. Use sample data only. Verify a signal reaches a final simulated state and export its audit trail before sharing the URL.

[Prisma and Turso setup](https://www.prisma.io/docs/orm/v6/overview/databases/turso) · [Inngest on Vercel](https://www.inngest.com/docs/durable-execution/deploying-functions/platforms/vercel)

## License

[MIT](LICENSE)
