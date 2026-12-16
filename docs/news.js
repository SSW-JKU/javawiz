/** Show the full article or its preview, keeping the button's accessible state in sync. */
function setExpanded(article, expanded) {
  article.querySelector('[data-preview]').hidden = expanded;
  article.querySelector('[data-content]').hidden = !expanded;
  const button = article.querySelector('[data-toggle]');
  const label = expanded ? 'Read less' : 'Read more';
  button.textContent = label;
  button.setAttribute('aria-expanded', String(expanded));
  button.setAttribute('aria-label', `${label}: ${article.querySelector('h2').textContent}`);
}

/** Scroll smoothly after a click on the page, unless the reader asked the system for reduced motion. */
function clickScrollBehavior() {
  return matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth';
}

/**
 * Apply homepage deep links and clicked article headings; an archive URL without a fragment always starts collapsed.
 * Opening the page jumps to the article at once; a click on a heading scrolls smoothly.
 */
function applyNewsLocation(behavior = 'instant') {
  const articles = document.querySelectorAll('[data-news]');
  articles.forEach(article => setExpanded(article, false));
  const target = Array.from(articles).find(article => `#${article.id}` === location.hash);
  if (target) {
    setExpanded(target, true);
    target.scrollIntoView({ behavior });
  } else {
    window.scrollTo(0, 0);
  }
}

// A heading links to its own article. The browser would jump to it at once, before the article opens,
// so set the address here (pushState keeps the back button working) and then scroll smoothly.
document.querySelectorAll('.heading-link').forEach(link => {
  link.addEventListener('click', event => {
    event.preventDefault();
    if (link.getAttribute('href') !== location.hash) history.pushState(null, '', link.getAttribute('href'));
    applyNewsLocation(clickScrollBehavior());
  });
});

document.querySelectorAll('[data-toggle]').forEach(button => {
  button.addEventListener('click', () => {
    const article = button.closest('[data-news]');
    const expanded = button.getAttribute('aria-expanded') !== 'true';
    setExpanded(article, expanded);
    // Collapsing a long article must not leave the reader below its new position.
    if (!expanded) article.scrollIntoView({ block: 'nearest' });
  });
});
window.addEventListener('hashchange', () => applyNewsLocation());
// Back and forward between articles of this page; pushState above changes no hash event.
window.addEventListener('popstate', () => applyNewsLocation());
// pageshow also resets restored browser-history pages to the state requested by the URL.
window.addEventListener('pageshow', () => applyNewsLocation());
