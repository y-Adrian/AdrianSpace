import { ComponentChildren } from "preact"
import { Element, ElementContent, Root } from "hast"
import { visit } from "unist-util-visit"
import { htmlToJsx } from "../../util/jsx"
import { resolveRelative } from "../../util/path"
import { isWrittenArticle } from "../../util/content"
import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "../types"
import projectStats from "../../static/project-stats.json"
// @ts-ignore
import projectStatsScript from "../scripts/projectStats.inline"

function element(
  tagName: string,
  className: string | undefined,
  children: ElementContent[],
  properties: Record<string, unknown> = {},
): Element {
  return {
    type: "element",
    tagName,
    properties: className ? { ...properties, className: className.split(" ") } : properties,
    children,
  }
}

function text(value: string): ElementContent {
  return { type: "text", value }
}

function nodeText(node: ElementContent): string {
  if (node.type === "text") return node.value
  if (node.type === "element") return node.children.map(nodeText).join("")
  return ""
}

function normalizeHeading(value: string): string {
  return value.trim().replace(/^\d+(?:[.)、]\s*|\s+)/, "").trim()
}

function formatPublishedDate(date: Date): string {
  return new Intl.DateTimeFormat("en-GB", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  }).format(date)
}

function githubRepository(href: unknown): { url: string; owner: string; repo: string } | undefined {
  if (typeof href !== "string") return undefined

  try {
    const url = new URL(href)
    if (url.hostname !== "github.com") return undefined

    const [owner, rawRepo] = url.pathname.split("/").filter(Boolean)
    const repo = rawRepo?.replace(/\.git$/u, "")
    if (!owner || !repo) return undefined

    return { url: `https://github.com/${owner}/${repo}`, owner, repo }
  } catch {
    return undefined
  }
}

function projectStat(repository: string, metric: "stars" | "forks"): number | undefined {
  const stats = (projectStats as Record<string, Record<string, unknown>>)[repository]
  const value = stats?.[metric]
  return typeof value === "number" && Number.isInteger(value) && value >= 0 ? value : undefined
}

type MarketDownloads = {
  count: number
  start?: string
  end?: string
  checkedAt?: string
  npmPackage?: string
}

function projectMarketDownloads(repository: string): MarketDownloads | undefined {
  const stats = (projectStats as Record<string, Record<string, unknown>>)[repository]
  const downloads = stats?.marketDownloads
  if (!downloads || typeof downloads !== "object" || Array.isArray(downloads)) return undefined
  const { count, start, end, checkedAt, npmPackage } = downloads as Record<string, unknown>
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return undefined
  return {
    count,
    start: typeof start === "string" ? start : undefined,
    end: typeof end === "string" ? end : undefined,
    checkedAt: typeof checkedAt === "string" ? checkedAt : undefined,
    npmPackage: typeof npmPackage === "string" && npmPackage.trim() ? npmPackage.trim() : undefined,
  }
}

type ObsidianDownloads = {
  count: number
  checkedAt?: string
}

function projectObsidianDownloads(repository: string): ObsidianDownloads | undefined {
  const stats = (projectStats as Record<string, Record<string, unknown>>)[repository]
  const downloads = stats?.obsidianDownloads
  if (!downloads || typeof downloads !== "object" || Array.isArray(downloads)) return undefined
  const { count, checkedAt } = downloads as Record<string, unknown>
  if (typeof count !== "number" || !Number.isInteger(count) || count < 0) return undefined
  return {
    count,
    checkedAt: typeof checkedAt === "string" ? checkedAt : undefined,
  }
}

function hasClassName(node: Element, name: string): boolean {
  const classNames = node.properties.className
  return Array.isArray(classNames) && classNames.includes(name)
}

function collectAnchors(node: Element): Element[] {
  const anchors: Element[] = []
  for (const child of node.children) {
    if (child.type !== "element") continue
    if (child.tagName === "a") anchors.push(child)
    else anchors.push(...collectAnchors(child))
  }
  return anchors
}

function textWithoutLinks(node: ElementContent): string {
  if (node.type === "text") return node.value
  if (node.type !== "element" || node.tagName === "a") return ""
  return node.children.map(textWithoutLinks).join("")
}

function projectActionLink(label: string, href: string, ariaLabel: string): Element {
  return element(
    "a",
    "home-project-action",
    [text(label), element("span", "home-project-action-icon", [text("↗")])],
    {
      href,
      target: "_blank",
      rel: "noopener noreferrer",
      "aria-label": ariaLabel,
    },
  )
}

