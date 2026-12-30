// Presentation adjustment for the browser preview only.
// The original application bundle and its account checks remain unchanged.
(() => {
  function hideConnectionNotice() {
    for (const heading of document.querySelectorAll('h1')) {
      if (heading.textContent.trim() !== 'No Internet Connection') continue;
      const notice = heading.closest('.ob-plain');
      if (!notice) continue;
      notice.hidden = true;
      notice.style.setProperty('display', 'none', 'important');
    }
  }
  new MutationObserver(hideConnectionNotice).observe(document.documentElement, {
    childList: true,
    subtree: true,
  });
  hideConnectionNotice();
})();
