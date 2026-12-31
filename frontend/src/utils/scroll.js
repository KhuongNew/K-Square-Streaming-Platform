export function scrollToTop(behavior = 'smooth') {
  try {
    window.scrollTo({ top: 0, left: 0, behavior });
  } catch {
    window.scrollTo(0, 0);
  }
  if (document.documentElement) {
    document.documentElement.scrollTop = 0;
  }
  if (document.body) {
    document.body.scrollTop = 0;
  }
  const containers = document.querySelectorAll('.main-content, .admin-main, .admin-content');
  containers.forEach((el) => {
    if (typeof el.scrollTo === 'function') {
      try {
        el.scrollTo({ top: 0, left: 0, behavior });
      } catch {
        el.scrollTop = 0;
      }
    } else {
      el.scrollTop = 0;
    }
  });
}
