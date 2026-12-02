import { readFileSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const SYNC_START = "<!-- SYNC:START -->";
const SYNC_END = "<!-- SYNC:END -->";

function escapeCell(value) {
  return String(value ?? "")
    .replaceAll("\r", " ")
    .replaceAll("\n", " ")
    .replaceAll("|", "\\|")
    .trim();
}

function normalizeUrl(value) {
  const trimmed = String(value ?? "").trim();
  if (!trimmed) return "";
  if (trimmed.startsWith("https://") || trimmed.startsWith("http://")) {
    return trimmed;
  }
  return `https://${trimmed}`;
}

function hostLabel(url) {
  try {
    return new URL(url).host.replace(/^www\./, "");
  } catch {
    return "Site";
  }
}

export function parseOrgReposResponse(raw) {
  if (!Array.isArray(raw)) {
    throw new Error("GitHub API response for organisation repositories must be an array");
  }
  return raw.map((item) => {
    if (!item || typeof item !== "object" || typeof item.name !== "string") {
      throw new Error("Invalid repository entry in GitHub API response");
    }
    return {
      name: item.name,
      htmlUrl: typeof item.html_url === "string" ? item.html_url : "",
      description: typeof item.description === "string" ? item.description : "",
      homepage: typeof item.homepage === "string" ? item.homepage : "",
      language: typeof item.language === "string" ? item.language : "",
      license:
        item.license && typeof item.license === "object" && typeof item.license.spdx_id === "string"
          ? item.license.spdx_id
          : "",
      stars: typeof item.stargazers_count === "number" ? item.stargazers_count : 0,
      isPrivate: Boolean(item.private),
      isArchived: Boolean(item.archived),
      isFork: Boolean(item.fork),
      pushedAt: typeof item.pushed_at === "string" ? item.pushed_at : "",
    };
  });
}

export function selectPublicOrgRepos(repos, config) {
  const excluded = new Set(config.exclude ?? []);
  const orderIndex = new Map((config.featuredOrder ?? []).map((name, i) => [name.toLowerCase(), i]));

  return repos
    .filter((repo) => !repo.isPrivate && !repo.isArchived && !repo.isFork && !excluded.has(repo.name))
    .map((repo) => {
      const override = config.overrides?.[repo.name] ?? {};
      return {
        ...repo,
        label: override.label || repo.name,
        description: repo.description.trim() || override.description || "",
        homepage: normalizeUrl(repo.homepage || override.homepage || ""),
      };
    })
    .sort((a, b) => {
      const aRank = orderIndex.has(a.name.toLowerCase()) ? orderIndex.get(a.name.toLowerCase()) : Number.MAX_SAFE_INTEGER;
      const bRank = orderIndex.has(b.name.toLowerCase()) ? orderIndex.get(b.name.toLowerCase()) : Number.MAX_SAFE_INTEGER;
      if (aRank !== bRank) return aRank - bRank;
      if (b.stars !== a.stars) return b.stars - a.stars;
      return b.pushedAt.localeCompare(a.pushedAt) || a.name.localeCompare(b.name);
    });
}

export function selectEcosystemEntries(orgRepos, ecosystem) {
  const orgNames = new Set(orgRepos.map((repo) => repo.name.toLowerCase()));
  return (ecosystem ?? []).filter(
    (entry) => !entry.repoName || !orgNames.has(entry.repoName.toLowerCase()),
  );
}

function renderLinks(sourceUrl, homepageUrl) {
  const parts = [];
  if (homepageUrl) {
    parts.push(`[${escapeCell(hostLabel(homepageUrl))}](${homepageUrl})`);
  }
  if (sourceUrl) {
    parts.push(`[Source](${sourceUrl})`);
  }
  return parts.join(" · ") || "—";
}

function renderStack(language, license) {
  const tags = [];
  if (language) tags.push(`\`${escapeCell(language)}\``);
  if (license && license !== "NOASSERTION") tags.push(`\`${escapeCell(license)}\``);
  return tags.join(" ") || "—";
}

export function renderSyncedBlock(orgRepos, config) {
  const publicRepos = selectPublicOrgRepos(orgRepos, config);
  const ecosystem = selectEcosystemEntries(publicRepos, config.ecosystem);

  const lines = [];
  lines.push("### Open Source");
  lines.push("");

  if (publicRepos.length === 0) {
    lines.push("Public repositories will appear here automatically.");
  } else {
    lines.push("| Repository | Description | Stack | Links |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const repo of publicRepos) {
      const nameCell = `[**${escapeCell(repo.label)}**](${repo.htmlUrl})`;
      const descCell = escapeCell(repo.description) || "—";
      const stackCell = renderStack(repo.language, repo.license);
      const linksCell = renderLinks("", repo.homepage) === "—"
        ? `[Source](${repo.htmlUrl})`
        : renderLinks("", repo.homepage);
      lines.push(`| ${nameCell} | ${descCell} | ${stackCell} | ${linksCell} |`);
    }
  }

  if (ecosystem.length > 0) {
    lines.push("");
    lines.push("### Lab & Ecosystem");
    lines.push("");
    lines.push("| Project | Description | Stack | Links |");
    lines.push("| :--- | :--- | :--- | :--- |");
    for (const item of ecosystem) {
      const primaryUrl = item.url || normalizeUrl(item.homepage);
      const nameCell = primaryUrl
        ? `[**${escapeCell(item.name)}**](${primaryUrl})`
        : `**${escapeCell(item.name)}**`;
      const descCell = escapeCell(item.description) || "—";
      const stackCell = renderStack(item.language, item.license);
      const homepage = normalizeUrl(item.homepage);
      const linksCell = renderLinks(item.url && homepage ? item.url : "", homepage) !== "—"
        ? renderLinks(item.url && homepage ? item.url : "", homepage)
        : item.url
          ? `[Source](${item.url})`
          : "—";
      lines.push(`| ${nameCell} | ${descCell} | ${stackCell} | ${linksCell} |`);
    }
  }

  return lines.join("\n");
}

export function spliceSyncedBlock(readme, block) {
  const startIdx = readme.indexOf(SYNC_START);
  const endIdx = readme.indexOf(SYNC_END);
  if (startIdx === -1 || endIdx === -1 || endIdx < startIdx) {
    throw new Error(`README must contain ${SYNC_START} and ${SYNC_END} markers`);
  }
  const before = readme.slice(0, startIdx + SYNC_START.length);
  const after = readme.slice(endIdx);
  return `${before}\n\n${block}\n\n${after}`;
}

async function fetchPublicOrgRepos(org, token) {
  const headers = {
    Accept: "application/vnd.github+json",
    "User-Agent": "comonadhq-profile-sync",
    "X-GitHub-Api-Version": "2022-11-28",
  };
  if (token) {
    headers.Authorization = `Bearer ${token}`;
  }

  const all = [];
  for (let page = 1; page <= 10; page++) {
    const url = `https://api.github.com/orgs/${encodeURIComponent(org)}/repos?type=public&per_page=100&page=${page}`;
    const res = await fetch(url, { headers });
    if (!res.ok) {
      throw new Error(`GitHub API returned ${res.status} for ${url}`);
    }
    const batch = parseOrgReposResponse(await res.json());
    all.push(...batch);
    if (batch.length < 100) break;
  }
  return all;
}

async function main() {
  const checkOnly = process.argv.includes("--check");
  const rootDir = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
  const configPath = path.join(rootDir, "profile/config.json");
  const readmePath = path.join(rootDir, "profile/README.md");

  const config = JSON.parse(readFileSync(configPath, "utf8"));
  const currentReadme = readFileSync(readmePath, "utf8");
  const token = process.env.GITHUB_TOKEN || process.env.GH_TOKEN || "";

  const repos = await fetchPublicOrgRepos(config.org, token);
  const block = renderSyncedBlock(repos, config);
  const nextReadme = spliceSyncedBlock(currentReadme, block);

  if (nextReadme === currentReadme) {
    console.log("profile/README.md is already up to date.");
    return;
  }

  if (checkOnly) {
    console.error("profile/README.md is out of date. Run `npm run sync`.");
    process.exit(1);
  }

  writeFileSync(readmePath, nextReadme, "utf8");
  console.log(`Updated profile/README.md with ${selectPublicOrgRepos(repos, config).length} public repositories.`);
}

const isEntrypoint =
  process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);

if (isEntrypoint) {
  await main();
}
