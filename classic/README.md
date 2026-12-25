Fumen's design from before 1.6, for who'd rather keep it (Settings › Appearance › Design).

Only the files of `src` that differ are here; everything else is the app's own `src`, so what's fixed
there is fixed in both. `scripts/classic.mjs` lays these over a copy of `src` (in `.classic`, not in
git), checks the types and builds it next to the new design as `classic.html`. The design gets fixes,
no new features (the feedback button is in both). Which of the two starts: `src/design.ts`.
