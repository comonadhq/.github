import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import path from "node:path";
import test from "node:test";
import { fileURLToPath } from "node:url";
import {
  parseOrgReposResponse,
  renderSyncedBlock,
  selectEcosystemEntries,
  selectPublicOrgRepos,
  spliceSyncedBlock,
} from "../scripts/sync-profile.mjs";

const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

test("excludes private, archived, forked, and configured hidden repositories", () => {
  const repos = parseOrgReposResponse([
    {
      name: "vetro",
      html_url: "https://github.com/comonadhq/vetro",
      description: "Encrypted remote control for macOS",
      language: "Swift",
      license: { spdx_id: "MIT" },
      stargazers_count: 5,
      private: false,
      archived: false,
      fork: false,
      pushed_at: "2026-12-02T10:00:00Z",
    },
    {
      name: "secret-repo",
      html_url: "https://github.com/comonadhq/secret-repo",
      description: "Private project",
      private: true,
      archived: false,
      fork: false,
      pushed_at: "2026-12-02T12:00:00Z",
    },
    {
      name: ".github",
      html_url: "https://github.com/comonadhq/.github",
      description: "Org profile",
      private: false,
      archived: false,
      fork: false,
      pushed_at: "2026-12-02T12:00:00Z",
    },
    {
      name: "old-archive",
      html_url: "https://github.com/comonadhq/old-archive",
      private: false,
      archived: true,
      fork: false,
      pushed_at: "2026-12-02T12:00:00Z",
    },
    {
      name: "some-fork",
      html_url: "https://github.com/comonadhq/some-fork",
      private: false,
      archived: false,
      fork: true,
      pushed_at: "2026-12-02T12:00:00Z",
    },
  ]);

  const selected = selectPublicOrgRepos(repos, { exclude: [".github"], featuredOrder: ["vetro"] });
  assert.deepEqual(
    selected.map((r) => r.name),
    ["vetro"],
  );
});

test("deduplicates ecosystem entry automatically after repository moves into comonadhq", () => {
  const repos = parseOrgReposResponse([
    {
      name: "astack",
      html_url: "https://github.com/comonadhq/astack",
      description: "Agent working method",
      language: "TypeScript",
      license: { spdx_id: "MIT" },
      stargazers_count: 10,
      private: false,
      archived: false,
      fork: false,
      pushed_at: "2026-12-02T11:00:00Z",
    },
    {
      name: "vetro",
      html_url: "https://github.com/comonadhq/vetro",
      description: "Remote control for macOS",
      language: "Swift",
      license: { spdx_id: "MIT" },
      stargazers_count: 0,
      private: false,
      archived: false,
      fork: false,
      pushed_at: "2026-12-02T10:00:00Z",
    },
  ]);

  const config = {
    exclude: [".github"],
    featuredOrder: ["astack", "vetro"],
    ecosystem: [
      { repoName: "astack", name: "astack", url: "https://github.com/vahaah/astack", description: "Old link" },
      { repoName: "plop", name: "Plop", url: "https://github.com/plop-email/plop", homepage: "https://plop.email", description: "Email" },
    ],
  };

  const remaining = selectEcosystemEntries(selectPublicOrgRepos(repos, config), config.ecosystem);
  assert.deepEqual(
    remaining.map((e) => e.name),
    ["Plop"],
  );

  const block = renderSyncedBlock(repos, config);
  assert.match(block, /\[\*\*astack\*\*\]\(https:\/\/github\.com\/comonadhq\/astack\)/);
  assert.doesNotMatch(block, /github\.com\/vahaah\/astack/);
  assert.match(block, /\[\*\*Plop\*\*\]\(https:\/\/github\.com\/plop-email\/plop\)/);
});

test("splices synced content between markers without changing surrounding README", () => {
  const input = "# Header\n\n<!-- SYNC:START -->\nold\n<!-- SYNC:END -->\n\nFooter\n";
  const output = spliceSyncedBlock(input, "new block");
  assert.equal(output, "# Header\n\n<!-- SYNC:START -->\n\nnew block\n\n<!-- SYNC:END -->\n\nFooter\n");
});

test("committed profile README excludes private project names and restricted terms", () => {
  const readme = readFileSync(path.join(rootDir, "profile/README.md"), "utf8").toLowerCase();
  for (const forbidden of ["correla", "teddington", "shocking.energy", "meulyn", "cadae"]) {
    assert.equal(readme.includes(forbidden), false, `Found forbidden token "${forbidden}" in profile/README.md`);
  }
});
