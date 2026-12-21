# RFCs

Changing `src/contracts/**` (the shapes shared by all modules) needs an RFC.

1. Copy `0000-template.md` to `NNNN-short-title.md` (next free number).
2. Open a PR titled `RFC: <title>` tagged to the lead; during the parallel build phase, a `[NEED]` message to WS-0 with the Zod snippet is enough, and WS-0 records it here.
3. **Additive** changes (new optional field, new enum member, new schema) merge with lead approval. **Breaking** changes need a migration note and an announcement to every affected workstream.
4. After merge the lead announces the change (`[ANNOUNCE]`) and updates fixtures and fakes.
