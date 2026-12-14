# Working in Viva

Viva is an ecommerce storefront and staff dashboard. The Next.js application lives in `fend/`, the Express API in `bend/`, and SQL Server changes in `database/migrations/`. Start with the [project knowledge index](docs/ai/INDEX.md).

## Incremental development

1. Establish the requested outcome, acceptance criteria, and likely domain. Check `git status --short` and the staged and unstaged name-status diffs before writing. Preserve existing changes and account for relevant untracked files.
2. Open the matching index row and only the linked sections needed. Check `AGENTS.override.md` and `AGENTS.md` along the paths you will edit if their instructions have not already loaded. Apply the existing [frontend rules](fend/AGENTS.md) under `fend/`.
3. Verify the relevant source, active configuration, SQL or API contract, and tests. Use known paths and scoped `rg` searches first. Follow affected callers and consumers, then widen discovery if the evidence requires it. Reserve a full reanalysis for a new subsystem, major restructuring, widespread drift, or an explicit request.
4. Make the smallest coherent change. Reuse existing helpers and UI components, preserve public contracts and accessibility, and account for retries and partial failures where applicable. Preserve server-side ownership and RBAC checks, same-origin browser API calls, and server authority over checkout totals and order creation. Keep request handlers free of schema changes.
5. Run the smallest meaningful safe checks. Use `npm run lint --prefix fend` for frontend lint or a scoped ESLint invocation from `fend/`. Use `node --test bend/test/<file>.test.js` from the root for focused backend checks. Review prerequisites in [development and operations](docs/development.md) before builds, broader tests, or live checks.
6. Review staged, unstaged, and relevant untracked changes. Use the behavior and interface diff to update affected canonical sections, paths, and navigation. Record one meaningful entry in the [change history](docs/CHANGELOG.md). Capture the rationale for a significant new architecture decision when it would help future work. Leave unrelated, accurate documents alone.
7. Report the outcome, relevant documentation updates, checks actually run, and material gaps.

For current behavior, prioritize executable code and active configuration, then schemas and contracts, tests and execution evidence, and maintained docs. Investigate conflicts in the relevant source. Correct confirmed documentation drift and record unresolved differences where the domain is documented. Recheck paths and use scoped Git history when helpful.

Keep credentials, real environment files, private keys, database dumps, and customer data out of routine discovery and documentation. Use examples and configuration readers for variable names. Obtain authorization before destructive actions, migrations against shared or live systems, or committing, pushing, and deploying.
