import { QuartzComponent, QuartzComponentConstructor, QuartzComponentProps } from "./types"
import style from "./styles/mobileToc.scss"
import { classNames } from "../util/lang"
import { i18n } from "../i18n"

const MobileTOC: QuartzComponent = ({ fileData, displayClass, cfg }: QuartzComponentProps) => {
  const toc = fileData.toc
  if (!toc || toc.length === 0) {
    return null
  }

  const title = i18n(cfg.locale).components.tableOfContents.title

  return (
    <details class={classNames(displayClass, "mobile-toc")}>
      <summary>
        <span>{title}</span>
        <svg class="mobile-toc-chevron" aria-hidden="true" viewBox="0 0 24 24">
          <polyline points="6 9 12 15 18 9" />
        </svg>
      </summary>
      <nav class="mobile-toc-nav" aria-label={title}>
        <ul>
          {toc.map((entry) => (
            <li class={`depth-${entry.depth}`} key={entry.slug}>
              <a href={`#${entry.slug}`}>{entry.text}</a>
            </li>
          ))}
        </ul>
      </nav>
    </details>
  )
}

MobileTOC.css = style
export default (() => MobileTOC) satisfies QuartzComponentConstructor
