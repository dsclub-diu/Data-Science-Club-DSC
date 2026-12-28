# Import the current committee

Turns the current committee into real, approved member accounts. When someone signs in with Google using the
listed email, Supabase attaches Google to that same account. No email is sent or queued.

```
node scripts/import-committee/index.mjs            # backup + dry run (default)
node scripts/import-committee/index.mjs --apply    # backup, write, then verify
node scripts/import-committee/index.mjs --verify   # check again later
```

Order for a live run: apply migration 031, deploy the app (it must handle members without a graduation date),
then `--apply`. Running `--apply` again changes nothing.

`people.local.json` (git-ignored, personal data) is a list of:

```json
{
  "name": "Full Name", "student_id": "232-35-000", "batch": "41", "department": "SWE",
  "email": "name@diu.edu.bd", "position": "Sports Secretary", "type": "UPGRADE",
  "site_name": "Name on the site", "confirm": ["anything to double-check"]
}
```

- `position`: `null` for a regular member. `site_name` is for `UPGRADE` only, `confirm` is optional.
- `title_only: true` (optional): shows the position but gives none of its permissions.
- `NEW`: creates the account; the Google photo appears after the first sign-in.
- `UPGRADE`: the name-only committee entry becomes the account and keeps its name and photo.
- `EXISTING`: only position and status can change.

Backups (tables as JSON plus the committee photos) go to `backups/import-committee/`, also git-ignored. They contain
personal data: delete them when you no longer need them.
