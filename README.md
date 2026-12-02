# comonadhq/.github

Organisation profile, community health defaults, and automated repository sync for [Comonad Limited](https://github.com/comonadhq).

## Keeping the profile updated

`profile/README.md` syncs automatically every 6 hours via [`.github/workflows/sync-profile.yml`](.github/workflows/sync-profile.yml), and can also be triggered immediately from the **Actions** tab (**Sync organisation profile -> Run workflow**).

When a public repository is created in or transferred into `comonadhq`:

1. It appears automatically in the **Open Source** table using its GitHub description, homepage, language, and licence.
2. If the same repository was previously listed under **Lab & Ecosystem** in [`profile/config.json`](profile/config.json), it is deduplicated automatically.
3. Private, archived, and forked repositories are excluded.

## Local commands

```sh
npm test
npm run sync
```