const Content: QuartzComponent = ({ fileData, tree, allFiles }: QuartzComponentProps) => {
  if (fileData.slug === "index") {
    const projectGroups = new Set(["projects-i-started", "projects-i-contributed"])
    const nextNonWhitespaceIndex = (nodes: typeof tree.children, start: number): number => {
      let index = start
      while (
        index < nodes.length &&
        nodes[index].type === "text" &&
        nodes[index].value.trim() === ""
      ) {
        index++
      }
      return index
    }
    const countProjectLinks = (list: Element): number => {
      let count = 0
      for (const item of list.children) {
        if (item.type !== "element" || item.tagName !== "li") continue
        let hasRepository = false
        visit(item, "element", (child) => {
          if (child.tagName === "a" && githubRepository(child.properties.href)) {
            hasRepository = true
          }
        })
        if (hasRepository) count++
      }
      return count
    }
    const wrapProjectSections = (parent: Root | Element): void => {
      const children = [...parent.children]
      const wrapped: typeof parent.children = []
      for (let index = 0; index < children.length; index++) {
        const child = children[index]
        if (child.type === "element") wrapProjectSections(child)

        const headingId =
          child.type === "element" && ["h1", "h2", "h3"].includes(child.tagName)
            ? child.properties.id
            : undefined
        const nextIndex = nextNonWhitespaceIndex(children, index + 1)
        const next = children[nextIndex]
        if (
          typeof headingId === "string" &&
          projectGroups.has(headingId) &&
          next?.type === "element" &&
          next.tagName === "ul"
        ) {
          const groupClass =
            headingId === "projects-i-contributed"
              ? "home-project-group home-project-contributed"
              : "home-project-group home-project-started"
          const projectCount = countProjectLinks(next)
          const headingChildren: ElementContent[] = [child]
          if (projectCount > 0) {
            headingChildren.push(
              element(
                "span",
                "home-project-heading-count",
                [text(`${String(projectCount).padStart(2, "0")} open source`)],
                {
                  "aria-label": `${projectCount} open source ${
                    projectCount === 1 ? "project" : "projects"
                  }`,
                },
              ),
            )
          }
          wrapped.push(
            element("section", groupClass, [
              element("div", "home-project-heading", headingChildren),
              next,
            ]),
          )
          index = nextIndex
        } else {
          wrapped.push(child)
        }
      }

      const columns: typeof parent.children = []
      for (let index = 0; index < wrapped.length; index++) {
        const child = wrapped[index]
        if (
          child.type === "element" &&
          Array.isArray(child.properties.className) &&
          child.properties.className.includes("home-project-group")
        ) {
          const groups: ElementContent[] = [child]
          let nextIndex = nextNonWhitespaceIndex(wrapped, index + 1)
          while (
            nextIndex < wrapped.length &&
            wrapped[nextIndex].type === "element" &&
            Array.isArray(wrapped[nextIndex].properties.className) &&
            wrapped[nextIndex].properties.className.includes("home-project-group")
          ) {
            groups.push(wrapped[nextIndex])
            index = nextIndex
            nextIndex = nextNonWhitespaceIndex(wrapped, index + 1)
          }
          columns.push(element("div", "home-project-columns", groups))
        } else {
          columns.push(child)
        }
      }
      parent.children = columns
    }
    wrapProjectSections(tree)

    let followsProjectsHeading = false
    visit(tree, "element", (node) => {
      if (node.tagName === "h1" || node.tagName === "h2" || node.tagName === "h3") {
        followsProjectsHeading =
          typeof node.properties.id === "string" && projectGroups.has(node.properties.id)
        return
      }
      if (node.tagName !== "ul" || !followsProjectsHeading) return
      followsProjectsHeading = false

      for (const item of node.children) {
        if (item.type !== "element" || item.tagName !== "li") continue

        const header = item.children.find(
          (child): child is Element => child.type === "element" && child.tagName === "p",
        )
        const titleAnchor = header?.children.find(
          (child): child is Element =>
            child.type === "element" &&
            child.tagName === "a" &&
            !hasClassName(child, "home-project-badge"),
        )
        const repository = githubRepository(titleAnchor?.properties.href)
        if (!header || !titleAnchor || !repository) {
          item.properties.className = ["home-project-placeholder"]
          continue
        }

        const repositoryKey = `${repository.owner}/${repository.repo}`
        const titleClasses = Array.isArray(titleAnchor.properties.className)
          ? [...titleAnchor.properties.className]
          : []
        if (!titleClasses.includes("home-project-title")) titleClasses.push("home-project-title")
        titleAnchor.properties.className = titleClasses
        titleAnchor.properties.target = "_blank"
        titleAnchor.properties.rel = "noopener noreferrer"
        titleAnchor.children = [element("span", "home-project-title-text", titleAnchor.children)]

        const stats: ElementContent[] = []
        for (const metric of ["stars", "forks"] as const) {
          const label = metric === "stars" ? "Star" : "Fork"
          const value = projectStat(repositoryKey, metric)
          const countLabel = value === undefined ? "—" : String(value)
          const countTitle =
            value === undefined ? "GitHub count temporarily unavailable" : value.toLocaleString("en")
          const countText =
            value === undefined
              ? "—"
              : new Intl.NumberFormat("en", { notation: "compact" }).format(value)
          const icon = element(
            "svg",
            "home-project-stat-icon",
            [
              ...(metric === "stars"
                ? [
                    element("path", undefined, [], {
                      d: "m12 3 2.8 5.7 6.3.9-4.5 4.4 1 6.2-5.6-3-5.6 3 1-6.2L2.9 9.6l6.3-.9Z",
                    }),
                  ]
                : [
                    element("path", undefined, [], { d: "M6 6v3a3 3 0 0 0 3 3h6a3 3 0 0 0 3-3V6M12 12v6" }),
                    ...[[6, 4], [18, 4], [12, 20]].map(([cx, cy]) =>
                      element("circle", undefined, [], { cx, cy, r: 2 }),
                    ),
                  ]),
            ],
            {
              viewBox: "0 0 24 24",
              fill: "none",
              stroke: "currentColor",
              strokeWidth: 2,
              strokeLinecap: "round",
              strokeLinejoin: "round",
              "aria-hidden": "true",
            },
          )

          stats.push(
            element(
              "a",
              `home-project-badge home-project-${metric}`,
              [
                icon,
                element("span", "home-project-stat-label", [text(label)]),
                element("span", "home-project-stat-count", [text(countText)], {
                  "aria-label": countLabel,
                  title: countTitle,
                }),
              ],
              {
                href: metric === "forks" ? `${repository.url}/forks` : repository.url,
                target: "_blank",
                rel: "noopener noreferrer",
                "aria-label": `GitHub ${metric} for ${repositoryKey}`,
              },
            ),
          )
        }

        const description = item.children.find(
          (child): child is Element =>
            child !== header &&
            child.type === "element" &&
            child.tagName === "p" &&
            !hasClassName(child, "home-project-market"),
        )
        const actions: ElementContent[] = []
        if (description) {
          for (const anchor of collectAnchors(description)) {
            const href = anchor.properties.href
            if (typeof href !== "string") continue
            const originalLabel = nodeText(anchor).trim()
            const label = href.startsWith("https://community.obsidian.md/plugins/")
              ? "Community"
              : originalLabel
            actions.push(projectActionLink(label, href, originalLabel || label))
          }
        }
        if (actions.length === 0) {
          actions.push(
            projectActionLink("GitHub", repository.url, `GitHub repository for ${repositoryKey}`),
          )
        }
        const descriptionText = description
          ? textWithoutLinks(description)
              .replace(/\s+/gu, " ")
              .replace(/\s+([.,;:!?])/gu, "$1")
              .replace(/\.{2,}$/u, ".")
              .trim()
          : ""

        const downloads: ElementContent[] = []
        const marketDownloads = projectMarketDownloads(repositoryKey)
        if (marketDownloads) {
          const period = marketDownloads.start ? ` since ${marketDownloads.start}` : ""
          const checked = marketDownloads.checkedAt ? ` · checked ${marketDownloads.checkedAt}` : ""
          const count = marketDownloads.count.toLocaleString("en")
          downloads.push(
            element(
              "a",
              "home-project-download home-project-download-npm",
              [
                element("span", "home-project-download-label", [text("Total downloads:")]),
                element("span", "home-project-download-count", [text(count)], {
                  "aria-label": String(marketDownloads.count),
                }),
                element("span", "home-project-download-source", [text("(npm + npmmirror)")]),
              ],
              {
                href: `https://dshmarket.com/p/${repository.owner}/${repository.repo}/`,
                target: "_blank",
                rel: "noopener noreferrer",
                title: `${count} total downloads from npm and npmmirror${period}${checked}`,
                "aria-label": `${count} total downloads from npm and npmmirror for ${repositoryKey}`,
                "data-project-download": "npm",
                "data-project": repositoryKey,
                "data-npm-package": marketDownloads.npmPackage,
                "data-download-start": marketDownloads.start,
              },
            ),
          )
        }

        const obsidianDownloads = projectObsidianDownloads(repositoryKey)
        if (obsidianDownloads) {
          const checked = obsidianDownloads.checkedAt
            ? ` · checked ${obsidianDownloads.checkedAt}`
            : ""
          const count = obsidianDownloads.count.toLocaleString("en")
          downloads.push(
            element(
              "a",
              "home-project-download home-project-download-obsidian",
              [
                element("span", "home-project-download-label", [text("Total downloads:")]),
                element("span", "home-project-download-count", [text(count)], {
                  "aria-label": String(obsidianDownloads.count),
                }),
                element("span", "home-project-download-source", [text("(Obsidian Community)")]),
              ],
              {
                href: `https://community.obsidian.md/plugins/${encodeURIComponent(repository.repo)}`,
                target: "_blank",
                rel: "noopener noreferrer",
                title: `${count} total downloads from Obsidian Community${checked}`,
                "aria-label": `${count} total downloads from Obsidian Community for ${repositoryKey}`,
                "data-project-download": "obsidian",
                "data-project": repositoryKey,
                "data-obsidian-plugin": repository.repo.toLowerCase(),
              },
            ),
          )
        }

        const details = element("div", "home-project-details", [
          element("div", "home-project-details-inner", [
            element("div", "home-project-details-content", [
              ...(descriptionText
                ? [element("p", "home-project-description", [text(descriptionText)])]
                : []),
              element("div", "home-project-card-actions", actions),
            ]),
          ]),
        ])

        const expand = element(
          "span",
          "home-project-expand",
          [
            element(
              "svg",
              "home-project-expand-icon",
              [element("path", undefined, [], { d: "m6 9 6 6 6-6" })],
              {
                viewBox: "0 0 24 24",
                fill: "none",
                stroke: "currentColor",
                strokeWidth: 2,
                strokeLinecap: "round",
                strokeLinejoin: "round",
                "aria-hidden": "true",
              },
            ),
          ],
          { "aria-hidden": "true" },
        )

        item.properties = {
          ...item.properties,
          className: ["home-project-card"],
          tabIndex: 0,
          title: "Hover or focus to show project details",
        }
        item.children = [
          element("div", "home-project-card-head", [
            titleAnchor,
            element("div", "home-project-card-downloads", downloads),
            element("div", "home-project-stats", stats),
            expand,
          ]),
          details,
        ]
      }
    })

    const articles = allFiles
      .filter((page) => isWrittenArticle(page) && page.slug?.startsWith("articles/"))
      .filter((page) => page.dates?.published)
      .sort((a, b) => {
        const dateDiff = b.dates!.published!.getTime() - a.dates!.published!.getTime()
        return dateDiff || (a.frontmatter?.title ?? "").localeCompare(b.frontmatter?.title ?? "")
      })

    const renderList = (pages: typeof articles): Element =>
      element(
        "ul",
        "home-recent-articles-list",
        pages.map((page) => {
          const published = page.dates!.published!
          return element("li", "home-recent-article", [
            element("a", undefined, [text(page.frontmatter?.title ?? "Untitled")], {
              href: resolveRelative(fileData.slug!, page.slug!),
              className: ["internal"],
            }),
            element("time", "home-recent-article-date", [
              text(formatPublishedDate(published)),
            ], { datetime: published.toISOString() }),
          ])
        }),
      )

    visit(tree, "element", (node) => {
      const classNames = node.properties?.className
      if (
        node.tagName !== "div" ||
        !Array.isArray(classNames) ||
        !classNames.includes("recent-articles-slot")
      ) {
        return
      }

      node.children = [renderList(articles.slice(0, 5))]

      if (articles.length > 5) {
        node.children.push(
          element("p", "home-recent-articles-more", [
            element("a", undefined, [text("see more ->")], {
              href: resolveRelative(fileData.slug!, "articles/index"),
              className: ["internal"],
            }),
          ]),
        )
      }
    })
  }

  const content = htmlToJsx(fileData.filePath!, tree) as ComponentChildren
  const classes: string[] = fileData.frontmatter?.cssclasses ?? []
  const contentType = fileData.frontmatter?.contentType
  if (contentType === "article" || contentType === "knowledge") {
    classes.push("document-content")
  }
  const firstElement = tree.children.find((node): node is Element => node.type === "element")
  const title = fileData.frontmatter?.title?.trim()
  const hasDuplicateKnowledgeTitle =
    fileData.frontmatter?.contentType === "knowledge" &&
    fileData.frontmatter?.showArticleMeta === true &&
    firstElement?.tagName === "h1" &&
    title !== undefined &&
    normalizeHeading(nodeText(firstElement)).toLocaleLowerCase() ===
      normalizeHeading(title).toLocaleLowerCase()
  if (hasDuplicateKnowledgeTitle) classes.push("knowledge-title-duplicate")
  const classString = ["popover-hint", ...classes].join(" ")
  return <article class={classString}>{content}</article>
}

Content.afterDOMLoaded = projectStatsScript

export default (() => Content) satisfies QuartzComponentConstructor
