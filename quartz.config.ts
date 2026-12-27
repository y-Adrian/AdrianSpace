import { QuartzConfig } from "./quartz/cfg"
import * as Plugin from "./quartz/plugins"

/**
 * Quartz 4 Configuration
 *
 * See https://quartz.jzhao.xyz/configuration for more information.
 */
const config: QuartzConfig = {
  configuration: {
    pageTitle: "Adrian's Space",
    pageTitleSuffix: "",
    enableSPA: true,
    enablePopovers: true,
    // 免费个人站统计：https://www.goatcounter.com 注册后把 websiteId 改成你的站点代号
    analytics: {
      provider: "goatcounter",
      websiteId: "adrianblog",
    },
    locale: "zh-CN",
    baseUrl: "y-Adrian.github.io/LocalBlog",
    ignorePatterns: ["private", "templates", ".obsidian", "leetcode/**"],
    defaultDateType: "modified",
    theme: {
      fontOrigin: "googleFonts",
      cdnCaching: true,
      typography: {
        /* Roboto Slab headings; Noto Sans SC remains the CJK fallback. */
        title: { name: "Roboto Slab", weights: [400, 500, 600, 700], includeItalic: false },
        header: { name: "Roboto Slab", weights: [400, 500, 600, 700], includeItalic: false },
        /* Chinese prose fallback; custom.scss uses locally hosted Go Mono for Powerline first. */
        body: { name: "LXGW WenKai", weights: [400, 700], includeItalic: true },
        /* Fira Code for code; Sarasa Mono SC remains the CJK fallback. */
        code: { name: "Fira Code", weights: [400, 500, 600, 700], includeItalic: false },
      },
      colors: {
        lightMode: {
          light: "#fcfcfa",
          lightgray: "#e6e5df",
          gray: "#706e68",
          darkgray: "#45433d",
          dark: "#1d1c19",
          secondary: "#34617d",
          tertiary: "#214a66",
          highlight: "rgba(53, 97, 126, 0.08)",
          textHighlight: "rgba(53, 97, 126, 0.16)",
        },
        darkMode: {
          light: "#111211",
          lightgray: "#2e2f2c",
          gray: "#9b9a94",
          darkgray: "#d5d3cd",
          dark: "#f3f2ee",
          secondary: "#8fb5d1",
          tertiary: "#b8d3e7",
          highlight: "rgba(143, 181, 209, 0.1)",
          textHighlight: "rgba(143, 181, 209, 0.22)",
        },
      },
    },
  },
  plugins: {
    transformers: [
      Plugin.FrontMatter(),
      Plugin.CreatedModifiedDate({
        priority: ["frontmatter", "git", "filesystem"],
      }),
      Plugin.SyntaxHighlighting({
        theme: {
          light: "github-light",
          dark: "github-dark",
        },
        keepBackground: false,
      }),
      Plugin.ObsidianFlavoredMarkdown({ enableInHtmlEmbed: false }),
      Plugin.GitHubFlavoredMarkdown({ enableSmartyPants: false }),
      Plugin.TableOfContents(),
      Plugin.CrawlLinks({ markdownLinkResolution: "shortest" }),
      Plugin.Description(),
      Plugin.Latex({ renderEngine: "katex" }),
    ],
    filters: [Plugin.RemoveDrafts()],
    emitters: [
      Plugin.AliasRedirects(),
      Plugin.ComponentResources(),
      Plugin.ContentPage(),
      Plugin.FolderPage(),
      Plugin.TagPage(),
      Plugin.ContentIndex({
        enableSiteMap: true,
        enableRSS: true,
      }),
      Plugin.Assets(),
      Plugin.Static(),
      Plugin.Favicon(),
      Plugin.NotFoundPage(),
      // CustomOgImages 需联网拉字体；CI 或离线构建可关闭
      // Plugin.CustomOgImages(),
    ],
  },
}

export default config
