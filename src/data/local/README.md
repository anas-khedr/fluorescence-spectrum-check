# Your own library data

Nothing third-party ships with this repository. This folder is where a library goes.

Create `library.ts` here by running, from the repository root:

```
npm run library -- --from path/to/your-library.json
```

The schema and a worked example are in `docs/DATA.md`. `library.ts` is git-ignored,
because data that belongs to someone else should not end up in a public repository.

Without a `library.ts` the app still runs: it opens with an empty library and works
on any spectrum you load through the import panel.
