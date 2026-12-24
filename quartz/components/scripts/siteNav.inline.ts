const centerActiveNavLink = (nav: HTMLElement) => {
  const active = nav.querySelector<HTMLElement>(".site-nav-link.active")
  if (!active) return

  const navRect = nav.getBoundingClientRect()
  const activeRect = active.getBoundingClientRect()
  if (activeRect.left >= navRect.left && activeRect.right <= navRect.right) return

  const centeredOffset = activeRect.left - navRect.left - (nav.clientWidth - activeRect.width) / 2
  nav.scrollLeft += centeredOffset
}

const updateNavOverflow = (nav: HTMLElement) => {
  const maxScrollLeft = nav.scrollWidth - nav.clientWidth
  nav.classList.toggle("has-overflow-right", nav.scrollLeft < maxScrollLeft - 1)
}

document.addEventListener("nav", () => {
  const nav = document.querySelector<HTMLElement>(".site-nav")
  if (!nav) return

  const revealActiveNavLink = () => {
    requestAnimationFrame(() => {
      centerActiveNavLink(nav)
      updateNavOverflow(nav)
    })
  }
  const handleScroll = () => updateNavOverflow(nav)
  revealActiveNavLink()
  window.addEventListener("resize", revealActiveNavLink)
  nav.addEventListener("scroll", handleScroll, { passive: true })
  if (document.fonts?.ready) {
    void document.fonts.ready.then(revealActiveNavLink)
  }
  window.addCleanup(() => {
    window.removeEventListener("resize", revealActiveNavLink)
    nav.removeEventListener("scroll", handleScroll)
  })
})
